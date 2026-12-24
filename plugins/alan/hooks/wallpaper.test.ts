import { expect, test } from 'claude-code/testing'

import { drawWallpaper, seedOf } from './wallpaper.js'

const backdrop = async ($: any, on: any, listed: string, surface = 'desktop') => {
  on('process.run', () => ({ value: { exitCode: listed === '' ? 1 : 0, stdout: listed, stderr: '' } }))
  const ui = await $.ui.mount({
    plugin: 'alan', component: 'Backdrop', requestId: 'backdrop', surface,
    props: { scene: 'logos', plugin: 'alan', glass: false },
  })
  const svg = await ui.find({ type: 'Svg' })

  await ui.unmount()

  return svg?.props.source
}

test('every logo is there, nothing moves, and the drawing stays small', async () => {
  for (const launch of ['alan-theme', '46373', '7210', '991']) {
    const drawn = drawWallpaper(seedOf(launch))

    for (let m = 0; m < 29; m++) {
      expect(drawn.includes(`href="#m${m}"`)).toBe(true)
    }
    expect(drawn.includes('animation')).toBe(false)
    expect(drawn.length < 45000).toBe(true)
  }
})

test('a session draws the wallpaper of the app launch it runs under', async ($, on) => {
  expect(await backdrop($, on, '  46373\n  46380\n  47128\n')).toBe(drawWallpaper(seedOf('46373')))
})

test('another session of that launch draws the same one', async ($, on) => {
  expect(await backdrop($, on, '  46373\n  46380\n  51099\n', 'mobile')).toBe(drawWallpaper(seedOf('46373')))
})

test('the next launch draws another one', async ($, on) => {
  const drawn = await backdrop($, on, '  60001\n  60009\n')

  expect(drawn).toBe(drawWallpaper(seedOf('60001')))
  expect(drawn === drawWallpaper(seedOf('46373'))).toBe(false)
})

test('where the app is not found, the wallpaper is always the same', async ($, on) => {
  expect(await backdrop($, on, '')).toBe(drawWallpaper(seedOf('alan-theme')))
})

test('the wallpaper turns light with the app', async () => {
  const drawn = drawWallpaper(1)

  expect(drawn.includes('@media (prefers-color-scheme:light){.base{fill:#f8f8f2}')).toBe(true)
  expect(drawn.includes('fill="#2b2c26"')).toBe(true)
})
