import { execFile, spawn } from "node:child_process"
import type { TabSpec, Tabs } from "./tracker.ts"

const run = (args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile("rex", args, { timeout: 15_000 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout),
    )
  })

export function newTabArgs(block: string, spec: TabSpec) {
  return [
    "window", "new", spec.label,
    "-s", block,
    "-c", spec.cwd,
    "--focus=false",
    "--shell=none",
    "--json",
    ...Object.entries(spec.env ?? {}).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    "--",
    ...spec.command,
  ]
}

/** Tabs in whichever Rex session holds `block`. */
export function rexTabs(block: string): Tabs {
  return {
    async open(spec) {
      const id = JSON.parse(await run(newTabArgs(block, spec))).window_id
      if (typeof id !== "string") throw new Error("rex did not return a window ID")
      return id
    },
    async rename(id, label) {
      await run(["window", "rename", id, label])
    },
    async close(id) {
      await run(["window", "close", id])
    },
    closeDetached(id) {
      spawn("rex", ["window", "close", id], { detached: true, stdio: "ignore" })
        .on("error", () => {})
        .unref()
    },
  }
}
