---
id: shared-skills
code: A8
title: One skill set shared by Codex and Claude
order: 80
targets: claude codex
requires: both
detect: Shared skills between Codex and Claude
---
### Shared skills between Codex and Claude

This machine runs **both Codex and Claude Code**, and they share ONE set of agent
skills. Do not maintain two diverging copies.

- **Single source of truth:** `~/.codex/skills/<name>/` (Codex's native skills dir).
- **Claude mirror:** `~/.claude/skills/<name>/` is a **symlink mirror** of it (one
  resolved symlink per skill). Claude Code follows these symlinks and reads the same
  `SKILL.md` files Codex uses.
- **Not mirrored:** `~/.codex/skills/.system/` (Codex-internal system skills).
- Plugin skills (installed through a plugin marketplace) are not part of this mirror.

When creating, editing or deleting a skill:

1. **Create**: author `~/.codex/skills/<name>/SKILL.md` (+ files), then run the sync.
2. **Edit**: edit the files under `~/.codex/skills/<name>/`. No re-sync needed.
3. **Rename / Delete**: do it under `~/.codex/skills/`, then run the sync.

Never author a real skill directory directly inside `~/.claude/skills/`: that creates
a Claude-only copy Codex cannot see.

Sync (idempotent, prunes stale links, skips `.system`, never deletes real directories,
reports orphans): `bash ~/.codex/sync-skills-to-claude.sh`. Also run it after a
`gstack upgrade` or any tool that adds or removes skills.
::: claude

> First-time note: `~/.claude/skills/` must exist when a Claude Code session starts for
> its skills to be watched. If you just created it, restart Claude Code once.
:::
