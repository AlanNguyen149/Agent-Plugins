---
name: feature-tour
description: |
  Make an interactive how-to page for a software feature: one self-contained HTML
  file that a complete beginner can follow, with a simplified copy of the real
  screens to click through, step-by-step simulations, real use cases with branches,
  and motion that explains what happens. The look is designed anew for each
  subject, never from a fixed template. Use it after building or changing one or
  more features, or for any existing app, admin page, CLI, API or workflow: "make a
  guide for this feature", "feature tour", "write a how-to page", "hướng dẫn sử dụng
  tính năng này", "tạo trang hướng dẫn", "làm file hướng dẫn html", "cho người không
  biết gì cũng hiểu", "show users how this works". Also use it to update a guide made
  this way after the feature changed. Not for course material (lessonify) and not
  for developer docs in Markdown.
---

# Feature tour: a guide people learn from by doing

The result is **one `.html` file** that opens with a double click and works offline.
The reader does not read about the feature, they use a small safe copy of it: press
the real buttons, see what the product answers, take a wrong turn and get out again.

Three things decide whether it is good:

1. **True.** Every label, limit, message and rule comes from the source code.
2. **Doable.** The reader practises the real task, on screens they will recognise.
3. **Its own.** The design fits this subject. Two tours of different products should
   not look like the same page with other words.

Files in this skill's folder:

- `player.js`: runs a scenario (play, pause, next, back, choices). Behaviour only, it
  draws nothing. Paste it into the page.
- `check_tour.py`: finds what a browser look misses. Run it before every handover.

## 1. Collect the facts

Read the feature before writing a word: the diff or commits that made it, its pages
and components, validation, messages, permissions, defaults, and the tests, which
often name the edge cases. Write a fact sheet in the scratchpad:

- **Who** may use it, what they need first, and where it is in the app
- **Screens**: each control in order, with its exact label, default and options
- **Rules**: limits, formulas, what is asked, what is refused, with the exact texts
- **States**: empty, loading, disabled, error, success, and what a user sees then
- **Consequences**: what changes elsewhere, who is told, what can be undone and how
- **Source** (`file:line`) for each fact

A fact about the product without a source does not go into the guide. If something is
unclear, look again or run it; if it stays unclear, leave it out and say so at handover.
Things outside the product that the task needs (a bank app, a mail program) may be
drawn in general form, marked as an example.

Does the product behave differently by setting, plan or environment? Guide the version
these readers get. If you cannot tell which one that is, take the default in the code,
tell the reader how to recognise the other one where it matters, and name it at handover.

If the app can run locally without touching live data, open the screens and take
screenshots to draw from. Otherwise the components and the theme file are enough.

Never copy real customers, orders, tokens, keys or internal addresses into the page,
not even from a screenshot. Invent data that is obviously invented
(`an.nguyen@example.com`), and believable for this product.

## 2. Decide who reads it and what they do

Default reader: someone who has never seen the feature and does not know its words.
Write in the language the user works in. Default place: the project's `docs/` folder,
named like its neighbours (`docs/huong-dan-<feature>.html`). Do not commit or publish
it unless asked.

Name the 3 to 7 **jobs** people come to do ("give a refund", "invite a colleague").
They are the spine of the page. The guided run teaches the main one from start to end;
the use cases are the other jobs and what can go wrong, not the same path again. Then
take only the parts this feature needs:

| Part | Take it when |
|---|---|
| The idea in one animated picture | Always: what happens between whom, in 5 seconds |
| The words, each with an everyday comparison | There are terms the reader does not know |
| Guided first run on the mini screen | Always, unless there is nothing to set up or press |
| Use cases to play, with branches | Always: the other jobs, plus at least one that goes wrong |
| Playground: change inputs, watch the result | There are rules, prices, limits or permissions |
| Before and after, or two sides at once | It changes something another person sees |
| What is new since last time | It is an update to something they already use |
| Troubles: what you see, why, what to do | Always: with the exact messages of the product |
| Lookup table with search | More than about 12 commands, options or fields |
| Safety: what cannot be undone | Money, deletion, sending, access |

Size it to the feature. One button deserves one screen with a mini UI, two use cases
and three troubles, not eleven sections. Several features released together: a short
map first, then each one, the most used first.

## 3. Design it for this subject

There is no template on purpose. Before any code, write down in a few lines:

- **Subject and mood**: what the thing is and how its users feel when they need it. A
  payment guide is calm and exact, a game tool may play, a terminal tool is terse.
- **Shape of the page**, from what the reader does with it:

  | The feature is | A shape that fits |
  |---|---|
  | One flow, in order | A step rail next to a screen that stays in view |
  | A dashboard or editor | The mini app itself is the page, with hotspots and a task list |
  | A phone feature | A device in the middle, the story beside it |
  | A chat, CLI or agent | A transcript that plays, with what happened beside it |
  | Rules, prices, permissions | A lab: inputs on one side, result on the other |
  | Things passing between people | A route or timeline the item travels along |
  | Many small features | A map or board that opens into short tours |

- **Colour, type, one memorable element**, taken from the subject's own world: its
  brand, objects, papers, instruments. Use the product's colours in the mini screens;
  the page around them may be quieter or bolder, but should look related.

Then ask: would this design fit any other guide equally well? If yes, it is a default.
Change it. Look at guides already in the project: for the same readers and the same
part of the product, keep the family look; otherwise make sure that shape, colours and
hero are different.

Avoid what every generated page has: a purple gradient, a grid of equal icon cards, a
centred hero with two buttons, emoji as icons, tiny uppercase labels over each heading.

## 4. Mini screens: the real interface, simplified

This is the heart of the page. Redraw the screens where the user acts, so that the
real app feels familiar the first time they open it.

**Keep exact:** the labels of what they touch, the order and place of controls, the
colour of the main button, the icon that identifies something, the texts the product
shows, and what is disabled when.

**Reduce:** everything else. Menus become grey bars, long lists become three rows,
unrelated columns disappear. When unsure, keep what helps to find the button.

How to build one:

- Read the component and the theme tokens. Do not draw from memory of similar apps.
- Give each mini screen its own scope (`.mini`, own CSS variables), so that the page's
  style does not leak in. It keeps the product's own light or dark look.
- Put it in the frame it lives in: browser with address, phone, terminal, email, chat.
- One state object, one `render(state)`. A click changes the state and draws again. No
  screenshots with clickable areas on top.
- What the reader needs really works: fields take input, switches switch, wrong input
  gets the product's own message. Copy the rule from the source, so that the result is
  the one the product would give. If you simplify a rule, say so on the page.
- What does not work must not look as if it did: `inert`, muted, no pointer.
- Lead with one highlight at a time: the next control pulses or gets a pointer, with
  one sentence of what to do and why. Pressing something else explains gently.
- The instruction, the highlighted control and the buttons of the tour fit in one view
  together, at 1440 x 800 and at 375 x 700. Give a tall mini screen a fixed height and
  scroll it, not the page, to the highlight.
- On a phone it reflows the way the product does. Do not shrink a desktop screen until
  nobody can read it: show the part that matters. Two screens side by side become two
  tabs, and the tour switches to the one where something happens.
- Drawing again with `innerHTML` throws away the focus, the caret and the scroll
  position. Give controls a `data-k` name, remember the focused one with its selection
  before drawing, and focus it again after; if it is gone or disabled, focus the next
  control to use. For fields, draw only what is around them while somebody types.
- Say once, visibly, that it is a simulation and changes nothing.

When an action has an effect elsewhere, show both sides: the admin changes the price
on the left, the customer's page changes on the right. Seeing that link is often the
whole lesson.

## 5. Use cases to play

Each one is a small story with a real reason: "A customer paid twice". Give it a title
in the user's words, what is needed first, the steps, the outcome, and the way back.

- Mix them: the daily task, the clever use, the mistake, the refusal, the emergency.
- Where the user decides something, stop and let the reader decide. Both answers
  continue properly, and the "wrong" one is safe and teaches something.
- Show what the product really says, then what it means in plain words.
- A story may play by itself but never outruns the reader. `after` is reading time: about
  a second plus 300 ms a word. Pause, next, back and restart are always there, and
  choices wait.
- End with the state after it: what changed, what did not.

`player.js` does the sequence, timers and going back:

```js
const tour = createTour({
  steps: [
    { say: 'Open the order' },
    { set: { status: 'refunding' }, after: 1200 },   // stays 1.2 s, then the next
    { ask: 'Refund 120,000?', options: [
      { label: 'Yes', then: [{ set: { status: 'refunded' } }] },
      { label: 'No', then: [{ say: 'Nothing changed.' }], end: true },
    ] },
    { say: 'Done.' },            // after Yes only: No has end: true
  ],
  clear() { /* empty the stage, state back to the start */ },
  show(step, { instant }) { /* draw one step; instant: no animation */ },
  onChange({ playing, waiting, canBack, canNext, done }) { /* buttons */ },
})
tour.restart({ play: false })   // shows the first step; restart() also plays
// play() pause() next() back() choose(0) stop()
```

A step is any object: the fields other than `ask`, `options` and `after` are yours.
`back()` clears and shows everything again up to that step, so `show` must depend on
nothing but the steps so far. A choice answers at
once; mark the chosen button yourself, and in a redraw `show` gets it as `picked`. Call
`stop()` before you load another scenario.

## 6. Motion

Motion shows cause and effect: the request travels, the counter falls, the row lands
in the other list. If a movement explains nothing, take it out.

- One rich animated scene at the top, small transitions elsewhere.
- 150 to 300 ms for answers to a click, 500 to 900 ms for something travelling.
- Animate `transform` and `opacity`. No layout jumps: reserve the space beforehand.
- Loops are slow, small, and stop when off screen or paused.
- `prefers-reduced-motion`: everything is still there and in order, without movement.
  Never leave content at `opacity: 0` that only an animation would show.

## 7. Words

- Short sentences, everyday words, "you". A term is explained where it first appears.
- Buttons and messages exactly as the product writes them, with a translation beside
  them when the product speaks another language than the guide.
- Say where things are: "**Edit**, at the right end of the row".
- Say what it costs to be wrong: money, a mail to a customer, nothing at all.
- Buttons in the guide say what they do. No text about the guide itself.
- Never the em dash character, use a plain hyphen.

## 8. Technical rules

- One file, everything inline. No CDN, fonts, images or requests from outside.
- Works from `file://`: no modules to load, nothing depends on storage.
- Real `button`, `label`, `input`, headings in order, visible focus, `aria-live` where
  a story plays. Touch targets of 44 px, inputs of 16 px or more on a phone.
- Text a reader types goes in with `textContent`, never with `innerHTML`.
- Good in light and dark if the page follows the system, at 375 px and at 1440 px.

## 9. Check, then look

```bash
python3 <this skill's folder>/check_tour.py path/to/guide.html
```

Fix every error, and read the warnings. It reads the source and does not run it, so a
clean result is only the start. Then open the page in a browser and use it. If the
browser refuses the file, serve its folder with `python3 -m http.server <port> --bind
127.0.0.1` and stop that at the end; add `?v=2` to the address when you see an old copy.

1. Play **every** use case to its end, through **every** branch, with back and restart.
2. Do the guided run as a beginner would: type nothing, type nonsense, press ahead.
3. Screenshot each part at desktop and at 375 px. Nothing is cut, overlaps or scrolls
   sideways. Check the other colour scheme and reduced motion (without emulation: make
   `matchMedia` report it and drop the condition around those CSS rules for one look).
4. No console errors.
5. **Fact pass**: take the finished page and compare every label, number and message
   with the source again; list the quoted labels and `grep` the source for each. Mistakes slip in while writing, not while reading.
6. Compare each mini screen with the real one: would a user find the button?

If no browser is available, say that nobody has looked at it yet.

## 10. Hand over

Tell the user the path, what the guide covers, what you left out or could not confirm,
and what was checked. If you found a bug or a confusing label in the product while
writing, report it separately: do not hide it in the guide.

**Updating a guide:** read what changed in the feature, search the page for every label
and number it touches, change text, mini screens and use cases together, and check
again. Keep its design. A guide that is wrong in one place is not trusted anywhere.
