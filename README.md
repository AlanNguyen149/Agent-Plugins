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

### Theme: Monokai

- Desktop and mobile app: applied automatically by the mod in `hooks/`. Run `/monokai` to turn it off or on.
- Terminal: run `/theme` and pick Monokai (from `themes/monokai.json`).
