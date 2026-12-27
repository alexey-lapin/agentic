import { expect, test } from "bun:test"
import { setupViewer } from "../src/viewer.ts"

test("returns to its subagent after navigating away", async () => {
  let route: any = { type: "session", sessionID: "child" }
  const moves: string[] = []
  const router = {
    current: () => route,
    navigate: (to: any) => { route = to; moves.push(to.sessionID) },
  }
  const stop = setupViewer({ ui: { router } } as any, "child")
  await Bun.sleep(300)
  expect(moves).toEqual([])
  route = { type: "session", sessionID: "parent" }
  await Bun.sleep(300)
  expect(moves).toEqual(["child"])
  stop()
})
