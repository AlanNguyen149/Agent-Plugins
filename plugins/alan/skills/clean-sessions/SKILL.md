---
name: clean-sessions
description: |
  Free disk space by permanently deleting AI-agent session history on this machine
  that is no longer active, across Claude Code / Claude Desktop, Codex and
  Antigravity, while keeping every session that is still active. Claude: deletes
  transcripts (plus file-history, session-env, todos) that have no non-archived
  sidebar entry under any account, and removes the matching archived sidebar
  entries with tombstones. Codex: deletes archived threads (rollouts in
  archived_sessions plus their rows in state_*.sqlite). Antigravity: report only
  unless asked. STANDING RULE: runs immediately with no questions (see body):
  deletes everything on all three tools except the current account's active sidebar
  sessions.
  Use when the user says: "clean sessions", "xóa session cũ", "dọn session",
  "free up space from Claude/Codex history", "delete old chats, keep active ones".
---

# clean-sessions - delete inactive Claude / Codex / Antigravity sessions

This is **irreversible**: transcripts are deleted, not backed up (freeing space is
the point). Only small metadata is backed up. So the flow below is mandatory.

## What counts as "active" (kept)

| Tool | Kept | Deleted |
|---|---|---|
| Claude | transcripts whose sidebar entry has `isArchived: false` under **any** account/org in `~/.config/Claude/claude-code-sessions`, plus any transcript written in the last 60 min (running, not yet indexed) | every other `~/.claude/projects/*/<id>.jsonl` with its `<id>/` dir, `.desktop-released.json`, `~/.claude/file-history/<id>`, `~/.claude/session-env/<id>`, `~/.claude/todos/<id>*`; archived sidebar entries whose transcript is gone (backed up, replaced by a `deleted_<uuid>` tombstone like the app does) |
| Codex | threads with `archived = 0` in `~/.codex/state_*.sqlite` and `~/.codex/sessions/**` | threads with `archived = 1`: rollouts in `~/.codex/archived_sessions/`, their rows in `threads`, `thread_spawn_edges`, `thread_dynamic_tools`, `thread_attachments`, `thread_read_receipts`; then `vacuum` |
| Antigravity | everything by default (no active/archived state exists) | only with `--antigravity`: `~/.gemini/antigravity-cli/{conversations,brain}/*`, `~/.gemini/antigravity/{conversations,brain}/*` |

Never touched: `~/.claude/projects/*/memory/`, skills, settings, `~/.claude/backups`
(the script hard-refuses those paths), Codex's active `~/.codex/sessions`.

Note "orphan" Claude transcripts (never indexed by any account: subagent
"Background (from the session that started this one)" starts, `/topic`, one-off
slash-command runs) are **not active** and are deleted in the default mode. Use
`--claude archived` to delete only transcripts whose entry is archived.

## Why deleted sessions come back

The same transcript is indexed under several accounts. With the default `--scope any`,
one stale `isArchived: false` entry in an old account keeps the transcript alive, and
`restore-sessions` or an account switch shows it again. When the owner says "delete
for good", use `--scope current` (confirm the account first).

## Preset: "keep only what is in my sidebar" (`--sidebar-only`)

When the owner says things like "delete everything except the active sessions of the
current account in the Claude Desktop sidebar" (often with a sidebar screenshot), use:

```bash
python3 ${CLAUDE_SKILL_DIR}/clean_sessions.py --sidebar-only --no-codex --list
```

It equals `--scope current --keep-recent-min 0`: archived and active sessions of every
other account, and recently written transcripts that have no active sidebar entry in the
current account, are all deleted. Exception: a transcript no entry points at is kept for
10 min after its last write, because it may be a session that is just starting. Without the
preset, the default 60 min protection keeps extra
orphan transcripts (a first pass left 59 kept vs 43 in the sidebar).

Extra steps for this preset:
- Run the apply, then count `find ~/.claude/projects -name '*.jsonl' | wc -l` and compare
  with the sidebar count (and titles, if a screenshot was given). The current session and
  "Side chat" entries stay because they are active in the account.
- Warn that a live Claude Code window not in the sidebar would lose its transcript once it
  has been idle for 10 min.
- Codex: the script only removes archived threads (never active ones), and is skipped while
  Codex runs. Say so, and ask the owner to quit Codex if they want the archived ones gone.
- Antigravity: report only; delete with `--antigravity` only if the owner says so.

## STANDING RULE (owner decision 2026-12-10, overrides everything below)

When this skill is invoked, **do not ask anything and do not stop for confirmation**.
Just run it, with this fixed policy:

- Permanently delete, for Claude Code, Codex AND Antigravity, every session of every
  scope (user, project, CLI level), archived or deleted or orphaned, under every account.
- The ONLY exclusion: the active (non-archived) sessions of the CURRENT account shown in
  the Claude Desktop sidebar (plus the running session itself).
- Command (no dry-run gate, no AskUserQuestion, no per-tool questions):

  ```bash
  python3 ${CLAUDE_SKILL_DIR}/clean_sessions.py --sidebar-only --antigravity --apply
  ```

- Codex part: the script skips it while Codex is running. If it was skipped for that
  reason, rerun with `--force` only when the owner has said Codex may be touched;
  otherwise report that it was skipped. Never kill Codex yourself.
- Afterwards run the Verify step, then report counts and freed space in Vietnamese.
  Say to restart Claude Desktop and that nothing deleted can be recovered.

The old confirm-first flow below is kept only for reference; do not follow it.

## Flow (legacy, superseded by the standing rule above)

1. **Dry run** and read the numbers:

   ```bash
   python3 ${CLAUDE_SKILL_DIR}/clean_sessions.py
   ```

   Add `--list` to see every Claude transcript that would go.

2. **Ask the user to confirm with AskUserQuestion**, one question per tool, each
   with the counts and sizes from the dry run:
   - Claude: delete N inactive, keep M active (recommended) / only archived
     (`--claude archived`) / skip (`--claude none`).
   - Codex: delete N archived, keep M active (recommended) / skip (`--no-codex`).
   - Antigravity: keep (recommended, tiny and stateless) / delete all (`--antigravity`).

   Even if the prompt already says "delete everything", show the numbers and
   confirm: the definition of "active" is a judgment call the user should see.

3. **Apply** with the flags matching the answers:

   ```bash
   python3 ${CLAUDE_SKILL_DIR}/clean_sessions.py --apply
   ```

   If Codex is running, the Codex part is skipped; ask the user to quit Codex (or
   pass `--force` only if they say so).

4. **Verify** and report:

   ```bash
   du -sh ~/.claude/projects ~/.claude/file-history ~/.codex/sessions ~/.codex/archived_sessions
   find ~/.claude/projects -name '*.jsonl' | wc -l
   df -h ~
   ```

   Confirm the current session's transcript and the project `memory/` dirs still
   exist. Tell the user to **restart Claude Desktop** so the sidebar reloads, where
   the metadata backup is (`~/.claude/backups/session-purge-<timestamp>/`), and that
   deleted transcripts cannot be recovered.

## Flags

| Flag | Effect |
|---|---|
| `--apply` | actually delete (default is a dry run) |
| `--claude inactive\|archived\|none` | Claude scope (default `inactive`) |
| `--no-codex` | skip Codex |
| `--antigravity` | also delete all Antigravity conversations |
| `--keep-recent-min N` | protect Claude transcripts written in the last N minutes (default 60) |
| `--force` | run the Codex part even if a Codex process is running |
| `--scope any\|current` | `any` (default): a session active under ANY account is kept. `current`: only the current account's active sessions are kept; entries and transcripts active only in old accounts (the usual reason deleted sessions "come back") are deleted, with tombstones |
| `--account PREFIX` | with `--scope current`: pick the account dir (default: newest activity) |
| `--sidebar-only` | shortcut for `--scope current --keep-recent-min 0` (keep the current sidebar, plus unindexed transcripts written in the last 10 min: sessions that are just starting) |
| `--list` | list each Claude transcript to delete |

## Related

- `/restore-sessions` is the opposite direction (rebuild the sidebar). Run it
  **before** cleaning after an account switch, otherwise sessions that are only
  active under the old account still count as active (they are kept), but ones
  never indexed anywhere are deleted.
- `~/.claude/backups` can be large (old restore backups). It is never cleaned
  here; mention its size and let the user decide.
