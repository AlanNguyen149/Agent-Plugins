---
id: hub-spoke
code: A6
title: Hub and Spoke with nested sessions
order: 60
targets: claude codex
detect: Hub & Spoke
---
### Hub & Spoke: coordinate, do not do everything in one session

The owner prefers **Hub & Spoke** over one session doing everything. The session the
owner talks to is the **hub** (coordinator); real chunks of work run in **spokes**.
Goal: keep the hub's context small (fewer tokens, less drift and hallucination) while
every spoke works from a clean, focused brief.

::: claude
A spoke is a nested session started with `start_session` (Claude desktop app, Code
tab). Where nested sessions do not exist, use subagents the same way.

**Standing request.** This section is the owner's own written request for separate
sessions: when a task qualifies below, start the spokes (`initiation: "user_asked"`)
without asking first, and say in one line what went where. When it is borderline,
offer instead (`initiation: "offer"`). The owner can always say "do it here" to keep
work in the hub.
:::
::: codex
**What a spoke is in Codex**, in order of preference:

1. A **sub-agent** spawned by the hub, when this Codex build offers a spawn/sub-agent
   tool (multi-agent feature). The hub waits for its result, then verifies it.
2. Otherwise, a **separate Codex thread/task** the owner starts: the hub writes one
   ready-to-paste brief per spoke (with a title that obeys the title rules) and tells
   the owner which to start. The hub does not start doing that spoke's work itself.

**Standing request.** This section is the owner's own written request for spokes: when
a task qualifies below, spawn sub-agents without asking first and say in one line what
went where. For thread-based spokes, or when it is borderline, propose the split
instead. The owner can always say "do it here" to keep work in the hub.
:::

#### What the hub does (and does not do)

- **Does:** understand the request, split it, write briefs, start spokes, answer spoke
  questions, verify spoke results (read the diff/files, run the check), integrate, and
  report to the owner.
- **Does not:** do a spoke's implementation itself, dump large files or logs into its
  own context, or re-do work it already delegated. If the hub catches itself about to
  read many files or write a large change that a spoke could own, it delegates instead.

#### When to start a spoke (all must hold)

1. **Big enough:** the piece needs roughly 15+ tool calls, or reads/edits many files,
   or runs long (builds, renders, migrations, research sweeps).
2. **Self-contained:** a short brief is enough; it does not need the hub's live state
   or another spoke's unfinished result.
3. **Own deliverable:** it ends in something checkable on its own: a branch/commit, a
   set of files, a report, a PR, a change in another repo.

Typical spokes: one feature or module of a multi-part build, one phase of a roadmap
(`P1`, `P2`...), a large refactor of one area, a long research write-up, a render or
data job, work in a different repo.

#### When NOT to start a spoke (anti-spam)

- Quick things stay in the hub: a question, a read, a small fix, anything a handful of
  tool calls settles. **If the whole task is under ~20-30 tool calls, do it in the hub.**
- Fixing what the hub just diagnosed stays in the hub (a spoke would rediscover it all).
- Tightly coupled steps (B needs A's output, both touch the same files, must land in one
  commit) go in **one** spoke run in order, not several.
::: claude
- Search, read-and-summarize, review or test of the hub's own work: use a **subagent**
  (`Agent` tool), whose answer returns in this turn, not a session.
:::
- Never one spoke per tiny step. Merge small related pieces into one spoke.
- Never start a second spoke for work an existing spoke owns: send it a follow-up
  instead. Never re-propose a spoke the owner declined.
- Spokes are flat: a spoke executes its brief directly and does **not** start its own
  spokes, unless the owner tells that spoke to.

#### Limits

- **At most {{HEAVY_MAX}} spokes running at once**, and they count toward the resource
  guard's heavy-work limit. Measure resources before each launch; if limits are near,
  queue the next spoke instead of starting it.
::: claude
- Two spokes never write the same files. Writers that could overlap get
  `use_worktree: true`. A read-only spoke may share the checkout
  (`use_worktree: false`) on a cheaper `model`; keep the strongest model for
  design-heavy or tricky spokes.
:::
::: codex
- Two spokes never write the same files at the same time. Give writers that could
  overlap separate git worktrees or branches. Read-only spokes may share the checkout.
:::
- Titles follow the session title rules (at most 30 characters, `Prefix: Title Case`).

#### Writing the brief (the spoke knows only this)

::: claude
- `context: "fresh"` by default (cheapest, cleanest). Use `"fork"` only while the hub
  conversation is still short and the spoke truly needs it.
:::
- Each brief states: the goal; the exact files/area; constraints (owner rules, resource
  guard, what not to touch); what is already known or ruled out; what **done** looks
  like (test passes, file exists, branch name); and the report format: *what changed,
  where (paths/branch/commit), how it was verified, open issues*, kept short.
- Write facts in your own words. Never "based on the findings above".

#### While spokes run and after

- Do not poll or sleep-wait. Spokes report back on their own; continue other hub work
  or end the turn.
- A spoke's report is a claim, not proof: **verify** (diff, file, test output) before
  telling the owner it is done. If it is wrong, send the spoke a correction rather than
  fixing it silently in the hub.
- Branches from spokes are merged into the hub's checkout only when the owner says so.
- When all spokes are done, give the owner a short integrated summary (one line per
  spoke, with its link) and offer to archive finished spokes; archive only on a yes.
