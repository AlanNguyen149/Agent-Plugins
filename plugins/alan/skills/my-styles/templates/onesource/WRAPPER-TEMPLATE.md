---
name: <name>
description: <verbatim copy of the canonical .agents/skills/<name>/SKILL.md description>
---

# <Title> (Claude wrapper)

This is the Claude discovery wrapper for the **<name>** skill. The canonical
definition — full purpose, workflow, output format, and self-improving memory —
lives under `.agents/` so Codex and Claude share one source of truth.

When this skill runs:

1. Read and follow `.agents/skills/<name>/SKILL.md` exactly.
2. Read the references it points to, including `.agents/skills/<name>/references/memory.md` <and any other references/*.md>.
3. Apply the project rules in `CLAUDE.md` / `AGENTS.md` and `.agents/rules/`.
4. Write any skill self-improvement back to `.agents/skills/<name>/references/memory.md` (the single canonical copy), never a Claude-side duplicate.

Do not duplicate the skill logic here. If this wrapper and the canonical file ever
disagree, `.agents/skills/<name>/SKILL.md` wins.
