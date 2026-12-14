---
id: no-text-arrows
code: C18
title: No arrow characters as UI text
order: 200
targets: claude codex
detect: arrow characters as
---
### No arrow characters as UI text

- Never render arrow glyphs (left, right, up, down arrows and similar) as visible
  interface text. Use the project's icon library instead (for example `lucide-react`
  `ArrowLeft`, `ArrowRight`, `ChevronLeft`, `ChevronRight`, `ArrowUpRight`).
- Arrows inside ASCII diagrams in code comments are not UI text and are out of scope.
