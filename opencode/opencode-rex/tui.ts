import type { Context } from "@opencode/plugin/tui/context"
import { setupMain } from "./src/main.ts"
import { VIEW_ENV, setupViewer } from "./src/viewer.ts"

export default {
  id: "opencode-rex",
  setup(context: Context) {
    const viewing = process.env[VIEW_ENV]
    if (viewing) return setupViewer(context, viewing)
    if (process.env.REX_BLOCK) return setupMain(context, process.env.REX_BLOCK)
  },
}
