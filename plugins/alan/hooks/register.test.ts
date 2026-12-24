import { expect, test } from 'claude-code/testing'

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
  on('theme.set', () => {
    calls.push('set')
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
