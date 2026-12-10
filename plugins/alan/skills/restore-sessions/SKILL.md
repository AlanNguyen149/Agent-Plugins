---
name: restore-sessions
description: |
  Rebuild the Claude Desktop left-sidebar session list from the Claude Code
  transcripts on this machine, pulling titles and starred state from all accounts
  that ever indexed them. Fixes the case where switching Claude accounts (new
  subscription, hit a usage limit, work vs personal login) leaves the sidebar empty
  even though every conversation is still on disk — the transcripts are
  account-agnostic but the sidebar index is stored per account. Restores the sidebar
  the user HAD: sessions they deleted in the app, and sessions they archived, are
  skipped unless the prompt explicitly asks for them. Additive and reversible:
  writes a manifest plus an undo script. Keeps the parent/child (side session and
  fork) tree intact so the sidebar renders nested the way it did before, and can be
  limited to conversations still active under another account.
  Use when the user says: "restore my sessions", "restore my sidebar", "my old
  sessions are missing", "I switched accounts and lost my chats", "recover Claude
  Desktop sessions", "only restore the active ones", or after any Claude Desktop
  account switch.
---

# restore-sessions — rebuild the Claude Desktop sidebar from transcripts on disk

## The model (read this before touching anything)

Claude Desktop keeps conversations and the sidebar in **two separate places**:

| What | Where | Scoped by |
|---|---|---|
| The conversation itself | `~/.claude/projects/<encoded-cwd>/<cliSessionId>.jsonl` | nothing — account-agnostic |
| The sidebar entry | `~/.config/Claude/claude-code-sessions/<accountUuid>/<orgUuid>/local_<uuid>.json` | account **and** org |

A sidebar entry is just metadata (`cliSessionId`, `cwd`, timestamps, `title`,
`isArchived`) pointing at a transcript. **Switching accounts does not migrate the
index**, so the new account's directory is empty and every prior conversation
looks gone — while all the actual content sits untouched in `~/.claude/projects`.

Two more things that live in the same tree and matter here:

- `deleted_<uuid>` — 13-byte tombstones (an epoch-ms timestamp). Deleting a session
  in the UI leaves one of these instead of the entry. They shadow that exact
  `local_<uuid>`, which is why this skill always mints **fresh** session UUIDs.
- `<cliSessionId>.desktop-released.json` in the project dir — written when the app
  deletes a session, releasing its transcript for garbage collection (30d default
  retention). Unlike the tombstone this is keyed by `cliSessionId`, so it is **the**
  durable record that a given conversation was deleted — this skill reads it both
  to decide what to leave alone and, for what it does restore, to clear the GC flag.

The app reads the sidebar directory **only when an account initializes**. Writing
files into a running app changes nothing on screen — a restart is required.

## What it restores by default — and what it deliberately does not

Restoring a sidebar means restoring **the sidebar the user had**, not every
conversation that ever existed on disk. A full unfiltered run is 150+ entries, most
of them things the user already threw away; they then delete them all by hand, which
re-arms the GC flag on every one. So two categories are **held back by default**:

| Held back | How it is detected | Restore it with |
|---|---|---|
| Deleted in the app | a `*.desktop-released.json` marker next to the transcript | `--include-deleted` |
| Archived | `isArchived` on an existing entry under **any** account | `--include-archived` |

Both are reported in the run summary with their counts, so nothing is hidden — the
user can see there are 167 deleted sessions available and ask for them.

**Only widen the default when the user's prompt actually asks for it** — "include my
archived ones", "I want the deleted ones back too", "restore absolutely everything".
Do not pass these flags speculatively; putting back a conversation someone deleted is
not a neutral act, and `--include-deleted` also clears that transcript's GC flag.

**Narrowing the other way: `--active-elsewhere`.** The default still restores any
transcript that has no entry in the target account and is not deleted/archived,
including transcripts that **no account ever indexed** (orphans such as subagent
"Background (from the session that started this one)" starts, `/topic`, one-off
slash-command sessions). When the user says "only restore what is still active in
my other accounts" / "not archived, not deleted", pass `--active-elsewhere`: it
requires a **non-archived** entry under some other account/org, which drops those
orphans and archived entries in one go. In the dry run compare the two counts
(with and without the flag) and tell the user what the flag excluded.

Children are always restored **with their parent link** (see "Parent/child tree"
below). When restoring by wave with `--since`/`--limit`/`--project`, make sure a
child's parent is in scope too, or the link is dropped with a `warn:` line.

## Run it

Dry run first — always show the user what will be restored:

```bash
python3 ${CLAUDE_SKILL_DIR}/restore_sessions.py
```

Then apply:

```bash
python3 ${CLAUDE_SKILL_DIR}/restore_sessions.py --apply
```

Then tell the user to **restart Claude Desktop**. Nothing appears until they do.

### Narrowing it down further

Filters combine, and the script is safe to re-run — already-indexed sessions are
skipped — so restoring in waves (`--since` recent first, widen later) works fine.

```bash
# only what was active this month
python3 ${CLAUDE_SKILL_DIR}/restore_sessions.py --since 2026-09-01

# only one project, and skip one-question throwaways
python3 ${CLAUDE_SKILL_DIR}/restore_sessions.py --project Port4lio --min-turns 5

# just the 20 most recent
python3 ${CLAUDE_SKILL_DIR}/restore_sessions.py --limit 20
```

| Flag | Effect |
|---|---|
| `--include-deleted` | also restore sessions deleted in the app (**off by default**; also clears their GC flag) |
| `--include-archived` | also restore sessions archived under any account (**off by default**) |
| `--active-elsewhere` | only restore conversations that still have a **non-archived** entry under another account/org (drops transcripts that no account ever indexed; implies skipping archived) |
| `--include-all` | shorthand for `--include-deleted --include-archived --include-empty` |
| `--since YYYY-MM-DD` | only sessions last active on/after that date |
| `--project SUBSTR` | only sessions whose `cwd` contains SUBSTR (case-insensitive) |
| `--limit N` | only the N most recently active matches |
| `--min-turns N` | skip sessions with fewer than N user turns (default 1) |
| `--include-empty` | also restore transcripts with no assistant reply (normally skipped as unresumable) |
| `--only <cliSessionId>` | a single transcript |
| `--org <uuid>` | pick the org, when the account has several |
| `--quiet` | summary only, no per-session list |

## What it does, in order

1. Reads `lastKnownAccountUuid` from `~/.config/Claude/config.json` to find the
   signed-in account, then picks that account's most recently active org dir.
2. Indexes every `*.desktop-released.json` marker — the deleted set.
3. Scans every `~/.claude/projects/*/*.jsonl`, extracting `cwd`, git branch, first
   and last timestamps, model, turn counts, and the `ai-title` record. Sidechain
   (subagent) turns are ignored — they are not the session.
4. Drops anything already indexed under the active account (no duplicates — the
   script is safe to re-run), anything deleted or archived unless asked for, and
   anything with no assistant reply.
5. Resolves a title per session, best source first:
   **existing entry under any account** (survives user-set titles and starred
   state) → **the app's own `main.log`** (recovers titles for sessions whose entry
   was already deleted) → the transcript's **`ai-title`** → the **first user
   message**, cleaned of slash-command and system-reminder markup.
6. Pre-assigns a fresh `local_<uuid>` to every session in the run, then writes one
   `local_<fresh-uuid>.json` each with real timestamps, so the sidebar orders them
   exactly as they happened. For sessions that were children (`spawnedFrom` /
   `forkedFromSessionId` on any account's entry) it resolves the old parent id to
   a `cliSessionId`, then re-points the link at the parent's new id (same run) or
   at the id the parent already has in the target sidebar. The dry run prints
   `↳ child of: <parent title>` under each such session.
7. Clears and backs up any `*.desktop-released.json` for sessions it restored.
8. Drops a manifest and `undo-restore.sh` in
   `~/.claude/backups/session-restore-<timestamp>/`.

## Parent/child tree is preserved

Side sessions and forks record their parent as a `local_*` id in
`spawnedFrom.sessionId` (and `forkedFromSessionId`), which is what makes the
sidebar render a tree. Because restored entries get fresh ids, the script resolves
each parent to its `cliSessionId` and re-points the link at the parent's new id
(or at the id it already has in the target sidebar). If a parent is not in the
target sidebar at all (e.g. it was archived and held back), the link is dropped
with a `warn:` line rather than left dangling: restore the parent too
(`--include-archived`) to keep the tree.

## Undo

```bash
~/.claude/backups/session-restore-<timestamp>/undo-restore.sh
```

Quit Claude Desktop first. It deletes only the entries that run created and
restores the release markers it cleared. (Backup dirs from before the rename are
named `session-import-*` and carry an `undo-import.sh`; they still work.)

## Deleting a restored session re-arms the GC hazard

If the user clears restored entries from the sidebar, the app writes a fresh
`*.desktop-released.json` for **every** one, re-flagging those transcripts for
garbage collection. The conversations are then on a retention clock even though the
user only meant to tidy their sidebar.

This is precisely why the defaults above are narrow. If it happens anyway, sweep the
flags:

```bash
find ~/.claude/projects -name '*.desktop-released.json' | wc -l
```

Back them up and clear them the same way this script does — **unless the user
genuinely wants those conversations gone**, in which case leaving the flags is
correct and the transcripts age out on their own. Check with them; clearing a sidebar
entry and destroying the transcript are very different intents, and the UI does not
distinguish them.

## Purging instead of restoring

To go the other way — strip archived and previously-deleted entries out of the
active sidebar — remove the matching `local_*.json` and write a `deleted_<uuid>`
tombstone containing the current epoch-ms next to it, which is exactly what the app
does. Back up the entry first. Do **not** delete the transcript `.jsonl` unless the
user explicitly asks for the conversation itself to be destroyed; that is
irreversible and is a separate, confirmed decision.

## Known limits — say these out loud rather than working around them

- **Children with no transcript cannot be restored.** A side session that was
  created but never ran has an entry with an empty `cliSessionId` and no `.jsonl`
  (the active-account listing shows them as `NOTR`). Nothing exists to resume, so
  they are skipped; name them to the user instead of fabricating entries.
- **Archived children stay archived.** Restoring a parent does not pull its
  archived children back; only `--include-archived` does.
- **Sidebar custom groups are not restored.** Group definitions and assignments
  live in Chromium Local Storage (`~/.config/Claude/Local Storage/leveldb`), keyed
  by `<accountUuid>/<orgUuid>` scope, with assignments keyed by the *old* local
  session ids. On an account switch the app logs
  `setCustomGroups: … dropped (identity mismatch)`. The old scope's data is still
  in leveldb and readable, but the app holds the DB lock while running, so writing
  there risks corrupting it. Offer to remap it only with the app fully quit, and
  treat it as a separate, explicitly-confirmed job.
- **`permissionMode` is set to `default`**, not whatever the session originally
  ran with. Pre-authorizing `bypassPermissions` on sessions the user did not
  choose to reopen is not this skill's call. Mention it; they re-pick per session.
- **Cowork / local-agent-mode sessions** (`~/.config/Claude/local-agent-mode-sessions`)
  are a different store and are out of scope.
- **Transcripts already garbage collected** cannot be recovered — there is nothing
  left to index. Check `~/.claude/backups` and `~/.claude/file-history` before
  telling the user something is unrecoverable.

## Verifying afterwards

After the restart, the app logs the count it picked up:

```bash
grep "Loaded .* persisted sessions" ~/.config/Claude/logs/main.log | tail -3
```

That number should match the sidebar. If it is short, re-run the dry run — it
reports exactly which transcripts are still unindexed, and why.
