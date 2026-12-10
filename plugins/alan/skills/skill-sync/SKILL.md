---
name: skill-sync
description: |
  Keep this machine's Codex and Claude skills in lockstep. Codex's ~/.codex/skills/
  is the single source of truth; ~/.claude/skills/ is a symlink mirror of it so both
  tools run the exact same SKILL.md files with zero duplication. Run this after
  creating, renaming, or deleting a skill, after a `gstack upgrade`, or whenever
  Claude and Codex skill lists look out of sync. Use when the user says: "sync skills",
  "sync codex and claude", "mirror skills to claude", "reconcile skills", or after any
  skill add/edit/delete. It runs ~/.codex/sync-skills-to-claude.sh, which is idempotent,
  never deletes real (non-symlink) skill dirs, and reports orphans for manual resolution.
---

# skill-sync — machine-wide Codex ↔ Claude skill mirror

## Model (read before changing anything)

This machine shares one set of agent skills between **Codex** and **Claude Code**.

- **Canonical location (single source of truth):** `~/.codex/skills/<name>/`
  This is Codex's native skills directory. Author, edit, and delete skills here.
  gstack skills live here as symlinks into `~/.gstack/repos/gstack/.agents/skills/`.
- **Claude mirror:** `~/.claude/skills/<name>/` — one **symlink per skill**, each
  resolved to the skill's real target directory. Claude Code officially follows
  symlinks in its skills dir, so Claude reads the *same* `SKILL.md` on disk as Codex.
- **Not mirrored:** `~/.codex/skills/.system/` (Codex-internal system skills —
  skill-creator, skill-installer, imagegen, openai-docs, plugin-creator). Claude has
  its own equivalents.

Because both tools point at the same files, an edit to a skill (or a gstack upgrade)
is instantly visible to both. The only thing that ever needs syncing is the **set of
symlinks** — i.e. when a skill is added, renamed, or removed.

## The golden rule for creating / editing / deleting skills

Whichever tool you are (Codex or Claude), a skill change is done in the canonical
Codex location, then mirrored:

1. **Create** a skill → make `~/.codex/skills/<name>/SKILL.md` (+ any files), then run sync.
2. **Edit** a skill → edit the files under `~/.codex/skills/<name>/` (or the real gstack
   target). No re-sync needed — the symlink already points there.
3. **Rename** a skill → rename under `~/.codex/skills/`, then run sync (adds the new link,
   prunes the old).
4. **Delete** a skill → remove `~/.codex/skills/<name>/`, then run sync (prunes the link).

Never author a real skill directory directly inside `~/.claude/skills/` — that creates a
Claude-only duplicate that Codex can't see. If you did, this skill reports it as an orphan
so you can move it into `~/.codex/skills/` and re-sync.

## How to run

Execute the sync script (idempotent, safe to run anytime):

```bash
bash ~/.codex/sync-skills-to-claude.sh
```

It will: link every canonical skill into `~/.claude/skills/`, update links whose target
moved, prune links whose canonical skill is gone, skip `.system` and dotfiles, and report
any real (non-symlink) orphan dirs in `~/.claude/skills/` **without deleting them**.

## After running

- If `~/.claude/skills/` did **not** exist before (first-ever sync), tell the user to
  **restart Claude Code once** so it begins watching the directory. After that, skill
  add/edit/remove is picked up live without a restart.
- Report the summary (linked / updated / pruned / orphans) back to the user.

## Safety

- Idempotent and non-destructive: only ever removes **broken or now-canonical-less
  symlinks** that this system created. Never touches real directories or user files.
- Never edits skill logic. It only reconciles the symlink mirror.
- Orphans and conflicts are reported for a human decision, never auto-resolved.
