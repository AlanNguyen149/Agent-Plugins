import { FILLERS, MARKS } from './marks.js'

// Each mode's ground is the app's own header color there, so the chat and the bars
// around it read as one.
const DARK = { base: '#2b2c26', ink: '#f8f8f2', opacity: 0.23 }
const LIGHT = { base: '#f8f8f2', ink: '#272822', opacity: 0.17 }

// A full HD window draws one unit to a pixel, so logos keep the size of the mock-up.
const VIEW_WIDTH = 1920
const VIEW_HEIGHT = 1080
const ZOOM = 0.95
const WIDTH = VIEW_WIDTH / ZOOM
const HEIGHT = VIEW_HEIGHT / ZOOM

// Count, smallest and largest scale, and line weight. The
// largest logo is about twice the smallest, so sizes differ but none stands out.
const TIERS = [
  [28, 1.05, 1.25, 1.8],
  [56, 0.8, 1, 1.7],
  [120, 0.55, 0.75, 1.5],
] as const
const FILLER_COUNT = 150
const TRIES = 300

/** A number from any words: the same words always give the same one. */
export const seedOf = (words: string) => {
  let seed = 7

  for (let i = 0; i < words.length; i++) {
    seed = (seed * 31 + words.charCodeAt(i)) % 2147483646
  }

  return seed + 1
}

/**
 * The owner's project logos strewn over one solid Monokai color, as one SVG that turns
 * light or dark with the app. A seed fixes the places, sizes and tilts.
 */
export const drawWallpaper = (seed: number) => {
  let state = seed
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647
  // Every placed shape as a circle, in flat lists to keep the search quick.
  const xs: number[] = []
  const ys: number[] = []
  const radii: number[] = []
  const placed = MARKS.map((): number[] => [])
  let x = 0
  let y = 0

  // Tries random spots until a circle fits between the others.
  const drop = (radius: number) => {
    for (let t = 0; t < TRIES; t++) {
      x = random() * WIDTH
      y = random() * HEIGHT
      let isFree = true

      for (let i = 0; i < xs.length && isFree; i++) {
        const dx = xs[i]! - x
        const dy = ys[i]! - y
        const gap = radii[i]! + radius

        isFree = dx * dx + dy * dy > gap * gap
      }

      if (isFree) {
        xs.push(x)
        ys.push(y)
        radii.push(radius)

        return true
      }
    }

    return false
  }

  // Of all logos, the one whose nearest twin is farthest away.
  const pick = () => {
    let best = 0
    let bestRoom = -1

    for (let m = 0; m < MARKS.length; m++) {
      let room = 9000

      for (const i of placed[m]!) {
        room = Math.min(room, Math.hypot(xs[i]! - x, ys[i]! - y) - radii[i]!)
      }
      room += random() * 40

      if (room > bestRoom) {
        best = m
        bestRoom = room
      }
    }

    return best
  }

  const shapes: string[] = []

  for (const [count, low, high, weight] of TIERS) {
    // One line weight for a whole size group keeps the markup short.
    shapes.push(`<g stroke-width="${((2 * weight) / (low + high)).toFixed(1)}">`)
    for (let i = 0; i < count; i++) {
      const scale = low + random() * (high - low)

      if (!drop(37 * scale + 4)) {
        continue
      }
      const mark = pick()

      placed[mark]!.push(xs.length - 1)
      const turn = Math.round((random() - 0.5) * 80)

      shapes.push(
        `<use href="#m${mark}" transform="translate(${Math.round(x)} ${Math.round(y)})rotate(${turn}) scale(${scale.toFixed(2)}) translate(-32 -32)"/>`,
      )
    }
    shapes.push('</g>')
  }

  shapes.push('<g stroke-width="1.3">')

  for (let i = 0; i < FILLER_COUNT; i++) {
    if (drop(7)) {
      const scale = 0.6 + random() * 0.6

      shapes.push(
        `<use href="#f${Math.floor(random() * FILLERS.length)}" transform="translate(${Math.round(x)} ${Math.round(y)})rotate(${Math.round(random() * 90)}) scale(${scale.toFixed(1)})"/>`,
      )
    }
  }
  shapes.push('</g>')

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" preserveAspectRatio="xMidYMid slice">`,
    `<style>@media (prefers-color-scheme:light){.base{fill:${LIGHT.base}}.ink{stroke:${LIGHT.ink};stroke-opacity:${LIGHT.opacity}}}</style>`,
    '<defs>',
    ...MARKS.map((d, i) => `<path id="m${i}" d="${d}"/>`),
    ...FILLERS.map((d, i) => `<path id="f${i}" d="${d}"/>`),
    `</defs><rect class="base" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="${DARK.base}"/>`,
    `<g class="ink" transform="scale(${ZOOM})" fill="none" stroke="${DARK.ink}" stroke-opacity="${DARK.opacity}" stroke-linecap="round" stroke-linejoin="round">`,
    ...shapes,
    '</g></svg>',
  ].join('')
}
