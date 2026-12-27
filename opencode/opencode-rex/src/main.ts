import type { Context } from "@opencode/plugin/tui/context"
import { rexTabs } from "./rex.ts"
import { Tracker, type TabSpec, type Tabs } from "./tracker.ts"
import { OWNER_ENV, VIEW_ENV } from "./viewer.ts"

const DEFAULT_CLOSE_DELAY = 10_000

// Follows a file until it is interrupted or OpenCode (pid $2) exits. Input is never read.
const FOLLOW = `stty -echo 2>/dev/null
printf '\\033[2m$ %s\\033[0m\\n\\n' "$3"
tail -n +1 -f "$1" </dev/null & t=$!
trap 'kill $t 2>/dev/null' EXIT
trap 'exit 0' INT TERM HUP
while kill -0 "$2" 2>/dev/null && kill -0 $t 2>/dev/null; do sleep 1; done`

/** The server flags this TUI was started with, or undefined if a second TUI can't reach its server. */
export function serverArgs(argv: string[]): string[] | undefined {
  const end = argv.indexOf("--")
  const args = end === -1 ? argv : argv.slice(0, end)
  if (args.includes("--standalone")) return
  const index = args.findIndex((arg) => arg === "--server" || arg.startsWith("--server="))
  if (index === -1) return []
  const value = args[index].includes("=") ? args[index].slice("--server=".length) : args[index + 1]
  return value ? ["--server", value] : []
}

export function shorten(text: string, max = 40) {
  const line = text.trim().split("\n", 1)[0]
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

export function subagentTab(input: {
  sessionID: string
  title?: string
  agent?: string
  cwd: string
  server: string[]
}): TabSpec {
  const title = (input.title ?? "").replace(/\s*\(@\S+ subagent\)\s*$/, "")
  return {
    label: `↳ ${shorten([input.agent ?? "subagent", title].filter(Boolean).join(": "))}`,
    cwd: input.cwd,
    command: [process.execPath, ...input.server, "--session", input.sessionID],
    env: { [VIEW_ENV]: input.sessionID, [OWNER_ENV]: String(process.pid) },
  }
}

export function shellTab(input: { command: string; file: string; cwd: string }): TabSpec {
  return {
    label: `$ ${shorten(input.command)}`,
    cwd: input.cwd,
    command: ["/bin/sh", "-c", FOLLOW, "opencode-rex", input.file, String(process.pid), input.command],
  }
}

export function setupMain(context: Context, block: string, tabs: Tabs = rexTabs(block)) {
  const server = serverArgs(process.argv.slice(2))
  if (!server) return

  let warned = false
  const delay = Number(context.options.closeDelay ?? DEFAULT_CLOSE_DELAY)
  const tracker = new Tracker(tabs, Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_CLOSE_DELAY, (error) => {
    if (warned) return
    warned = true
    context.ui.toast.show({
      title: "Rex",
      message: `Couldn't open a task tab: ${error instanceof Error ? error.message : String(error)}`,
      variant: "warning",
    })
  })

  // The server is shared, so its events include other TUIs' work. Only follow sessions opened here.
  const opened = new Set<string>()
  const noteRoute = () => {
    const route = context.ui.router.current()
    if (route.type === "session") opened.add(context.data.session.root(route.sessionID))
  }
  noteRoute()
  const poll = setInterval(noteRoute, 250)

  const lookup = async (sessionID: string) =>
    context.data.session.get(sessionID) ?? (await context.client.session.get({ sessionID }))
  const ownedHere = async (sessionID: string) => {
    noteRoute()
    let id: string | undefined = sessionID
    for (const seen = new Set<string>(); id && !seen.has(id); ) {
      if (opened.has(id)) return true
      seen.add(id)
      id = (await lookup(id)).parentID
    }
    return false
  }

  const subagentStarted = async (sessionID: string) => {
    const session = await lookup(sessionID)
    if (!session.parentID || !(await ownedHere(session.parentID))) return
    await tracker.started(sessionID, () =>
      subagentTab({
        sessionID,
        title: session.title,
        agent: session.agent,
        cwd: session.location.directory,
        server,
      }),
    )
  }

  const shellStarted = async (key: string, sessionID: string, shellID: string) => {
    if (!(await ownedHere(sessionID))) return
    const { location } = await lookup(sessionID)
    await tracker.started(key, async () =>
      shellTab((await context.client.shell.get({ id: shellID, location: { directory: location.directory } })).data),
    )
  }

  const shellFinished = async (key: string, sessionID: string, shellID: string, completed: boolean) => {
    if (!completed) return tracker.finished(key, false)
    const { location } = await lookup(sessionID)
    const exit = await context.client.shell
      .get({ id: shellID, location: { directory: location.directory } })
      .then((result) => result.data.exit, () => undefined)
    await tracker.finished(key, exit === undefined || exit === 0)
  }

  // Handle each task's events in order, since the lookups above are asynchronous.
  const queues = new Map<string, Promise<unknown>>()
  const inOrder = (key: string, work: () => unknown) => {
    const next = (queues.get(key) ?? Promise.resolve()).then(work).catch(() => {})
    queues.set(key, next)
    void next.then(() => queues.get(key) === next && queues.delete(key))
  }

  const running = new Set<string>()
  const stops = [
    context.data.on("session.execution.started", ({ data }) =>
      inOrder(data.sessionID, () => subagentStarted(data.sessionID)),
    ),
    context.data.on("session.execution.succeeded", ({ data }) =>
      inOrder(data.sessionID, () => tracker.finished(data.sessionID, true)),
    ),
    context.data.on("session.execution.failed", ({ data }) =>
      inOrder(data.sessionID, () => tracker.finished(data.sessionID, false)),
    ),
    context.data.on("session.execution.interrupted", ({ data }) =>
      inOrder(data.sessionID, () => tracker.finished(data.sessionID, false)),
    ),
    context.data.on("experimental.job.updated", ({ data: { info } }) => {
      if (info.kind !== "shell") return
      const key = `job:${info.id}`
      if (info.status === "running") {
        // Progress repeats this event.
        if (running.has(key)) return
        running.add(key)
        inOrder(key, () => shellStarted(key, info.sessionID, info.shellID))
      } else if (running.delete(key)) {
        inOrder(key, () => shellFinished(key, info.sessionID, info.shellID, info.status === "completed"))
      }
    }),
  ]

  return () => {
    clearInterval(poll)
    stops.forEach((stop) => stop())
    tracker.dispose()
  }
}
