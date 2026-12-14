---
id: title-max-30
code: A4
title: Session titles at most 30 characters
order: 40
targets: claude codex
detect: never longer than 30
---
### Session titles: at most 30 characters

- **ABSOLUTE RULE, never break it: a session title is never longer than 30
  characters.** This covers every title you set:
::: claude
  `start_session`, `hand_off_to_session`, `set_session_title`, renames, in every project.
:::
::: codex
  sub-agents, threads or tasks, briefs you write for the owner to start, renames, in
  every project.
:::
  Count the characters before sending and shorten if over (step id plus a few words, no
  project-name prefix). No project rule, brief or user-supplied template overrides this.
