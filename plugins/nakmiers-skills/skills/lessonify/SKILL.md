---
name: lessonify
description: |
  Turn course material - a downloaded lesson .html, a transcript, a PDF, a Jupyter
  notebook, or just a topic - into a self-contained interactive single-file HTML
  study page: a tabbed single-screen app (no endless scrolling), animated visuals,
  clickable "Example Simulation" demos that show the mechanism step by step,
  extended/updated context beyond the original material, a scored quiz with
  explanations at the end, and - as a standard closing tab, not an extra - a
  copy-ready "Note" summary the user can paste into their own notebook. The file
  is written into the current folder and opened locally from file:// - never
  published as a hosted Artifact.
  Use this whenever the user wants learning material made interesting, visual,
  interactive, or "cool": "lessonify this", "make a lesson from this", "turn this
  into an interactive lesson", "make this lesson fun / visual / easier to
  understand", "create study material from this HTML", "build me a page to learn
  X", "make a quiz for this course material", or when they attach a downloaded
  course lesson and ask for something they can actually study from. Also use it
  when editing a lesson page that was built this way (adding panels, adding
  quizzes, fixing layout), so the same design and verification rules keep
  applying.
---

# Lessonify - course material into an interactive lesson page

Produces **one self-contained `.html` file** in the current folder. Everything inline:
no CDN, no build step, no network. The user double-clicks it (or opens `file:///...`)
and it works offline, forever.

Do **not** publish it as a hosted Artifact. These are personal study files; the user
keeps them local. Just write the file and tell them the path.

## Workflow

1. **Extract the source material** (`extract_lesson.py`, below).
2. **Plan the panels** - one concept per tab, 5-8 content tabs plus Quiz and Note.
3. **Build from `templates/lesson-template.html`** - copy it, then fill in panels,
   simulations, quiz data, and the Note tab (see [section 5](#5-the-note-tab) - it's
   already scaffolded in the template, don't delete it).
4. **Verify in a browser** - screenshot every panel at desktop *and* mobile before
   you say it's done. This is not optional; see [Verify before you finish](#verify-before-you-finish).

## 1. Extract the source material

```bash
python3 ~/.codex/skills/lessonify/extract_lesson.py "path/to/Lesson.html"
```

It strips scripts/styles, pulls the readable text blocks, and - if that comes back
suspiciously thin - falls back to hunting for lesson text embedded in inline JSON
blobs (course players often stash the real transcript in a `window.__something`
variable while the DOM only holds player chrome). If both come back empty, say so
rather than inventing content.

For notebooks, read the `.ipynb` directly: markdown cells are the narrative, code
cells are the worked examples.

## 2. Plan the panels

Map the lesson onto **5-8 content tabs**, each one screen tall, then always close
with Quiz and Note. A reliable shape:

| Tab | Purpose |
|---|---|
| Intro | Hook, title, one-paragraph framing, "what's inside" cards |
| Core concept | The central distinction/definition, ideally as a comparison |
| Mechanism | How it actually works, with the interactive simulation |
| Principle(s) | The design rules or techniques, with concrete cases |
| Applied | A worked end-to-end example, ideally branching |
| Beyond the lesson | Current/extended context, clearly marked as added |
| Quiz | 5-8 scored questions |
| Note | Copy-ready reference for the user's own notebook - see [section 5](#5-the-note-tab) |

One idea per tab. If a tab needs two screens of scrolling, it's two tabs.

**Note is a standard tab, not an extra.** It got left off a lesson once because an
earlier version of this skill gated it behind "did the user ask for this," and the
user had to come back and point out it was missing. Build it every time, right
alongside Quiz, without waiting to be asked - the template already scaffolds it, so
there's no extra decision to make. The only reason to leave it out is the user
saying up front they don't want one for this lesson.

## 3. Content that's actually worth studying

**Be faithful first, interesting second.** Summarize what the lesson really says,
then make it vivid. Accuracy is the product; the animation is the wrapper.

**Mark what you added.** Anything beyond the source - updated facts, extra patterns,
your own examples - goes in a clearly labeled section ("not in the original lesson",
"current context as of <date>"). The user studies from these files, sometimes for an
exam, and needs to know which claims carry the source's authority and which carry
yours. Never silently blend them.

**Metaphors carry concepts.** A one-line concrete analogy beats a paragraph of
abstraction: a workflow is a recipe (fixed steps, same dish every time), an agent is
a GPS (you give the destination, it reroutes around traffic). Put one in each
concept card.

**Example Simulation is the centerpiece.** Every lesson has a mechanism; make it
clickable rather than described. Build a scripted, client-side, step-by-step demo -
no real API calls, and label it as a simulation so nobody mistakes it for live
output. What makes it land:

- Reveal steps on a timer (~500-900ms apart) so the sequence *feels* sequential.
- Use distinct visual roles: user input, "thinking", the call, the result, the
  final answer. Seeing the shape of the loop is the lesson.
- Compute real values where you can (real timestamps, real date math). Fake-looking
  numbers undercut the illusion that this is how it works.
- Where the mechanism branches, make it an actual branch with buttons - approve /
  regenerate, enough info / ask a clarifying question. Choosing the path teaches
  more than reading about it.
- Offer 3-5 preset scenarios as buttons, plus a free-text input with simple keyword
  matching and a friendly fallback when nothing matches.

**Quiz at the end.** 5-8 multiple-choice questions, one per key idea. Show the right
answer *and a one-line explanation of why* immediately on click - the explanation is
where the learning happens, not the score. Running score, tiered closing message,
confetti on a perfect run, and a retry button.

**Be funny.** Playful copy, emoji, a clickable easter egg, a loading joke. Learning
material that makes someone smile gets revisited. Just never let a joke distort a
fact.

**Language.** Write in whatever language the user is working in - for nakmiers that's
Vietnamese prose. Keep technical terms, tool names, API parameters, and code in
English; translating `tool_use` or `cache_control` makes the material harder to map
onto real docs, not easier.

## 4. Layout rules

These came from real review rounds. Each one fixed something that looked wrong on
screen, so they're worth following even when the mistake seems unlikely.

**Single viewport, tabbed - never a long scrolling page.** A 6000px page means
scrolling a long way to find anything and losing your place constantly. The app shell
is: fixed topbar (brand, progress bar, centered tabs), then a scrollable panel area,
then a fixed bottombar (prev / "3 / 7 - Tab name" / next). Only the active panel renders.
Arrow keys navigate too.

**Center the tab row, and give it room above.** Tabs wrap onto multiple lines on
narrow screens and stay centered. Cramming them against the header reads as broken.

**Balance content vertically:** `justify-content: safe center` on the scroll
container. Short panels then sit centered instead of clinging to the top with a dead
empty bottom half - and the `safe` keyword is what keeps tall panels from being
clipped at the top with no way to scroll back up. Plain `center` will eat your
content.

**Use the width and size the type for reading.** ~960px max-width, body text at
1rem+, lead paragraphs ~1.15rem, quiz options ~15px. This is study material, not a
dense dashboard - someone is reading it for twenty minutes.

**No `→`, `←`, or `—` as characters.** Use the bundled inline SVG arrow sprite
(`<svg class="icon-inline"><use href="#i-arrow-right"></use></svg>`) - it scales with
`font-size`, inherits `currentColor`, and renders identically everywhere. For dashes,
plain `-`. This applies inside JS strings too; the template defines `ICON_RIGHT` /
`ICON_LEFT` constants for interpolating into `innerHTML`.

**Hide hidden things properly.** `transform: translateY(120%)` alone does *not*
reliably move an empty box off screen - an element with padding and a border is tiny
when empty, so 120% of nothing is nothing, and a mystery pill floats in the middle of
your UI. Always pair it with `opacity: 0; visibility: hidden`.

**Scroll containers need `scrollbar-gutter: stable`** plus inner right/bottom padding
(cancel it with a matching negative margin so the box doesn't visibly grow). Without
it the scrollbar sits on top of the last item and clips its edge.

**A scroll trap can come from content, not just layout.** A simulation log bubble
that quotes a file snippet or a long id in mono font has no natural wrap point -
without `word-break: break-word` on `.log-bubble` it forces the whole `#sim-log` box
into horizontal scrolling, the exact class of bug the rest of this section is about.
Keep result text short and prose-like ("12 dòng, đã có route X và Y") rather than
faking a multi-line file preview inside one bubble.

**Segmented/toggle controls must show the inactive option.** Put the active label
*inside* the moving knob and leave the other option's label plain on the track. If
you stack a knob over a static centered label, the two collide into unreadable mush -
and a toggle showing only one option doesn't look switchable at all.

**Responsive, all the way down.** Breakpoints at 768 / 640 / 420 plus a
`max-height: 640px` tweak for short windows; `height: 100dvh` so mobile browser
chrome doesn't cut off the bottom bar. At 640 the two-column grids collapse and the
toggle shrinks; at 420 the header badge hides and nav buttons tighten.

## 5. The Note tab

Every lesson closes with a copy-ready summary the user can paste into their own
notebook (Notion, Obsidian, plain markdown) - see the reasoning in section 2 for why
this is no longer optional. The tempting shortcut is a single `<pre>` dumping the
whole thing as monospace markdown text. Don't - a wall of `#`/`**`/`` ``` `` in one
scrolling gray box reads as a leftover debug view, not part of the lesson, and it
throws away every layout rule the rest of the page follows.

**Render it in the same visual language as everything else**, and keep the markdown
around only as the copy source:

- A hidden `<script type="text/plain" id="raw-notes-src">` holds the clean Markdown.
  `type="text/plain"` means the browser never parses it, so backticks, angle
  brackets, and code fences need no escaping - paste the source lesson's structure
  in directly.
- The **visible** panel renders that same content as small colored cards (reuse
  `.card` with a `border-left` accent color per concept, one idea per card - never
  one card holding every idea), plus `.info-box`/`.exam-box` for callouts, exactly
  like the rest of the lesson. Multiple colors reused consistently (cyan for one
  concept, purple for the next, pink, amber, ...) is what makes it read as
  structured rather than dumped.
- Code goes in an editor-styled `.code-panel` (colored traffic-light dots + a
  filename in the header) with real syntax coloring, not a plain gray block. A tiny
  hand-rolled tokenizer is enough - no CDN needed:
  match comments and strings first with one combined regex (so keywords accidentally
  inside a string never get colored), then keywords, then capitalized identifiers as
  "types". See `highlightTS()` in the template for the exact pattern.
- **Never duplicate the code.** Extract the snippet the panel highlights *from* the
  hidden markdown source with a regex (` ```typescript\n([\s\S]*?)``` `) instead of
  retyping it. Two copies of the same code drift the moment either one gets edited.
- **Reach for the SDK's own helpers before hand-writing a loop.** If the snippet's
  point involves an agent calling tools, that's `betaTool()` (raw JSON Schema,
  `@anthropic-ai/sdk/helpers/beta/json-schema`) or `betaZodTool()` (Zod schemas,
  `@anthropic-ai/sdk/helpers/beta/zod`) to define each tool with its `run` handler
  attached, passed straight to `client.beta.messages.toolRunner({ model, max_tokens,
  tools, messages })` - the SDK drives the whole request/execute/loop cycle. This
  beats a hand-rolled `while (stop_reason === "tool_use")` loop with a manual
  `Record`/`Map` dispatch table on both counts at once: it's the idiomatic surface
  *and* it's shorter, since there's no message-array bookkeeping or `tool_result`
  mapping left to write by hand. Save the manual loop for the rare snippet whose
  actual point is the loop mechanics themselves - that's what the Example Simulation
  panel is for, not the Note tab's reference card. **Verify the exact import path and
  function shape with the `claude-api` skill before writing** - beta SDK helpers are
  exactly the surface that drifts between versions, and a snippet the user copies
  into their own project needs to actually compile, not just look plausible.
- **Keep the snippet short and idiomatic, not exhaustive** beyond that. This is a
  reference card, not a tutorial - it only needs to carry the one contrast or
  mechanism the lesson is about. Arrow functions over `function` declarations for
  short helpers, `satisfies` over an explicit type annotation where it fits (add
  `satisfies` to `highlightTS()`'s keyword list if you use it, or it won't get
  colored). If a reader would highlight it to paste into their own project, it
  should already look like something they'd want to keep.
- Two copy buttons, not one text selection: a primary "Copy toàn bộ" for the whole
  note, and a small "Copy code" inside the code panel's own header for just the
  snippet. Both call the same clipboard helper (`navigator.clipboard.writeText`,
  falling back to a hidden-textarea + `execCommand('copy')` since Clipboard-API
  permissions are inconsistent from `file://`) so success/failure feedback stays
  identical everywhere.
- **This tab gets no exception to the no-scroll-traps rule.** The old draft gave the
  markdown box its own `max-height` + internal scrollbar; that's exactly the kind of
  nested scrollable block the rest of this document tells you not to build. Structured
  cards and a wrapping (`white-space: pre-wrap`) code block are long, and that's fine -
  they flow in the panel's normal scroll along with everything else, the same as any
  other tab.
- Keep the tab label to one word - "Note" - not "Raw Notes" or "Summary & Notes".
  With Quiz and Note both standard, the tab bar usually holds 8-9 labels; a long one
  stands out for the wrong reason.
- **The extended/"beyond the lesson" content earns its own card too, not a
  trailing one-liner.** It's easy to write four solid concept cards and then
  compress the "beyond the lesson" material - which usually has the most
  distinct sub-points (extra tools, extra patterns, whatever else you added) -
  into a single dense sentence at the bottom because it feels like an appendix.
  It isn't: it's still core content per the "mark what you added" rule in
  section 3, and it needs the same bulleted, one-idea-per-line treatment as
  everything else in the Note tab - just visually distinct (a plain `.card`
  rather than a colored `.note-card`) so it still reads as separate from the
  source material.

## 6. Verify before you finish

Build it, then **look at it**. Screenshots catch what reading the source cannot:
overlapping text, a stray element, a clipped last row, a panel that's 90% empty.

Using the Browser tools (or `gstack-browse`):

1. `navigate` to `file:///absolute/path/to/lesson.html`
2. Screenshot **every panel** - drive with `javascript_exec: goTo(n)` rather than
   clicking around.
3. Exercise the interactive parts: run each simulation preset, take the branch,
   answer a quiz question, toggle the toggle. Check the log/DOM text to confirm the
   values are right (a date-math simulation that computes the wrong date is worse
   than no simulation).
4. `read_console_messages` with `onlyErrors` - a syntax error in one inline script
   silently kills every interaction.
5. `resize_window` to mobile (375) and tablet (768), re-screenshot a couple of panels.
6. Reset with `resize_window` preset `desktop` when done.

Look specifically for: text colliding with an icon or knob, content hidden behind a
scrollbar, dead vertical space, tabs overflowing, anything unexplained on screen.

Report honestly. If a simulation's math is off or a panel overflows on mobile, say so
rather than declaring success.

## Checklist

- [ ] Content extracted from the real source, not invented
- [ ] Added/updated material clearly marked as beyond the original
- [ ] 5-8 content panels, one idea each, no panel needing two screens
- [ ] At least one step-by-step Example Simulation, with a real branch
- [ ] Quiz with per-question explanations, score, and confetti
- [ ] Note tab present (unless the user said not to) - structured colored cards +
      a highlighted code panel, not a plain `<pre>` markdown dump, no
      `max-height`/`overflow-y:auto` box anywhere in it, and its "beyond the
      lesson" content gets its own card, not a trailing one-liner
- [ ] No `→` `←` `—` characters anywhere (`grep` for them)
- [ ] Single file, no external requests, opens offline from `file://`
- [ ] Every panel screenshotted at desktop + mobile, console clean
- [ ] Saved into the current folder; not published as an Artifact
