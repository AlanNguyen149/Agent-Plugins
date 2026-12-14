---
id: model-per-spoke
code: C1
title: Pick the model per spoke
order: 62
targets: claude codex
detect: Pick the model per spoke
---
### Pick the model per spoke

- Judgment-heavy work runs on the strongest model at high effort: research, writing a
  script or plan, architecture, design, anything where a mistake means redoing later
  steps. Mechanical work runs on the cheaper model: running tools, measuring, applying
  a known fix, joining, packaging, format conversion. Review subagents can be cheaper
  still.
- If a cheap spoke stalls or its quality falls short, move that spoke up to the strong
  model instead of retrying the same way.
- Before the first spoke of a multi-step job, tell the owner the split (step, model,
  effort) once. A project's own model table wins over this default.
::: claude
- `start_session` can only create a session on the same model or a cheaper one. For a
  stronger spoke, switch it with `set_session_model` (applies from its next turn) and
  confirm with `get_session`.
:::
