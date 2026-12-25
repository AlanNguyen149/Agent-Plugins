---
name: my-rules
description: |
  Apply, update, inspect or remove nakmiers' personal agent rules on any machine:
  the global rules in ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md (no em dash, reply in
  Vietnamese, one step per reply, short session titles, Hub & Spoke with nested
  sessions, model per spoke, machine resource guard measured for THIS machine, shared
  Codex/Claude skills, no hosted Artifacts, short plain replies, ...) plus a few Claude
  and Codex settings. Idempotent: rules sit in one managed region with one marked
  block per rule, so running it again updates them, and `remove` takes them out and
  restores the previous settings. Use when the user says: "apply my rules",
  "áp dụng quy tắc của tôi", "cài quy tắc lên máy này", "update my rules",
  "cập nhật quy tắc", "remove my rules", "gỡ quy tắc", "my rules status",
  "/my-rules", or after setting up Claude Code or Codex on a new machine.
---

# my-rules - the owner's agent rules, managed

Reply to the owner in Vietnamese with full diacritics. Never write the em dash
character. Everything goes through the script; never hand-edit inside the managed
region (`<!-- alan:my-rules:begin ... -->` to `<!-- alan:my-rules:end -->`).

```bash
python3 ${CLAUDE_SKILL_DIR}/my_rules.py <list|measure|status|apply|remove> [RULES] [flags]
```

RULES are codes or ids, comma or space separated, case-insensitive (`A1 a6 hub-spoke`),
or `all`. Flags: `--dry-run` (print the diff, write nothing), `--only claude|codex`,
`--set KEY=VALUE` (override a resource-guard number, kept for later updates),
`--allow-duplicate`, `--json` (status), `--home PATH` (test on another home).

## What it manages

| Code | Rule | Writes to |
|---|---|---|
| A1-A5 | No em dash; reply in Vietnamese; teach one step per reply; session title at most 30 characters; title format `Prefix: Title Case` | CLAUDE.md, AGENTS.md |
| A6 | Hub & Spoke: when to start spokes, anti-spam, limits, briefs, verify | CLAUDE.md, AGENTS.md (Codex variant: sub-agents or threads) |
| C1, C2 | Model per spoke; stop child sessions by messaging them | CLAUDE.md, AGENTS.md |
| A7 | Machine resource guard, numbers measured on this machine (`measure`) | CLAUDE.md, AGENTS.md (Linux, macOS) |
| C3 | Never kill processes by name | CLAUDE.md, AGENTS.md |
| A8 | One skill set shared by Codex and Claude (+ installs `~/.codex/sync-skills-to-claude.sh` if missing) | both files, only when Codex and Claude are both installed |
| B1 | No hosted Artifacts, local HTML only | CLAUDE.md |
| C4-C18 | Short plain replies; short review docs; docs as local HTML; no dev server without asking; format touched files only; docs only on request; no AI trailer in commits; foreign phrases with Vietnamese meaning; lists carry links; Drive via connector else rclone; no arrow glyphs as UI text | CLAUDE.md, AGENTS.md |
| D1 | Claude settings: model opus, effort high (Sonnet 5.5 medium), autoCompactWindow 1M, theme dark, input-needed notification off, Remote Control at startup off | `~/.claude/settings.json` |
| D4 | Codex config: model, reasoning effort high, context window | `~/.codex/config.toml` |

D1 **never** touches `agentPushNotifEnabled` (push notifications must not be turned on
by this skill), `skipDangerousModePermissionPrompt`, `permissions`, `hooks` or `env`.
The script refuses a settings rule that tries.

## Step 1 - always start with status

```bash
python3 ${CLAUDE_SKILL_DIR}/my_rules.py status
```

Tell the owner in a few lines: which rules are applied (`*`), which are `up to date`,
`differs (outdated or hand-edited)` or `absent`, settings that differ, and every
**hand-written copy** it found (file and line). Use `list` to show the catalog with
what applies on this machine (Codex present or not, OS).

## Step 2 - pick the mode from what the owner asked

**Apply (first time or new rules).** If the owner named the rules ("apply all", "A1-A8,
C4"), that is the go-ahead. If not, show the catalog from `list` grouped A/B/C/D and ask
which codes they want; suggest `all`.

1. Hand-written copies: a rule with a copy outside the region is skipped, so the file
   never holds the same rule twice. Show the owner the passage (file, line, the
   section or bullet it belongs to) and offer to replace it with the managed version.
   On a yes, delete exactly that section or bullet with Edit (keep surrounding text),
   re-run `status` to confirm the copy is gone, then apply. On a no, leave that rule
   out. Use `--allow-duplicate` only if the owner asks for both.
2. Run `apply <codes> --dry-run`, summarize the change in a few lines (rules added,
   settings keys changed, files touched), then run `apply <codes>`.
3. A7 numbers come from `measure` (RAM, threads, swap, NVIDIA VRAM): start at 20% RAM
   free, keep 15%, workers 70% of threads, load 80% of threads, VRAM 85%, swap stop at
   60% of swap, `MemoryMax` 45% of RAM, `MemorySwapMax` a third of swap, 3 heavy jobs
   (2 under 12 GiB RAM or 8 threads). If the owner wants
   different limits, apply with `--set RAM_START=4 --set WORKERS=8` (keys as in
   `measure`); overrides are remembered.

**Update** (plugin updated, machine changed, a rule shows `differs`): run
`apply --dry-run` with no codes, which re-renders every applied rule. If a block
differs because someone edited it by hand inside the region, show that diff and ask
before overwriting. Then `apply`.

**Remove.** `remove <codes>` or `remove all`, with `--dry-run` first. Text blocks are
deleted (the whole region when it becomes empty; files the skill created and left
empty are deleted). Settings go back to the values they had before the first apply,
unless the owner changed them since (then they are left and reported). The sync script
from A8 is removed only if this skill installed it and it is unchanged.

## Step 3 - report

Say what changed per file, where the backups are (the script prints
`~/.config/alan/my-rules/backups/<time>/`), and that:
- rule changes take effect in **new** sessions (Claude and Codex read these files at
  session start);
- D1 settings may need a restart of the Claude desktop app or CLI, D4 a restart of
  Codex.

State lives in `~/.config/alan/my-rules/state.json` (applied rules, previous setting
values, overrides, installed files). Do not edit it by hand.

## Adding or changing a rule

Each rule is one file in `${CLAUDE_SKILL_DIR}/rules/`:

- Text rule `<CODE>-<id>.md` with frontmatter `id`, `code`, `title`, `order` (position
  in the region), `targets` (`claude codex`), optional `requires: both`, and `detect`
  (a regex that spots a hand-written copy). The body starts with a `###` heading. Lines
  between `::: tag ...` and `:::` are kept only when every tag matches: `claude`,
  `codex`, `linux`, `macos`, `nvidia`, `nonvidia`. Placeholders `{{KEY}}` come from
  `measure`. Never type the em dash or its escape in a rule file: use
  `{{EMDASH_ESCAPE}}` for the escape.
- Settings rule `<CODE>-<id>.json` with `kind` (`claude-settings` or `codex-config`),
  `file`, `set` and optional `never_touch`.

After changing a rule, bump the plugin version and run `apply` (no codes) on each
machine to roll it out.
