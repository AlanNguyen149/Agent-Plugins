import { expect, test } from 'claude-code/testing'

import { COLORS } from './colors.js'

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

// Each hook here stands for the engine.
const engine = (on: any, stored: Record<string, unknown>, calls: string[]) => {
  on('command.register', () => ({ value: { command: 'alan-theme' } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('store.get', (_: unknown, e: any) => ({ value: stored[e.key] }))
  on('store.set', (_: unknown, e: any) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('theme.set', (_: unknown, e: any) => {
    calls.push(['set', !e.backdrop && 'plain', e.overrideColorScheme].filter(Boolean).join(' '))
    return { value: { isDrawn: true } }
  })
  on('theme.clear', () => {
    calls.push('clear')
    return { value: undefined }
  })
}

test('the theme is set when a session starts', async ($, on) => {
  const calls: string[] = []
  engine(on, {}, calls)

  await $.session.start(START)

  expect(calls.join()).toBe('set')
})

test('/alan-theme turns it off, then on again', async ($, on) => {
  const calls: string[] = []
  const stored: Record<string, unknown> = {}
  engine(on, stored, calls)

  await $.session.start(START)
  await $.command.run({ command: 'alan-theme', args: '' } as any)
  await $.command.run({ command: 'alan-theme', args: '' } as any)

  expect(calls.join()).toBe('set,clear,set')
  expect(stored.isAlanThemeOff).toBe(false)
})

test('a session starts without it once turned off', async ($, on) => {
  const calls: string[] = []
  engine(on, { isAlanThemeOff: true }, calls)

  await $.session.start(START)

  expect(calls.length).toBe(0)
})

test('the look is set before anything else a session starts', async ($, on) => {
  const order: string[] = []
  on('theme.set', () => {
    order.push('look')
    return { value: { isDrawn: true } } as any
  })
  on('command.register', (_: unknown, e: any) => {
    order.push(e.name)
    return { value: { command: e.name } } as any
  })
  on('store.get', () => ({ value: undefined }) as any)
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start(START)

  expect(order.slice(0, 2).join()).toBe('look,alan-theme')
})

test('/alan-theme background turns the wallpaper alone off, then on again', async ($, on) => {
  const calls: string[] = []
  const stored: Record<string, unknown> = {}
  engine(on, stored, calls)

  await $.session.start(START)
  await $.command.run({ command: 'alan-theme', args: 'background' } as any)
  await $.command.run({ command: 'alan-theme', args: ' Background ' } as any)

  expect(calls.join()).toBe('set,set plain,set')
  expect(stored.isAlanWallpaperOff).toBe(false)
  expect(stored.isAlanThemeOff).toBe(undefined)
})

test('the wallpaper stays off in the next session, and when the theme comes back', async ($, on) => {
  const calls: string[] = []
  engine(on, { isAlanWallpaperOff: true }, calls)

  await $.session.start(START)
  await $.command.run({ command: 'alan-theme', args: '' } as any)
  await $.command.run({ command: 'alan-theme', args: '' } as any)

  expect(calls.join()).toBe('set plain,clear,set plain')
})

test('the wallpaper switch does not bring back a theme that is off', async ($, on) => {
  const calls: string[] = []
  const stored: Record<string, unknown> = { isAlanThemeOff: true }
  engine(on, stored, calls)

  await $.session.start(START)
  await $.command.run({ command: 'alan-theme', args: 'background' } as any)

  expect(calls.length).toBe(0)
  expect(stored.isAlanWallpaperOff).toBe(true)
})

test('an unknown word changes nothing', async ($, on) => {
  const calls: string[] = []
  const stored: Record<string, unknown> = {}
  engine(on, stored, calls)

  await $.session.start(START)
  await $.command.run({ command: 'alan-theme', args: 'bakground' } as any)

  expect(calls.join()).toBe('set')
  expect(Object.keys(stored).length).toBe(0)
})

test('/alan-theme light, dark and auto pick the mode, and keep the wallpaper', async ($, on) => {
  const calls: string[] = []
  const stored: Record<string, unknown> = {}
  engine(on, stored, calls)

  await $.session.start(START)
  for (const args of ['light', 'dark', 'auto']) {
    await $.command.run({ command: 'alan-theme', args } as any)
  }

  expect(calls.join()).toBe('set,set light,set dark,set')
  expect(stored.alanThemeMode).toBe('auto')
})

test('a picked mode stays in the next session, beside a wallpaper that is off', async ($, on) => {
  const calls: string[] = []
  engine(on, { alanThemeMode: 'light', isAlanWallpaperOff: true }, calls)

  await $.session.start(START)

  expect(calls.join()).toBe('set plain light')
})

test('both modes have the same colors to paint', async () => {
  const { light, dark } = COLORS.inputs as Record<'light' | 'dark', Record<string, string>>

  expect(Object.keys(light).sort().join()).toBe(Object.keys(dark).sort().join())
})
