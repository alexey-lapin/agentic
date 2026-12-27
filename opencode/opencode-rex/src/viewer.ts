import type { Context } from "@opencode/plugin/tui/context"

export const VIEW_ENV = "OPENCODE_REX_VIEW"
export const OWNER_ENV = "OPENCODE_REX_OWNER"

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Keeps this TUI on one subagent, whose view has no prompt. */
export function setupViewer(context: Context, sessionID: string) {
  const stay = setInterval(() => {
    const route = context.ui.router.current()
    if (route.type !== "session" || route.sessionID !== sessionID)
      context.ui.router.navigate({ type: "session", sessionID })
  }, 250)

  // Covers the main TUI crashing, when it can't close its tabs itself.
  const owner = Number(process.env[OWNER_ENV])
  const orphan = setInterval(() => {
    if (owner && !alive(owner)) process.kill(process.pid, "SIGTERM")
  }, 2_000)

  return () => {
    clearInterval(stay)
    clearInterval(orphan)
  }
}
