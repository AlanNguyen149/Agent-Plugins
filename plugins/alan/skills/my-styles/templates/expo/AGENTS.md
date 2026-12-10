# Codex Project Instructions

This is an **Expo (React Native)** app. Prefer existing patterns under `src/`,
`app.json`, and Expo's docs; do not assume Next.js or web-only stacks.

## Project memory

If present, consult `.codex/memory.md` for repo-specific conventions, stack
notes, and preferred workflows before making broad changes.

## Project rules

My house style. Read the focused rule file before changing the matching area:

- `.agents/rules/project-style.md` — universal TypeScript, naming, formatting,
  file organization, comments, and dependency preferences.
- `.agents/rules/frontend-ui.md` — components, Tailwind/NativeWind tokens,
  responsive behavior, copy, icons, loading states, and UI polish.
- `.agents/rules/data-and-state.md` — persistence, request helpers, stores,
  storage, and sync rules.
- `.agents/rules/testing-quality.md` — test placement, verification commands,
  lint/build expectations, and quality bars.

Cursor-style rules (also authoritative) live under `.cursor/rules/`:

- `language-standards` — English-only identifiers/comments, capitalized
  comments, brace-less single statements (always applies).
- `component-patterns` — React Native component structure, props, hook ordering,
  and import ordering.

## Dual-tool layout (Codex + Claude — one source of truth)

This project is shared by **Codex** and **Claude Code** with zero duplication.
Everything agent-facing is canonical under `.agents/` and both tools read it:

- `.agents/rules/` — the coding/operating rules above (read the focused file).
- `.agents/_shared/` — durable project memory + reusable systems + assets (optional).
- `.agents/skills/<name>/` — canonical project skills: `SKILL.md` +
  `references/memory.md` (self-improving, single copy) + `agents/openai.yaml`.
- `.claude/skills/<name>/SKILL.md` — thin **delegating wrappers** for Claude
  discovery only; they point back to the canonical `.agents/skills/<name>/SKILL.md`,
  which always wins. (Wrappers, not symlinks, so the repo is git/Windows-safe.)

This file (`AGENTS.md`) is Codex's root entry point; `CLAUDE.md` is just
`@AGENTS.md`, so the root instructions never drift. Edit skill logic and memory
**only** under `.agents/skills/`. After adding/editing/removing a skill, run the
**skill-sync** skill to regenerate the Claude wrappers + Codex metadata. See
`.claude/README.md` for the full model. (The Expo `.cursor/rules/` files remain
authoritative for RN component/language standards.)

## Skill routing

When the user's request matches an available skill, invoke that skill first.
Prefer gstack skills for the workflows they cover.

- Sync Codex ↔ Claude skill config -> use `skill-sync` (manual only)

Key routing rules:

- Product ideas, brainstorming -> use `/office-hours`
- Bugs, errors, 500s -> use `/investigate`
- Ship, deploy, PR -> use `/ship`
- QA, test the app -> use `/qa`
- Code review -> use `/review`
- Update docs after shipping -> use `/document-release`
- Weekly retro -> use `/retro`
- Design system, brand -> use `/design-consultation`
- Visual/design polish -> use `/design-review` (or `/ios-design-review`)
- Architecture review -> use `/plan-eng-review`

## Web browsing

Use the `/browse` skill from gstack for web browsing tasks in this repository.
Do not use `mcp__claude-in-chrome__*` tools.
