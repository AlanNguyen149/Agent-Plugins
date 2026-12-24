import { expect, test } from 'claude-code/testing'

import { drawWallpaper, seedOf } from './wallpaper.js'

const BACKDROP = {
  plugin: 'alan',
  component: 'Backdrop',
  requestId: 'backdrop',
} as const
const props = (scene: string) => ({ scene, plugin: 'alan', glass: false as const })

test('each session has a wallpaper of its own, and keeps it', async () => {
  const one = drawWallpaper(seedOf('session-one'))

  expect(drawWallpaper(seedOf('session-one'))).toBe(one)
  expect(drawWallpaper(seedOf('session-two')) === one).toBe(false)
})

test('every logo is there, and the drawing stays small', async () => {
  for (const id of ['a', 'b', 'c', '3980607b-b271-42cb-988c-a738232025bf']) {
    const source = drawWallpaper(seedOf(id))

    for (let m = 0; m < 29; m++) {
      expect(source.includes(`href="#m${m}"`)).toBe(true)
    }
    expect(source.length < 45000).toBe(true)
    expect(source.includes('NaN') || source.includes('undefined')).toBe(false)
  }
})

test('nothing in it moves', async () => {
  const source = drawWallpaper(5)

  expect(source.includes('animation')).toBe(false)
})

test('the backdrop is drawn on desktop and mobile', async ($, on) => {
  on('session.id', () => ({ value: 'session-one' }))

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BACKDROP, surface, props: props('logos') } as any)
    const svg = (await ui.find({ type: 'Svg' })) as any

    expect(svg?.props.source).toBe(drawWallpaper(seedOf('session-one')))
    await ui.unmount()
  }
})
