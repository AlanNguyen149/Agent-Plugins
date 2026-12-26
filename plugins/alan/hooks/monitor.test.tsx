import { expect, mock, test } from 'claude-code/testing'

import { cpuBetween, labelOf, parseCpuList, parseTree } from './monitor-measure.js'

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const SCROLL = { offset: 0, bodyRows: 20 }
const BAR = {
  plugin: 'alan',
  surface: 'desktop',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: SCROLL, view: {} },
} as const
const PANE = {
  plugin: 'alan',
  component: 'Pane',
  requestId: 'alan-monitor',
  props: { title: 'Tài nguyên', isFocused: false, bodyColumns: 44, placement: 'dock', scroll: SCROLL, view: {} },
} as const

type Process = { name: string; ramMiB: number; ticks: number; cmdline?: string }

// A made-up machine beneath the plugin: 16 GiB, 16 threads, this session's `claude` as 100.
const machine = (on: any, hasProc = true) => {
  const world = {
    processes: { 100: { name: 'claude', ramMiB: 300, ticks: 1000 } } as Record<number, Process>,
    measured: 0,
    gpuAsks: 0,
    commands: [] as string[],
    toasts: [] as string[],
    panes: [] as { id: string }[],
  }
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on, {})
  on('command.register', (_: unknown, e: any) => ({ value: { command: e.name } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('theme.set', () => ({ value: { isDrawn: true } }))
  on('turn.start', (_: unknown, e: any) => e)
  on('turn.complete', () => ({ text: '' }))
  on('fs.read', (_: unknown, { path }: any) => {
    if (!hasProc) throw new Error('ENOENT')
    if (path === '/sys/devices/system/cpu/online') return { value: '0-15\n' }
    if (path === '/proc/meminfo') return { value: `MemTotal: ${16 * 1024 ** 2} kB\nMemAvailable: ${8 * 1024 ** 2} kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n` }
    throw new Error('UNHELD')
  })
  on('process.run', (_: unknown, { argv }: any) => {
    const isApps = argv[1].includes('apps')
    const answers: Record<string, () => string> = {
      sh: () => {
        world.measured += 1
        return Object.entries(world.processes).map(([pid, one]) => `${one.ramMiB * 256} ${pid} (${one.name}) S 1 1 1 0 -1 0 0 0 0 0 ${one.ticks} 0 0 0 20 0\n`).join('')
      },
      head: () => argv.slice(4).map((path: string) => `==> ${path} <==\n${world.processes[Number(path.split('/')[2])]?.cmdline ?? ''}\n`).join(''),
      'nvidia-smi': () => {
        world.gpuAsks += 1
        return isApps ? '200, 512\n999, 100\n' : '900, 8192\n'
      },
    }
    const stdout = answers[argv[0]]?.() ?? ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.run', (_: unknown, e: any) => {
    world.commands.push(e.command)
    return { text: '' }
  })
  on('ui.toast', (_: unknown, e: any) => {
    world.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: world.panes }))
  on('ui.open', (_: unknown, e: any) => {
    world.panes = [{ id: e.id }]
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    world.panes = []
    return { value: undefined }
  })

  return { world, clock }
}
const turnStart = ($: any) => $.turn.start({ turnId: 't', prompt: 'x' })
const turnComplete = ($: any) => $.turn.complete({ turnId: 't', reason: 'completed', answer: '' })

test('the row shows what the session and its commands use', async ($, on) => {
  const { world, clock } = machine(on)
  world.processes[200] = { name: 'node', ramMiB: 700, ticks: 0 }
  await $.session.start(START)
  await clock.settle()

  const ui = await $.ui.mount(BAR)
  expect((await ui.find({ type: 'Text', text: /RAM/ }))?.text).toBe('RAM 1.0 GB · CPU 0%')
  await ui.unmount()
})

test('an idle session with no command running sets no timer', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  world.measured = 0

  await clock.advance(3_600_000)

  expect(world.measured).toBe(0)
})

test('it measures during a turn and stops after it', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  await clock.advance(5_000)
  await turnStart($)
  await clock.settle()
  world.measured = 0

  await clock.advance(60_000)
  expect(world.measured).toBe(6)

  await turnComplete($)
  await clock.settle()
  world.measured = 0
  await clock.advance(600_000)
  expect(world.measured).toBe(0)
  expect(world.gpuAsks).toBe(0)
})

test('a press opens the pane, a second one closes it and stops the timer', async ($, on) => {
  const { world, clock } = machine(on)
  world.processes[200] = { name: 'python3', ramMiB: 700, ticks: 0, cmdline: 'python3\0/x/train.py\0--token=abc' }
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await clock.settle()
  expect(world.panes.length).toBe(1)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect((await pane.find({ type: 'Text', text: /train/ }))?.text).toBe('python3 train.py')
    expect(await pane.find({ type: 'Text', text: /abc/ })).toBeUndefined()
    await pane.unmount()
  }

  await bar.press({ key: 'monitor' })
  delete world.processes[200]
  await clock.advance(60_000)
  world.measured = 0
  await clock.advance(600_000)
  expect(world.panes.length).toBe(0)
  expect(world.measured).toBe(0)
  await bar.unmount()
})

test('the GPU is asked on a press alone, and only this session is counted', async ($, on) => {
  const { world, clock } = machine(on)
  world.processes[200] = { name: 'python3', ramMiB: 700, ticks: 0 }
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await clock.settle()
  expect(world.gpuAsks).toBe(0)

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'gpu' })
  await clock.settle()
  expect((await pane.find({ type: 'Text', text: /cả máy/ }))?.text).toBe('Session 512 MB · cả máy 900 MB / 8.0 GB')
  await pane.unmount()
  await bar.unmount()
})

test('restore runs at once, clean only after a second press', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)

  await bar.press({ key: 'restore' })
  await clock.settle()
  expect(world.commands.join()).toBe('alan:restore-sessions')

  await bar.press({ key: 'clean' })
  await clock.settle()
  expect(world.commands.length).toBe(1)
  await bar.press({ key: 'clean-no' })
  expect(await bar.find({ key: 'clean-yes' })).toBeUndefined()

  await bar.press({ key: 'clean' })
  await bar.press({ key: 'clean-yes' })
  await clock.settle()
  expect(world.commands.join()).toBe('alan:restore-sessions,alan:clean-sessions')
  await bar.unmount()
})

test('the question goes away by itself', async ($, on) => {
  const { clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'clean' })
  expect(await bar.find({ key: 'clean-yes' })).toBeDefined()

  await clock.advance(9_000)

  expect(await bar.find({ key: 'clean-yes' })).toBeUndefined()
  await bar.unmount()
})

test('the row draws on every surface, and without /proc it keeps its buttons', async ($, on) => {
  const { world, clock } = machine(on, false)
  await $.session.start(START)
  await clock.settle()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const bar = await $.ui.mount({ ...BAR, surface })
    expect(await bar.find({ key: 'restore' })).toBeDefined()
    expect(await bar.find({ key: 'clean' })).toBeDefined()
    await bar.unmount()
  }
  expect(world.gpuAsks).toBe(0)
})

test('/proc is read right', async () => {
  expect(parseTree('10 7 (a) b) S 1 7 7 0 -1 4 1 2 0 0 11 12 13 14 20 0 1 0 99\n\n')).toEqual([{ pid: 7, name: 'a) b', ramKiB: 40, ownTicks: 23, endedTicks: 27 }])
  expect(parseCpuList('0-3,8-11\n')).toBe(8)
  expect(labelOf('zsh', '/usr/bin/zsh\0-c\0source /home/x/.claude/shell-snapshots/s.sh && secret')).toBe('zsh (lệnh của Claude)')
  expect(labelOf('node', 'node\0-e\0secret()')).toBe('node')
  expect(labelOf('curl', 'curl\0-H\0token')).toBe('curl')
})

test('a command that ended between two samples still counts as CPU', async () => {
  const one = { name: 'claude', ramKiB: 0 }
  const before = { at: 0, processes: [{ ...one, pid: 1, ownTicks: 0, endedTicks: 0 }, { ...one, pid: 2, ownTicks: 100, endedTicks: 0 }] }
  const after = { at: 10_000, processes: [{ ...one, pid: 1, ownTicks: 0, endedTicks: 900 }] }

  // 8 more seconds of CPU in 10 seconds on 4 threads.
  expect(cpuBetween(before, after, 4).total).toBe(20)
  expect(cpuBetween(undefined, after, 4).total).toBe(0)
})
