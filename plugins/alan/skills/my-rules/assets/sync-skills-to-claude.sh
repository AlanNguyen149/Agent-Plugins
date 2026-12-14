#!/usr/bin/env bash
#
# sync-skills-to-claude.sh - mirror Codex's canonical skills into Claude Code.
#
# ARCHITECTURE (see ~/.codex/AGENTS.md and ~/.claude/CLAUDE.md):
#   Canonical skills live under  ~/.codex/skills/<name>/   (Codex's native skills dir).
#   Claude Code only auto-discovers skills under ~/.claude/skills/<name>/, so this
#   script makes ~/.claude/skills/ a symlink mirror of ~/.codex/skills/. One source
#   of truth, zero duplication: both tools read the SAME SKILL.md on disk.
#
#   Each Claude mirror entry is a SINGLE-HOP symlink resolved to the skill's real
#   target dir (readlink -f), so gstack skills (themselves symlinks into the gstack
#   repo) don't create fragile symlink-to-symlink chains.
#
# WHEN TO RUN: after creating, renaming, or deleting a skill in ~/.codex/skills/,
#   or after a `gstack upgrade` adds/removes gstack skill links. Safe to run anytime;
#   it is idempotent. Add --prune to also remove stale Claude links (default on).
#
# It NEVER deletes a real (non-symlink) directory in ~/.claude/skills/ - those are
# reported as orphans for you to resolve by hand.

set -euo pipefail

CODEX_SKILLS="${HOME}/.codex/skills"
CLAUDE_SKILLS="${HOME}/.claude/skills"

# Codex-internal system skills are NOT mirrored to Claude (Claude has its own).
EXCLUDE=(".system")

created=0; updated=0; pruned=0; skipped=0
orphans=()

is_excluded() {
  local name="$1"
  for e in "${EXCLUDE[@]}"; do [ "$name" = "$e" ] && return 0; done
  # skip dotfiles / non-skill entries
  case "$name" in .*) return 0;; esac
  return 1
}

echo "=== sync-skills-to-claude ==="
echo "canonical: $CODEX_SKILLS"
echo "mirror:    $CLAUDE_SKILLS"
echo

if [ ! -d "$CODEX_SKILLS" ]; then
  echo "ERROR: $CODEX_SKILLS does not exist." >&2
  exit 1
fi

mkdir -p "$CLAUDE_SKILLS"

# --- 1. Mirror every canonical skill (codex -> claude) ---------------------
for entry in "$CODEX_SKILLS"/*; do
  [ -e "$entry" ] || continue
  name="$(basename "$entry")"
  is_excluded "$name" && continue

  target="$(readlink -f "$entry")"
  if [ ! -f "$target/SKILL.md" ]; then
    echo "skip   $name  (no SKILL.md at resolved target)"
    skipped=$((skipped+1))
    continue
  fi

  link="$CLAUDE_SKILLS/$name"
  if [ -L "$link" ]; then
    current="$(readlink -f "$link" 2>/dev/null || true)"
    if [ "$current" = "$target" ]; then
      continue                      # already correct
    fi
    ln -sfn "$target" "$link"
    echo "update $name  -> $target"
    updated=$((updated+1))
  elif [ -e "$link" ]; then
    # A real dir/file already sits here - do not clobber user work.
    orphans+=("$name (real path in ~/.claude/skills, not a managed symlink)")
    echo "ORPHAN $name  (real path, left untouched)"
  else
    ln -s "$target" "$link"
    echo "link   $name  -> $target"
    created=$((created+1))
  fi
done

# --- 2. Prune stale Claude symlinks (link exists, canonical gone) ----------
if [ -d "$CLAUDE_SKILLS" ]; then
  for link in "$CLAUDE_SKILLS"/*; do
    [ -L "$link" ] || continue      # only touch symlinks we manage
    name="$(basename "$link")"
    if [ ! -e "$CODEX_SKILLS/$name" ]; then
      rm "$link"
      echo "prune  $name  (no longer in canonical codex skills)"
      pruned=$((pruned+1))
    elif [ ! -e "$link" ]; then     # broken/dangling symlink
      rm "$link"
      echo "prune  $name  (dangling)"
      pruned=$((pruned+1))
    fi
  done
fi

# --- 3. Report -------------------------------------------------------------
echo
echo "--- summary ---"
echo "linked:  $created"
echo "updated: $updated"
echo "pruned:  $pruned"
echo "skipped: $skipped"
total="$(find "$CLAUDE_SKILLS" -maxdepth 1 -type l | wc -l | tr -d ' ')"
echo "claude skills now mirrored: $total"
if [ "${#orphans[@]}" -gt 0 ]; then
  echo
  echo "NEEDS YOUR DECISION (not deleted):"
  for o in "${orphans[@]}"; do echo "  - $o"; done
fi
echo
echo "NOTE: if ~/.claude/skills did not exist before this run, restart Claude Code"
echo "      once so it starts watching the new directory."
