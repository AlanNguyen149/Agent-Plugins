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

### Theme: alan-theme

Monokai with AnphaShop's turquoise as the accent, in dark and light.

Behind the chat lies a still wallpaper of the owner's project logos, redrawn as outlines, strewn anew each time the desktop app is opened and the same in every session until it is closed (on Linux; elsewhere always the same). `node tools/theme/build.mjs` works out the colors again.

- Desktop and mobile app: applied automatically by the mod in `hooks/`. Run `/alan-theme` to turn it off or on, or `/alan-theme background` for the wallpaper alone. It follows the app's own light or dark setting; `/alan-theme light` or `dark` fixes one, `/alan-theme auto` follows again.
- Terminal: run `/theme` and pick alan-theme or alan-theme-light (from `themes/`). The window background is the terminal's own.
