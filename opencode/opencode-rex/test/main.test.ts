import { expect, test } from "bun:test"
import { serverArgs, setupMain, shellTab, shorten, subagentTab } from "../src/main.ts"
import { newTabArgs } from "../src/rex.ts"
import type { TabSpec } from "../src/tracker.ts"

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

function harness() {
  const sessions: Record<string, any> = {
    root: { id: "root" }, child: { id: "child", parentID: "root", agent: "explore", title: "Look (@explore subagent)" },
    nested: { id: "nested", parentID: "child" }, other: { id: "other" }, foreign: { id: "foreign", parentID: "other" },
  }
  for (const s of Object.values(sessions)) s.location = { directory: "/work" }
  const handlers: Record<string, (event: any) => void> = {}
  const opened: TabSpec[] = []
  const renamed: string[] = []
  let exit = 0
  const context: any = {
    options: { closeDelay: 1 },
    ui: { router: { current: () => ({ type: "session", sessionID: "root" }) }, toast: { show() {} } },
    data: {
      session: { root: (id: string) => id, get: (id: string) => sessions[id] },
      on: (type: string, handler: any) => { handlers[type] = handler; return () => { delete handlers[type] } },
    },
    client: { shell: { get: async () => ({ data: { command: "make", file: "/tmp/o", cwd: "/work", exit } }) } },
  }
  const stop = setupMain(context, "block:x", {
    async open(spec) { opened.push(spec); return `w${opened.length}` },
    async rename(_, label) { renamed.push(label) }, async close() {}, closeDetached() {},
  })!
  const start = (sessionID: string) => handlers["session.execution.started"]({ data: { sessionID } })
  const job = (status: string, kind = "shell", sessionID = "root") =>
    handlers["experimental.job.updated"]({ data: { info: { id: "j", kind, status, sessionID, shellID: "sh" } } })
  return { opened, renamed, start, job, stop, handlers, setExit: (code: number) => (exit = code) }
}

test("opens tabs for direct and nested subagents of this TUI only", async () => {
  const h = harness()
  for (const id of ["root", "child", "nested", "foreign"]) h.start(id)
  await wait()
  expect(h.opened.map((s) => s.env?.OPENCODE_REX_VIEW)).toEqual(["child", "nested"])
  expect(h.opened[0].label).toBe("↳ explore: Look")
  h.stop()
  expect(h.handlers).toEqual({})
})

test("opens one tab per background shell and marks a non-zero exit", async () => {
  const h = harness()
  h.setExit(2)
  h.job("running"); h.job("running"); h.job("completed")
  await wait()
  expect(h.opened.map((s) => s.label)).toEqual(["$ make"])
  expect(h.renamed).toEqual(["✗ $ make"])
  h.stop()
})

test("ignores other TUIs' shells and jobs without output", async () => {
  const h = harness()
  h.job("running", "shell", "other"); h.job("completed", "shell", "other"); h.job("running", "image")
  await wait()
  expect(h.opened).toEqual([])
  h.stop()
})

test("server flags are carried over, and private servers are skipped", () => {
  expect(serverArgs([])).toEqual([])
  expect(serverArgs(["--server", "http://h"])).toEqual(["--server", "http://h"])
  expect(serverArgs(["--server=http://h"])).toEqual(["--server", "http://h"])
  expect(serverArgs(["--standalone"])).toBeUndefined()
})

test("tabs are unfocused and commands are passed as data", () => {
  const spec = shellTab({ command: "echo '$(boom)'; x", file: "/tmp/a b", cwd: "/w" })
  const args = newTabArgs("block:x", spec)
  expect(args).toContain("--focus=false")
  expect(spec.command.slice(4)).toEqual(["/tmp/a b", String(process.pid), "echo '$(boom)'; x"])
  expect(spec.command[2]).not.toContain("boom")
  expect(shorten("a".repeat(50))).toHaveLength(40)
  expect(subagentTab({ sessionID: "s", cwd: "/w", server: ["--server", "u"] }).command.slice(1)).toEqual(["--server", "u", "--session", "s"])
})
