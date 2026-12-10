# Codex Project Instructions

## Project memory

If present, consult `.codex/memory.md` for repo-specific conventions, stack
notes, and preferred workflows before making broad changes.

## Project rules

These rules are my house style, distilled from my prior projects (DeewasExpo is
the newest and strongest signal, then Deewas web, then AnphaShop guardrails).
When rules conflict, prefer: (1) intentional repo-local code already here,
(2) the newer convention.

Consult the focused rule file under `.agents/rules/` before changing the
matching area:

- `.agents/rules/project-style.md` — universal TypeScript, naming, formatting,
  file organization, comments, and dependency preferences.
- `.agents/rules/nextjs-app-router.md` — App Router pages, layouts, metadata,
  routing, caching, and server/client component boundaries.
- `.agents/rules/api-security.md` — route handlers, auth, admin routes, secrets,
  validation, email, uploads, AI calls, and external services.
- `.agents/rules/data-and-state.md` — persistence, models, request helpers,
  client stores, local storage, and sync rules.
- `.agents/rules/frontend-ui.md` — components, Tailwind/CSS tokens, responsive
  behavior, copy, icons, loading states, and UI polish.
- `.agents/rules/testing-quality.md` — formatting, test placement, verification
  commands, lint/build expectations, and quality bars.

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
`.claude/README.md` for the full model.

## Skill routing

When the user's request matches an available skill, invoke that skill first
instead of answering ad hoc or reaching for unrelated tools. Prefer the
project's gstack skills for the workflows they cover.

- Sync Codex ↔ Claude skill config -> use `skill-sync` (manual only)

Key routing rules:

- Product ideas, "is this worth building", brainstorming -> use `/office-hours`
- Bugs, errors, "why is this broken", 500 errors -> use `/investigate`
- Ship, deploy, push, create PR -> use `/ship`
- QA, test the site, find bugs -> use `/qa`
- Code review, check my diff -> use `/review`
- Update docs after shipping -> use `/document-release`
- Weekly retro -> use `/retro`
- Design system, brand -> use `/design-consultation`
- Visual audit, design polish -> use `/design-review`
- Architecture review -> use `/plan-eng-review`
- Save progress, checkpoint, resume -> use `/checkpoint` when available
- Code quality, health check -> use `/health` when available

## Web browsing

Use the `/browse` skill from gstack for web browsing tasks in this repository.
Do not use `mcp__claude-in-chrome__*` tools.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->
