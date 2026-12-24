import { expect, test } from 'claude-code/testing'

import { WALLPAPER } from './wallpaper.js'

test('every logo is there, nothing moves, and the drawing stays small', async () => {
  for (let m = 0; m < 29; m++) {
    expect(WALLPAPER.includes(`href="#m${m}"`)).toBe(true)
  }
  expect(WALLPAPER.includes('animation')).toBe(false)
  expect(WALLPAPER.length < 45000).toBe(true)
})

test('every session draws the same backdrop, on desktop and mobile', async $ => {
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'alan', component: 'Backdrop', requestId: 'backdrop', surface,
      props: { scene: 'logos', plugin: 'alan', glass: false },
    } as any)
    const svg = (await ui.find({ type: 'Svg' })) as any

    expect(svg?.props.source).toBe(WALLPAPER)
    await ui.unmount()
  }
})
