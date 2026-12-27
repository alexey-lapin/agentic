import { expect, test } from "bun:test"
import { Tracker, type TabSpec } from "../src/tracker.ts"

const spec = (label = "task"): TabSpec => ({ label, cwd: "/", command: ["true"] })
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setup(delay = 5) {
  const log: string[] = []
  const errors: unknown[] = []
  const live = new Set<string>()
  let next = 0
  const tabs = {
    async open(s: TabSpec) { const id = `w${++next}`; live.add(id); log.push(`open ${id} ${s.label}`); return id },
    async rename(id: string, label: string) { if (!live.has(id)) throw new Error("gone"); log.push(`rename ${id} ${label}`) },
    async close(id: string) { live.delete(id); log.push(`close ${id}`) },
    closeDetached(id: string) { live.delete(id); log.push(`detach ${id}`) },
  }
  return { log, errors, live, tabs, tracker: new Tracker(tabs, delay, (e) => errors.push(e)) }
}

test("closes after success, keeps and marks failures", async () => {
  const { log, tracker } = setup()
  await tracker.started("a", () => spec("a"))
  await tracker.started("b", () => spec("b"))
  tracker.finished("a", true)
  await tracker.finished("b", false)
  await wait(30)
  expect(log).toEqual(["open w1 a", "open w2 b", "rename w2 ✗ b", "close w1"])
})

test("resumed work cancels the close and reuses its tab", async () => {
  const { log, tracker } = setup(20)
  await tracker.started("a", () => spec("a"))
  tracker.finished("a", true)
  await tracker.started("a", () => spec("a"))
  await wait(40)
  expect(log).toEqual(["open w1 a", "rename w1 a"])
})

test("opens a new tab on resume if the user closed the old one", async () => {
  const { live, log, tracker } = setup()
  await tracker.started("a", () => spec("a"))
  live.clear()
  await tracker.started("a", () => spec("a"))
  expect(log.at(-1)).toBe("open w2 a")
})

test("reports Rex errors without throwing", async () => {
  const { errors, tabs, tracker } = setup()
  tabs.open = async () => { throw new Error("no rex") }
  await tracker.started("a", () => spec())
  expect(errors).toHaveLength(1)
})

test("dispose closes every tab, including one still opening", async () => {
  const { live, tabs, tracker } = setup()
  await tracker.started("a", () => spec("a"))
  const open = tabs.open
  tabs.open = async (s) => { await wait(10); return open(s) }
  const pending = tracker.started("b", () => spec("b"))
  await wait(2)
  tracker.dispose()
  await pending
  expect(live.size).toBe(0)
})
