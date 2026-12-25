// Plays a scenario of a feature tour. Behaviour only: the page draws each step in
// `show`, so any design works. Paste it into the page's script. See SKILL.md.
//
//   steps     { after?: ms, ...anything for show }
//             { ask, options: [{ label, then?: steps, end?: true }] } waits for
//             choose(i), continues with `then`, and with the rest unless `end`
//   show      (step, { instant, picked }) picked: the option chosen, when it is
//             drawn again by back()
//   clear     empties the stage
//   onChange  ({ playing, waiting, canBack, canNext, done })
//   pace      how long a step without `after` stays before the next one comes by
//             itself: ms, or (step) => ms, for example from its number of words
//
// Begin with restart(), or restart({ play: false }) to show the first step only.
function createTour({ steps, show, clear, onChange = () => {}, pace = 2500 }) {
  let track = steps
  // How many steps of the track are on the stage
  let at = 0
  // One entry per step on the stage: the track before it, and the choice after it
  let past = []
  let playing = false
  let timer = 0

  const timeOf = step =>
    step.after ?? (typeof pace === 'function' ? pace(step) : pace)
  const last = () => track[at - 1]
  const waiting = () =>
    at > 0 && Boolean(last().options) && past[at - 1].picked === undefined
  const canNext = () => at < track.length && !waiting()

  const changed = () =>
    onChange({
      playing,
      waiting: waiting(),
      canBack: at > 1,
      canNext: canNext(),
      done: at === track.length && !waiting(),
    })

  function showNext() {
    past.push({ track })
    show(track[at++], { instant: false })
  }

  // The time a step stays is the `after` of the step on the stage.
  function schedule() {
    clearTimeout(timer)
    if (playing && !canNext()) playing = false
    if (playing)
      timer = setTimeout(
        () => {
          showNext()
          schedule()
        },
        at ? timeOf(last()) : 0
      )
    changed()
  }

  function halt() {
    clearTimeout(timer)
    playing = false
  }

  return {
    play() {
      playing = true
      schedule()
    },
    pause() {
      halt()
      changed()
    },
    next() {
      halt()
      if (canNext()) showNext()
      changed()
    },
    back() {
      halt()
      if (at > 1) {
        const kept = past.slice(0, at - 1)
        // The choice of the step that is last now is open again.
        const top = kept.length - 1
        track = past[at - 1].track
        if (kept[top].picked !== undefined) track = kept[top].track
        kept[top] = { track: kept[top].track }
        past = kept
        at = kept.length
        clear()
        for (let i = 0; i < at; i++)
          show(track[i], { instant: true, picked: past[i].picked })
      }
      changed()
    },
    restart({ play = true } = {}) {
      halt()
      track = steps
      past = []
      at = 0
      clear()
      if (canNext()) showNext()
      playing = play
      schedule()
    },
    // Answers at once, then the story goes on by itself.
    choose(i) {
      const option = waiting() && last().options[i]
      if (!option) return
      past[at - 1].picked = i
      track = [
        ...track.slice(0, at),
        ...(option.then ?? []),
        ...(option.end ? [] : track.slice(at)),
      ]
      if (canNext()) showNext()
      playing = true
      schedule()
    },
    // Before another scenario takes the stage
    stop: halt,
  }
}
