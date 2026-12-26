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
| feature-tour | Make an interactive how-to page for a feature: simplified real screens, simulations and use cases, designed anew for each subject |
| free-up-space | Scan disk, show a tick-box list, clean only the ticked caches and report before/after |
| my-rules | Apply, update or remove the owner's agent rules (CLAUDE.md / AGENTS.md) and a few Claude/Codex settings; idempotent and reversible |

Note: clean-sessions deletes data irreversibly and, by its standing rule, runs without asking.
free-up-space never deletes without a tick, and keeps trash and Docker behind an extra confirmation.

### Session monitor

A small cluster above the prompt's right corner, from the mod in `hooks/`.

- The figures: the RAM, CPU, GPU, VRAM and swap this session uses, its `claude` process and every command it started, each behind an icon (words in a terminal); one that is zero is left out. Press them to open or close a pane at the right with the same figures for the session and for the whole machine, and the session's largest processes when Claude is not alone.
- The three dots show `/alan:restore-sessions` and `/alan:clean-sessions` in place of the figures, for 8 seconds. Cleaning cannot be undone, so it asks once more first. While Claude works, a pressed command waits for the turn to end.

Run `/alan-monitor` to turn it off or on, or `/alan-monitor on` or `off`. It works at once in the session where it is typed, also during a turn, and in every session started after it; other open sessions keep what they have. While off, nothing is measured.

It is made to cost next to nothing. Each session measures only itself, and never while it is idle with no command running and the pane closed. `nvidia-smi` runs only while the pane is open or the session may be on the GPU. CPU is a share of the whole machine.

| | Linux | macOS | Windows |
|---|---|---|---|
| Read with | one tiny `sh` over `/proc` | one `sh` with `ps`, `sysctl`, `vm_stat` | PowerShell |
| During a turn, every | 10 s | 15 s | 60 s |
| While a command still runs after it, every | 30 s | 45 s | 3 min |
| With the pane open, every | 3 to 15 s | 5 to 15 s | 10 to 30 s |
| Session's RAM and CPU | yes | yes | yes |
| Session's swap | yes | not told | not told |
| Session's GPU | NVIDIA | no | NVIDIA, often not told |
| Machine's RAM, CPU and swap | yes | yes | yes |
| Machine's GPU | NVIDIA | no | NVIDIA |

On macOS and Windows a command that starts and ends between two measurements is not counted, and RAM includes files shared with other programs, which Linux leaves out. **macOS and Windows have been tested with made-up answers only, never on a real machine.**

The `restore-sessions` and `clean-sessions` commands behind the three dots are written for Linux.

### Theme: alan-theme

Monokai with AnphaShop's turquoise as the accent, in dark and light.

Behind the chat lies a still wallpaper of the owner's project logos, redrawn as outlines, strewn anew each time the desktop app is opened and the same in every session until it is closed (on Linux; elsewhere always the same). `node tools/theme/build.mjs` works out the colors again.

- Desktop and mobile app: applied automatically by the mod in `hooks/`. Run `/alan-theme` to turn it off or on, or `/alan-theme background` for the wallpaper alone. It follows the app's own light or dark setting; `/alan-theme light` or `dark` fixes one, `/alan-theme auto` follows again.
- Terminal: run `/theme` and pick alan-theme or alan-theme-light (from `themes/`). The window background is the terminal's own.
