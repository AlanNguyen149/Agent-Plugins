# agent-plugins

Personal Claude Code plugin marketplace.

## Install

```bash
claude plugin marketplace add <github-user>/agent-plugins
claude plugin install alan@agent-plugins
```

## Plugin: alan

| Skill | Purpose |
|---|---|
| clean-sessions | Permanently delete inactive Claude / Codex / Antigravity sessions |
| restore-sessions | Rebuild the Claude Desktop sidebar after an account switch |
| skill-sync | Mirror ~/.codex/skills into ~/.claude/skills |
| my-styles | Apply personal conventions to new Next.js / Expo projects |
| lessonify | Turn course material into an interactive HTML lesson |
| free-up-space | Scan disk, show a tick-box list, clean only the ticked caches and report before/after |
| my-rules | Apply, update or remove the owner's agent rules (CLAUDE.md / AGENTS.md) and a few Claude/Codex settings; idempotent and reversible |

Note: clean-sessions deletes data irreversibly and, by its standing rule, runs without asking.
free-up-space never deletes without a tick, and keeps trash and Docker behind an extra confirmation.

### Theme: alan-theme

Monokai with AnphaShop's turquoise as the accent.

Behind the chat lies a still wallpaper of the owner's project logos, redrawn as outlines. Each session gets an arrangement of its own.

- Desktop and mobile app: applied automatically by the mod in `hooks/`. Run `/alan-theme` to turn it off or on.
- Terminal: run `/theme` and pick alan-theme (from `themes/alan-theme.json`). The window background is the terminal's own.

### Resource Guard

Measures the machine before Claude runs a heavy shell command (video, Docker, installs, builds, tests, whole-project lint, headless browsers, AI models) and blocks it when RAM, load, memory pressure, VRAM or the number of heavy jobs is over the limit. Jobs are counted across every Claude session on the machine.

- Limits come from the machine's own hardware, by the same formulas as `my-rules`. Two profiles: "Của tôi" and the stricter "An toàn".
- On Linux with systemd, a heavy command that may run is capped with `systemd-run` (MemoryMax, CPUQuota, `nice`), unless that would change what the permission rules say.
- A blocked command waits in a queue; Claude is told when there is room again.
- `/guard` opens the pane, `/guard allow` lets the next heavy command through once, `/guard off 10m` rests in this session, `/guard on` ends the rest. Only a person can use the last three.
- While idle it runs no timer and no process. If any step of the guard fails, the command runs as written.
- Known gaps: it goes by program names, so a script that calls a heavy program inside is not seen. Docker and `ollama run` are measured but not capped, since a daemon does their work. A command typed into the desktop app's Terminal panel is measured but not capped or followed. macOS has no cap; on Windows the guard turns itself off.
