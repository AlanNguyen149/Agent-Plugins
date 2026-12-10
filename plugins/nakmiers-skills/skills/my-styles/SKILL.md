---
name: my-styles
description: |
  Apply nakmiers' personal coding style, conventions, tooling, and config to a
  project — so a new (or existing) repo instantly matches how I build. Sets up
  Prettier (no-semi, single-quote, LF, printWidth 80), ESLint flat config,
  tsconfig `@/*` alias + strict, .vscode settings, package.json scripts
  (dev/build/clean/lint/format/test), AGENTS.md + CLAUDE.md, my distilled
  .agents/rules/ (and .cursor/rules for Expo), Tailwind token scaffold + cn()
  helper, and .gitignore hygiene. Also sets up my Codex <-> Claude "one source of
  truth" layout: canonical .agents/ (rules, skills, shared brain) with thin
  .claude/skills/ delegating wrappers and a project-local skill-sync engine, so
  both tools share everything with zero duplication. Use when I say: "apply my
  styles", "my styles", "set up my conventions", "make this match my projects",
  "scaffold my config", "set up codex and claude sharing", or right after creating
  a new Next.js web app or Expo app. Auto-detects web (Next.js) vs Expo (React
  Native) and applies the matching template set.
---

# my-styles — nakmiers' project style & conventions

Turn any project into "one of mine." This skill drops in my configs, scripts,
agent rules, and design tokens, then aligns the codebase to my conventions. It
is built from my real projects, in priority order: **DeewasExpo** (newest,
strongest signal) → **Deewas** (web) → **AnphaShop** (mature guardrails). When
conventions conflict, the newer one wins — except intentional code already in
the target repo.

All drop-in files live under this skill's `templates/` directory. Resolve it
once:

```bash
# Works whether invoked from the Codex canonical dir or the Claude symlink.
SKILL_DIR="$HOME/.codex/skills/my-styles"
[ -d "$SKILL_DIR/templates" ] || SKILL_DIR="$(cd "$(dirname "$0")" && pwd)"
TPL="$SKILL_DIR/templates"
ls "$TPL"   # common/  web/  expo/
```

---

## Step 0 — Detect the stack

Decide which template set to layer on top of `templates/common/`:

- **web** — `next` in `package.json` deps, or `next.config.*` present, or an
  `app/` / `src/app/` dir. Uses `templates/web/`.
- **expo** — `expo` in deps, or `app.json` with an `expo` key, or
  `metro.config.js`. Uses `templates/expo/`.
- If neither is obvious, ask me which one (or "generic TS" = common only).

Confirm the target directory is the project root (has or will have
`package.json`). If the repo is empty, scaffold the base app first the way I'd
start it (`bunx create-next-app@latest` for web, `bunx create-expo-app@latest`
—or an Expo Router template— for mobile), **using Bun**, then continue.

> I use **Bun** everywhere (`bun.lock` is committed; no `packageManager` field).
> Run all installs/commands with `bun` / `bunx`.

---

## Step 1 — Formatting (Prettier) — the strongest fingerprint

Copy `templates/common/.prettierrc` to the repo root. Non-negotiable core:

- **No semicolons**, **single quotes**, `arrowParens: "avoid"` (so `x => x`)
- `printWidth: 80`, `tabWidth: 2`, spaces (no tabs)
- **`endOfLine: "lf"`**, `trailingComma: "es5"`
- `singleAttributePerLine: true` (one JSX prop per line when wrapping)
- `prettier-plugin-tailwindcss` for class sorting, with my custom
  className-carrying attributes registered in `tailwindAttributes`

For **Expo**, prefer `templates/expo/.prettierrc` (same core + extra
`tailwindAttributes`) and also copy `templates/expo/.prettierignore`.

Install dev deps if missing: `prettier prettier-plugin-tailwindcss`.

---

## Step 2 — ESLint (flat config)

- **web**: copy `templates/web/eslint.config.mjs` (extends
  `eslint-config-next/core-web-vitals` + `/typescript`; `curly: ['warn','multi']`,
  `@typescript-eslint/no-explicit-any: 'error'`, `no-console` allows
  `warn`/`error`/`info`, unused vars ignored via `^_`). Ignores
  `.next .claude .cursor .codex`.
- **expo**: copy `templates/expo/eslint.config.mjs` (typescript-eslint + react +
  react-hooks + react-native; same `curly`, `no-explicit-any: error`,
  `no-console`, `^_` rules).

Install the matching eslint plugins the config imports.

---

## Step 3 — TypeScript

Ensure `tsconfig.json` has, merging into (not clobbering) the framework's
generated file:

- `"strict": true`
- `"paths": { "@/*": ["./src/*"] }` (web) — Expo uses `{ "@/*": ["src/*", "*"] }`
  and extends `expo/tsconfig.base` (see `templates/expo/tsconfig.json`).

Reference full files: `templates/web/tsconfig.json`, `templates/expo/tsconfig.json`.
`@/*` → `src/*` is the ONLY import alias I use.

---

## Step 4 — package.json scripts

Merge the scripts from `templates/<stack>/package.scripts.json` into the repo's
`package.json`: for any key that exists in the template (`dev`, `build`,
`clean`, etc.), **overwrite the repo's value with the template's**, even if the
repo already has that key — the template is the source of truth, so re-running
this skill picks up template changes like the port-kill `dev` script below.
Leave every other, non-template script in the repo untouched. Every project of
mine has:

- **web**: `dev build start clean lint lint:fix format format:check test test:watch`
- **expo**: `dev("expo start -c") clean lint lint:fix build:ios build:android`

`clean` is always `rm -rf .next node_modules bun.lock` (web) /
`rm -rf .expo node_modules bun.lock` (expo). Do NOT run `clean` unless asked.

**web `dev`** kills anything stuck on port 3000 before starting: `fuser -k
3000/tcp 2>/dev/null; grep -oP '(?<="pid":)[0-9]+' .next/dev/lock 2>/dev/null |
xargs -r kill -9 2>/dev/null; next dev`. A killed/crashed `next dev` can leave
its port bound or a stale `.next/dev/lock` with the dead PID, so the next `bun
run dev` hangs or errors instead of starting cleanly.

---

## Step 5 — Editor + the Codex ↔ Claude one-source-of-truth layer

This is the mechanism that lets Codex and Claude share this project with **zero
duplication**: everything agent-facing is canonical under `.agents/`, and Claude
gets thin delegating wrappers under `.claude/skills/`. (Machine-level skills use
symlinks; a git-committed project uses **wrapper files** instead, so it stays
git- and Windows-safe.) All templates for this live in `templates/onesource/`.

**Editor:**
- **`.vscode/settings.json`** — copy `templates/common/vscode-settings.json`
  (format-on-save via Prettier, `source.organizeImports` + `source.fixAll.eslint`
  on save, 2-space, `updateImportsOnFileMove: always`). Update `cSpell.words`
  with project-specific terms.

**Root docs (single-sourced):**
- **`AGENTS.md`** — copy `templates/<stack>/AGENTS.md` (Codex entry point; it
  documents the dual-tool layout and skill routing).
- **`CLAUDE.md`** — copy `templates/common/CLAUDE.md` (just `@AGENTS.md`, so
  Claude reads the exact same root instructions — no drift).

**Canonical `.agents/` layer:**
- **`.agents/README.md`** — copy `templates/onesource/agents-README.md`.
- **`.agents/rules/`** — copy the whole `templates/common/rules/` folder here.
  These 6 files + README are my canonical, framework-aware coding standard and the
  thing agents read before editing matching code. Both tools read them directly.
- **`.agents/_shared/`** — create only when the project needs durable shared
  memory/systems/assets (optional; keep it small).
- **`.agents/skills/`** — canonical home for any project-local skills.

**Claude compatibility layer:**
- **`.claude/README.md`** — copy `templates/onesource/claude-README.md` (explains
  the whole model to future sessions).
- **`.claude/skills/`** — holds one thin wrapper per canonical skill.

**Install the `skill-sync` engine** (this is what maintains the mechanism):
- Copy `templates/onesource/skill-sync/` → `.agents/skills/skill-sync/`
  (its `SKILL.md`, `references/memory.md`, `agents/openai.yaml`).
- Copy `templates/onesource/skill-sync-wrapper.md` →
  `.claude/skills/skill-sync/SKILL.md`.
- Also copy `templates/onesource/gen-claude-wrappers.sh` to
  `.agents/skills/skill-sync/gen-claude-wrappers.sh` (a portable helper that
  mechanically regenerates every `.claude/skills/*` wrapper from the canonical
  `.agents/skills/*`; the skill-sync skill drives the rest and is cross-platform).
- Keep `templates/onesource/WRAPPER-TEMPLATE.md` +
  `templates/onesource/openai.yaml.template` as the shapes to reuse when adding
  new project skills.

**Expo also**: copy `templates/expo/cursor-rules/*` into
`.cursor/rules/<name>/RULE.md` (i.e. `language-standards/RULE.md` and
`component-patterns/RULE.md`), preserving their YAML frontmatter.

> After this, whenever the user adds/edits/removes a project skill under
> `.agents/skills/`, they run **`skill-sync`** (or `bash
> .agents/skills/skill-sync/gen-claude-wrappers.sh`) to regenerate the Claude
> wrappers + Codex `openai.yaml`. Every new project skill's logic and
> self-improving `references/memory.md` live once, and both tools share them.

---

## Step 6 — Styling: Tailwind tokens + cn()

- **web (Tailwind v4, CSS-first — no tailwind.config.js)**: merge the token
  scaffold from `templates/web/globals.theme.css` into `src/app/globals.css`.
  Keep the token NAMES, change hex values to the project's brand. Copy
  `templates/web/postcss.config.mjs` and `templates/web/components.json` (shadcn
  on base-ui, `rsc: true`, lucide icons). Install: `tailwindcss @tailwindcss/postcss
  tw-animate-css clsx tailwind-merge class-variance-authority lucide-react shadcn`.
- **expo (NativeWind + Tailwind v3)**: copy `templates/expo/tailwind.config.ts`
  (semantic tokens + `21`/`21/2` spacing + fonts), `babel.config.js`,
  `metro.config.js`, `.npmrc`, `components.json`. Install the NativeWind stack.
- **Always**: create `src/lib/utils.ts` from `templates/common/lib-utils.ts`
  (the `cn()` = `twMerge(clsx(...))` helper). Every reusable component takes
  `className?: string` and merges it with `cn()`.

My signature theme tokens (rename values, keep names): `background primary
dark-primary secondary light dark light-gray dark-gray`; fonts **Montserrat**
(display/sans) + **Source Sans Pro** (body); spacing `21px` / `10.5px`; the
`.trans-200/300/500` transition utilities.

---

## Step 7 — Testing scaffold (web)

Copy `templates/web/vitest.config.mts` + `templates/web/test-setup.ts` (to
`src/test/setup.ts`) and `templates/web/playwright.config.ts`. Unit tests are
co-located as `*.test.ts(x)`; e2e as `*.e2e.ts`. Bias toward testing pure
decision/validation functions extracted out of route handlers. Install:
`vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom
@testing-library/jest-dom vite-tsconfig-paths playwright`.

---

## Step 8 — .gitignore hygiene

Append anything missing from `templates/common/gitignore-additions.txt`
(notably `.env*` + `!.env.example`, `*.tsbuildinfo`, `next-env.d.ts`, and the
agent working dirs `.prompts` / `.gstack/`). Keep a committed `.env.example`
with KEY NAMES only.

---

## Step 9 — Verify

Run the checks (never `clean`):

```bash
bun install
bun run format        # or format:check
bun run lint
bun run build         # when practical
```

Fix formatting/lint fallout. Report a short summary of what was applied and any
follow-ups (e.g. "pick brand colors in globals.css", "update cSpell.words").

---

## My style DNA — quick reference

Read `templates/common/rules/*.md` for the authoritative detail. The essentials:

**Formatting**: no semicolons · single quotes · `arrowParens: avoid` · LF ·
printWidth 80 · 2-space · `trailingComma: es5` · one JSX prop per line ·
Tailwind classes sorted.

**TypeScript**: `strict` · **no `any`** (it's a lint error — use `unknown`,
generics, narrow at boundaries; isolate + comment any forced `any`) · prefix
unused with `_` · `interface Props` for components, named `type` unions for
domain states · `@/*` alias only.

**Naming**: components & their files `PascalCase` · hooks `useX` · request
helpers end with `Api` (`getUserApi`) · Mongoose models `XModel.ts` exporting the
model + `IX` interface (+ `IFullX` populated) · constants as `SCREAMING_SNAKE`
maps (`ENV`, `COLORS`, `API_URL`, `STORAGE_KEYS`) · route segments lowercase +
route groups `(home)/(auth)/(admin)`.

**Components**: declaration function (not arrow) · `export default memo(Component)`
· accept `className` and merge with `cn()` · in-file order: Hooks → States → Refs
→ Values → Callbacks → Effects → render · always type `useState<T>()` /
`useRef<T>()` · handlers `handleX`, `useCallback` when passed as props.

**Control flow / comments**: brace-less single statements (`if (x) doThing()`;
enforced by `curly: multi`) · English-only identifiers & comments · comments
start with a capital · `// MARK: Section` to divide large files, not to restate
code.

**Architecture**: everything under `src/` · web = Next App Router (server
components by default, `'use client'` only when needed; `src/{app,components/
{ui,common,<domain>},lib,constants,requests,models,hooks,store}`) · thin
route/page files (UI → components, logic → lib, data calls → requests, values →
constants) · client fetch wrappers in `src/requests` (`{ cache: 'no-store' }`,
`throw new Error((await res.json()).message)`) · `connectDatabase()` cached on
globalThis · `.lean()` reads · server-derived identity, never trust client
`userId`/role/price · JSON errors shaped `{ message: string }` · secrets never in
`NEXT_PUBLIC_*`, funnel env through `src/constants/environments.ts`.

**State/deps**: prefer React built-ins + small stores (Zustand only when props/
server state aren't enough) · `zod` for validation when needed · don't add a new
state/form/animation/chart/date/validation lib when the existing stack covers it
· Bun always.

## Notes & customization

- The template configs are faithful copies of my real projects — safe to drop in.
- Colors in `globals.theme.css` and `cSpell.words` in the VSCode settings are the
  two things to customize per project.
- README from `create-next-app` should be replaced with a real one; don't leave
  boilerplate metadata in production pages.
- Long-form design/spec docs may be Vietnamese; all code, identifiers, and code
  comments stay English.
