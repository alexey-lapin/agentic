# opencode-rex

An OpenCode TUI plugin for Rex terminals. Each subagent and background shell
command gets its own unfocused tab in the same Rex session. OpenCode's own behaviour is unchanged.

- **Subagents** open in OpenCode's own TUI (`opencode --session <child>`), which has no prompt.
  If you navigate away, the tab returns to its subagent.
- **Background shell commands** follow the output file OpenCode writes.
- Tabs close 10 seconds after success. Failed, interrupted or non-zero tasks stay open, marked `✗`.
- Quitting OpenCode closes its tabs. The tasks themselves are not stopped.

Subagent tabs aren't strictly read-only: you can approve permissions and interrupt nested work from them.
Close one early through Rex.

## Install

Add the directory to `plugins` in `~/.config/opencode/cli.json`:

```json
{ "plugins": ["/path/to/opencode-rex"] }
```

To change the close delay (milliseconds):

```json
{ "plugins": [{ "package": "/path/to/opencode-rex", "options": { "closeDelay": 30000 } }] }
```

## Limits

- Built for OpenCode 2.6.6. Background commands rely on the experimental `experimental.job.updated` event.
- With `session.permissions` set to `autoaccept` in `cli.json`, a viewer auto-accepts too, as the main TUI does.
- Does nothing outside Rex or with `--standalone`. With a remote `--server`, shell output files aren't reachable.
- Two TUIs showing the same session each open their own tabs.
- Image, video and script jobs have no tab.

## Development

`bun install`, `bun test`, `bun run typecheck`
