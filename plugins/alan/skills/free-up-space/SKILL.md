---
name: free-up-space
description: |
  Free disk space on this Linux machine safely: scan the disk, show a tick-box
  checklist of what can be cleaned (regenerable caches, package-manager stores,
  node_modules, model caches, Claude Desktop VM bundle, Docker image, journal, trash,
  plus big user data listed but never auto-deleted), then delete only what the owner
  ticked and report disk before and after. Never deletes without a tick.
  Use when the user says: "free up space", "dọn ổ đĩa", "dọn dung lượng", "disk full",
  "check my disk storage", "clean up my disk", "ổ đĩa đầy", "/free-up-space".
---

# free-up-space - scan, let the owner tick, then clean

Reply to the owner in Vietnamese with full diacritics. Never write the em dash
character. This skill removes data permanently, so the flow below is mandatory:
**scan, show checklist, wait for ticks, clean only the ticked ids, report.**

Machine resource guard applies (see ~/.claude/CLAUDE.md): `du` and `rm` here run under
`ionice -c3 nice -n 10` (the script does it). Check `free -m` before a long scan.

## Step 1 - scan

```bash
python3 ${CLAUDE_SKILL_DIR}/free_up_space.py scan --json
```

Read-only. Returns disk usage of `/` and every catalog item that exists, with real
sizes (sparse files counted by allocated blocks), warnings (app running, Docker
running) and, for `trash`, the item count plus recent and sensitive-looking names.

Also look for what the catalog cannot know, in parallel with a quick `du` (nice/ionice,
`--max-depth=1`) of `~`, `~/.cache`, `~/.config`, `~/.local` and the owner's project
folders. Report the largest finds as **group C** (owner data: rendered videos, old
project folders, app installs, work trackers). Group C items are only ever listed,
never pre-ticked, and you never delete them without the owner naming that exact item.
Describe what you do not know ("6.7G, contents unknown") instead of guessing.

## Step 2 - show the checklist

Show the owner a tick-box widget so they can choose.

1. Call `read_me` of the visualize tool with module `interactive` (silently), then
   `show_widget`.
2. Take `${CLAUDE_SKILL_DIR}/checklist-widget.html`, replace the literal `__DATA__` with
   the scan JSON (add group C items as `{id, group:"C", name, desc, size_gb}` and
   optional `pill`), and pass it as `widget_code`.
3. The widget groups items A (safe caches), B (regenerable, costs a download or a
   reinstall) and C (owner data), has a total counter and a send button that calls
   `sendPrompt` with the chosen ids.
4. Introduce it with one short sentence before the call. No clean-up yet.

If no widget tool is available, use AskUserQuestion with `multiSelect: true`, one
question per group (max 4 options each; split B if needed).

Say nothing is deleted yet. If the owner says "don't carry on" or "wait", stop and
wait; picking items does not mean "go".

## Step 3 - clean only the ticked ids

Wait for the owner's message listing ids, then:

```bash
python3 ${CLAUDE_SKILL_DIR}/free_up_space.py clean <id> [<id> ...] --dry-run   # optional preview
python3 ${CLAUDE_SKILL_DIR}/free_up_space.py clean <id> [<id> ...]
```

The script orders safest first, `claude-cache` near the end (the app is running) and
`trash` last. It prints per item what it removed, then disk before and after.

Catalog ids: `chrome-cache pnpm-store npm-cache bun-cache nvidia-cache playwright
codex-installers small-caches claude-cache journal trash` (group A) and
`codex-runtimes huggingface whisper claude-vm docker node-modules` (group B).
Project-specific caches with a one-off name (for example an app cache under
`~/.cache/<app>-xxxx`) are not in the catalog: inspect them yourself with `ls -la`
and `du`, then `rm -rf -- <absolute path>` only after the owner ticked that exact item.

### Rules learned the hard way (do not skip)

- **Inspect before deleting any folder that is not a pure cache.** `ls -la` it and look
  for entries modified in the last 3 days. A whole-folder delete of
  `~/.cache/codex-update-manager` once destroyed a live `workspaces/` folder; the catalog
  now removes only its `downloads/`. Prefer deleting the known-regenerable subfolder
  over its parent.
- **Trash is permanent.** Before `--yes-trash`, show the owner the item count, the
  `recent` names (last 3 days) and any `sensitive` names (`.env*`, keys, tokens) from
  the scan and get a clear yes. The default clean run skips trash without `--yes-trash`.
- **Docker:** deleting `Docker.raw` removes every image, container and volume, including
  databases in volumes. The script refuses while Docker Desktop runs. Say this plainly
  before it is ticked and again if it is ticked.
- **Chrome / Claude Desktop running:** the script warns. Closing the app first is best;
  deleting cache under a running app is usually harmless but may be partly rewritten, so
  the freed number can come out lower than estimated. `claude-vm` is re-downloaded
  (about 1.4G) the next time a VM mode runs.
- **node_modules** are removed only where a lockfile exists in the project or a parent
  workspace, so `pnpm install` / `bun install` brings them back. Tell the owner which
  install command to run per project (`pnpm-lock.yaml` -> pnpm, `bun.lock` -> bun,
  `package-lock.json` -> npm). Skip them if a dev server is running.
- **journal** needs passwordless sudo. If `sudo -n` fails, tell the owner to run
  `sudo journalctl --vacuum-size=200M` themselves; never ask for or type a password.
- **Never touch:** `~/.config/google-chrome` (logins), `~/.claude/projects/*/memory`,
  skills, settings, git repos' `.git`, `.env` files, anything outside `$HOME`.
- Group C items (videos, tools folders, `.idea/work-trackers`, uninstalling apps) are
  the owner's data. For each ticked C item, list what is inside, say what you
  propose to delete (for example only `film.mp4` renders, keep sources), and get a
  second yes.

## Step 4 - report

Run `df -h /` and give a short Vietnamese summary:

| | Before | After |
|---|---|---|
| Used on `/` | .. | .. |
| Free | .. | .. |

State honestly: items skipped (trash without yes, Docker running), estimate versus real
freed space and why they differ, anything you removed that you had not inspected, and the
reinstall commands for deleted `node_modules`. Do not commit anything.

## Adding items

Add a dict to `CATALOG` in `free_up_space.py` (`id`, `group`, `name`, `paths` relative to
`$HOME`, `desc`, optional `mode: "contents"`, `proc`). Only regenerable data belongs in
the catalog; anything else is group C and handled by hand.
