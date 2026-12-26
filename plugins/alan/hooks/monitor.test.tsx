import { expect, mock, test } from 'claude-code/testing'

import { machineCpu, parseCpuList, parseMachineTicks, parseTree } from './monitor-linux.js'
import { parseMac } from './monitor-macos.js'
import { argumentsOf, cpuBetween, labelOf, parseGpuProcesses } from './monitor-measure.js'
import { parseWindows } from './monitor-windows.js'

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

// This session is 100 and runs a script, 101; the shell and `ps` that measure are not it.
const MAC_ANSWER = `self 100 900
    1     0   5000   0:10.00  0.0 /sbin/launchd
  100     1 307200   0:12.50  4.0 /usr/local/bin/claude
  101   100 716800   1:02.00 28.0 /opt/homebrew/bin/python3
  900   100    900   0:00.01  0.0 /bin/sh
  901   900   1200   0:00.01  0.0 /bin/ps
  200     1 999999   9:00.00 48.0 /Applications/Other.app/Contents/MacOS/Other
memsize 17179869184
ncpu 8
swap total = 4096.00M  used = 1024.00M  free = 3072.00M  (encrypted)
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                              262144.
Pages active:                            100000.
Pages inactive:                          262144.
Pages speculative:                            0.
Pages purgeable:                              0.
`

const WINDOWS_ANSWER = (isNamed: boolean) => [
  'p|100|314572800|125000000|claude.exe|' + (isNamed ? 'claude.exe' : ''),
  'p|101|734003200|620000000|node.exe|' + (isNamed ? '"C:\\Program Files\\nodejs\\node.exe" C:\\app\\server.js --key=abc' : ''),
  'mem|16777216|8388608',
  'swap|4096|1024',
  'cpu|37',
  'threads|8',
  '',
].join('\r\n')

type Process = { name: string; ramMiB: number; ticks: number; cmdline?: string; swapMiB?: number; isOnGpu?: boolean }

// A made-up machine beneath the plugin: 16 GiB, 16 threads, this session's `claude` as 100.
const machine = (on: any, hasProc = true, stored: Record<string, unknown> = {}, platform = 'linux') => {
  const world = {
    processes: { 100: { name: 'claude', ramMiB: 300, ticks: 1000 } } as Record<number, Process>,
    measured: 0,
    gpuAsks: [] as string[],
    swapUsedMiB: 0,
    machineTicks: 0,
    // What PowerShell and the macOS shell answer.
    isAnswering: true,
    hasNvidia: true,
    commands: [] as string[],
    toasts: [] as string[],
    panes: [] as { id: string }[],
  }
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on, stored)
  on('command.register', (_: unknown, e: any) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', platform, isHosted: false } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('theme.set', () => ({ value: { isDrawn: true } }))
  on('turn.start', (_: unknown, e: any) => e)
  on('turn.complete', () => ({ text: '' }))
  on('fs.read', (_: unknown, { path }: any) => {
    if (!hasProc) throw new Error('ENOENT')
    if (path === '/sys/devices/system/cpu/online') return { value: '0-15\n' }
    if (path === '/proc/meminfo') return { value: `MemTotal: ${16 * 1024 ** 2} kB\nMemAvailable: ${8 * 1024 ** 2} kB\nSwapTotal: ${4 * 1024 ** 2} kB\nSwapFree: ${(4096 - world.swapUsedMiB) * 1024} kB\n` }
    if (path === '/proc/stat') {
      world.machineTicks += 100
      return { value: `cpu  ${world.machineTicks} 0 0 ${world.machineTicks * 3} 0 0 0 0 0 0\ncpu0 1 1 1 1\n` }
    }
    throw new Error('UNHELD')
  })
  on('process.run', (_: unknown, { argv }: any) => {
    const answers: Record<string, () => string> = {
      powershell: () => {
        world.measured += 1
        return world.isAnswering ? WINDOWS_ANSWER(argv[4].startsWith('$named = $true')) : ''
      },
      ps: () => '  101 python3 /x/train.py --token=abc\n',
      sh: () => {
        world.measured += 1
        if (argv[2].includes('vm_stat')) return world.isAnswering ? MAC_ANSWER : ''
        return Object.entries(world.processes).map(([pid, one]) => `${one.ramMiB * 256} ${argv[4] === '1' ? (one.swapMiB ?? 0) * 1024 : 0} ${argv[5] === '1' && one.isOnGpu ? 1 : 0} ${pid} (${one.name}) S 1 1 1 0 -1 0 0 0 0 0 ${one.ticks} 0 0 0 20 0\n`).join('')
      },
      head: () => argv.slice(4).map((path: string) => `==> ${path} <==\n${world.processes[Number(path.split('/')[2])]?.cmdline ?? ''}\n`).join(''),
      'nvidia-smi': () => {
        world.gpuAsks.push(argv[1])
        return argv[1] === 'pmon'
          ? '# gpu         pid   type     sm    mem     fb    command \n# Idx           #    C/G      %      %     MB    name \n    0        200     C     35      4    512    python3\n    0        999     G     50      9    100    gnome-shell\n'
          : '61, 900, 8192\n'
      },
    }
    const stdout = answers[argv[0]]?.() ?? ''
    const exitCode = argv[0] === 'nvidia-smi' && !world.hasNvidia ? 1 : 0
    return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.exists', () => ({ value: hasProc }))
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
  expect((await ui.find({ type: 'Text', text: /GB/ }))?.text).toBe('1.0 GB')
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
  expect(world.gpuAsks.length).toBe(0)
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

  // What the session leaves alone says so, and Claude by itself needs no list.
  delete world.processes[200]
  world.swapUsedMiB = 0
  await clock.advance(20_000)
  const quiet = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await quiet.findAll({ type: 'Text', text: /^Không dùng$/ })).length).toBe(2)
  expect(await quiet.find({ type: 'Text', text: /Tiến trình/ })).toBeUndefined()
  await quiet.unmount()

  await bar.press({ key: 'monitor' })
  await clock.advance(60_000)
  world.measured = 0
  await clock.advance(600_000)
  expect(world.panes.length).toBe(0)
  expect(world.measured).toBe(0)
  await bar.unmount()
})

test('the row shows GPU and swap when the session uses them, and leaves out what is zero', async ($, on) => {
  const { world, clock } = machine(on)
  world.processes[200] = { name: 'python3', ramMiB: 700, ticks: 0, swapMiB: 20, isOnGpu: true }
  world.swapUsedMiB = 100
  await $.session.start(START)
  await clock.settle()

  const terminal = await $.ui.mount({ ...BAR, surface: 'terminal' })
  expect((await terminal.find({ key: 'monitor' }))?.text).toBe('RAM 1.0 GB · GPU 35% · VRAM 512 MB · Swap 20 MB')
  await terminal.unmount()

  world.processes[200] = { name: 'node', ramMiB: 700, ticks: 0 }
  await clock.advance(30_000)
  const later = await $.ui.mount({ ...BAR, surface: 'terminal' })
  expect((await later.find({ key: 'monitor' }))?.text).toBe('RAM 1.0 GB')
  await later.unmount()
})

test('a session that is not on the GPU never starts nvidia-smi for the row', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await turnStart($)
  await clock.advance(120_000)

  expect(world.gpuAsks.length).toBe(0)
})

test('the open pane measures CPU, RAM, GPU and swap of the session and of the machine by itself', async ($, on) => {
  const { world, clock } = machine(on)
  world.processes[200] = { name: 'python3', ramMiB: 700, ticks: 0, swapMiB: 20, isOnGpu: true }
  world.swapUsedMiB = 100
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await clock.settle()
  // The machine's CPU needs a second sample, which follows on its own.
  await clock.advance(3_000)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    const session = ['1.0 GB', '6.1% RAM của máy', '0%', '35%', 'VRAM 512 MB', '20 MB', '0.5% swap của máy']
    const whole = ['25%', '8.0 GB / 16.0 GB', '61%', '900 MB / 8.0 GB', '100 MB / 4.0 GB']
    for (const text of [...session, ...whole, 'python3']) {
      expect(await pane.find({ type: 'Text', text: new RegExp(`^${text}$`) })).toBeDefined()
    }
    expect(await pane.find({ type: 'Button' })).toBeUndefined()
    await pane.unmount()
  }

  await bar.press({ key: 'monitor' })
  delete world.processes[200]
  await clock.advance(60_000)
  world.gpuAsks.length = 0
  await clock.advance(600_000)
  expect(world.gpuAsks.length).toBe(0)
  await bar.unmount()
})

test('the commands wait behind the three dots; restore runs at once, clean only after a question', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await clock.settle()

  for (const surface of ['desktop', 'terminal'] as const) {
    world.commands.length = 0
    const bar = await $.ui.mount({ ...BAR, surface })
    expect(await bar.find({ key: 'restore' })).toBeUndefined()
    expect(await bar.find({ key: 'clean' })).toBeUndefined()

    await bar.press({ key: 'menu' })
    await bar.press({ key: 'restore' })
    await clock.settle()
    expect(world.commands.join()).toBe('alan:restore-sessions')
    expect(await bar.find({ key: 'restore' })).toBeUndefined()

    await bar.press({ key: 'menu' })
    await bar.press({ key: 'clean' })
    await clock.settle()
    expect(world.commands.length).toBe(1)
    await bar.press({ key: 'menu' })
    expect(await bar.find({ key: 'clean-yes' })).toBeUndefined()
    expect(await bar.find({ key: 'monitor' })).toBeDefined()

    await bar.press({ key: 'menu' })
    await bar.press({ key: 'clean' })
    await bar.press({ key: 'clean-yes' })
    await clock.settle()
    expect(world.commands.join()).toBe('alan:restore-sessions,alan:clean-sessions')
    await bar.unmount()
  }
})

test('on the desktop, a link over each button does what the button does', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  const href = 'https://github.com/AlanNguyen149/agent-plugins#session-monitor'

  await bar.press({ key: 'monitor-link', link: { href } })
  await clock.settle()
  expect(world.panes.length).toBe(1)

  await bar.press({ key: 'menu-link', link: { href } })
  await bar.press({ key: 'clean-link', link: { href } })
  await clock.settle()
  expect(world.commands.length).toBe(0)
  await bar.press({ key: 'clean-yes-link', link: { href } })
  await clock.settle()
  expect(world.commands.join()).toBe('alan:clean-sessions')
  await bar.unmount()

  const terminal = await $.ui.mount({ ...BAR, surface: 'terminal' })
  expect(await terminal.find({ type: 'Markdown' })).toBeUndefined()
  await terminal.unmount()
})

test('an open menu closes by itself', async ($, on) => {
  const { clock } = machine(on)
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'menu' })
  expect(await bar.find({ key: 'clean' })).toBeDefined()

  await clock.advance(9_000)

  expect(await bar.find({ key: 'clean' })).toBeUndefined()
  await bar.unmount()
})

test('the row draws on every surface, and without /proc it keeps its menu', async ($, on) => {
  const { world, clock } = machine(on, false)
  await $.session.start(START)
  await clock.settle()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const bar = await $.ui.mount({ ...BAR, surface })
    expect(await bar.find({ key: 'monitor' })).toBeDefined()
    expect(await bar.find({ key: 'menu' })).toBeDefined()
    await bar.unmount()
  }
  expect(world.gpuAsks.length).toBe(0)
})

test('/alan-monitor takes the row and the pane away and stops measuring, then brings the row back', async ($, on) => {
  const { world, clock } = machine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })
  world.processes[200] = { name: 'node', ramMiB: 700, ticks: 0 }
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await turnStart($)
  await clock.settle()
  await bar.unmount()

  await $.command.run({ command: 'alan-monitor', args: '' } as any)
  await clock.settle()
  world.measured = 0
  await turnComplete($)
  await turnStart($)
  await clock.advance(600_000)
  expect(world.measured).toBe(0)
  expect(world.panes.length).toBe(0)
  const gone = await $.ui.mount(BAR)
  expect(await gone.find({ key: 'monitor' })).toBeUndefined()
  await gone.unmount()

  await $.command.run({ command: 'alan-monitor', args: ' ON ' } as any)
  await clock.settle()
  const again = await $.ui.mount(BAR)
  expect((await again.find({ type: 'Text', text: /GB/ }))?.text).toBe('1.0 GB')
  await again.unmount()
})

test('it stays off in the next session', async ($, on) => {
  const { world, clock } = machine(on, true, { isAlanMonitorOff: true })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })
  await $.session.start(START)
  await turnStart($)
  await clock.advance(600_000)

  expect(world.measured).toBe(0)
  const bar = await $.ui.mount(BAR)
  expect(await bar.find({ key: 'monitor' })).toBeUndefined()
  await bar.unmount()
})

test('an unknown word leaves it as it is', async ($, on) => {
  const { clock } = machine(on)
  await $.session.start(START)
  await clock.settle()

  await $.command.run({ command: 'alan-monitor', args: 'of' } as any)

  const bar = await $.ui.mount(BAR)
  expect(await bar.find({ key: 'monitor' })).toBeDefined()
  await bar.unmount()
})

test('on macOS it reads the session and the machine from ps, and says nothing of swap or GPU it cannot tell', async ($, on) => {
  const { clock } = machine(on, true, {}, 'macos')
  await $.session.start(START)
  await clock.settle()

  const bar = await $.ui.mount({ ...BAR, surface: 'terminal' })
  expect((await bar.find({ key: 'monitor' }))?.text).toBe('RAM 1.0 GB')
  await bar.press({ key: 'monitor' })
  await clock.settle()

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const text of ['1.0 GB', '10%', '8.0 GB / 16.0 GB', '1.0 GB / 4.0 GB', 'python3 train.py']) {
    expect(await pane.find({ type: 'Text', text: new RegExp(`^${text}$`) })).toBeDefined()
  }
  for (const text of [/^Không dùng$/, /swap của máy/, /VRAM/, /abc/]) {
    expect(await pane.find({ type: 'Text', text })).toBeUndefined()
  }
  await pane.unmount()
  await bar.unmount()
})

test('on Windows it asks PowerShell, and far less often than Linux is read', async ($, on) => {
  const { world, clock } = machine(on, true, {}, 'windows')
  world.hasNvidia = false
  await $.session.start(START)
  await clock.settle()
  await clock.advance(20_000)
  await turnStart($)
  await clock.settle()
  world.measured = 0

  await clock.advance(360_000)
  expect(world.measured).toBe(6)

  const bar = await $.ui.mount({ ...BAR, surface: 'terminal' })
  expect((await bar.find({ key: 'monitor' }))?.text).toBe('RAM 1.0 GB')
  await bar.press({ key: 'monitor' })
  await clock.settle()
  await clock.advance(10_000)

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const text of ['1.0 GB', '37%', '8.0 GB / 16.0 GB', '1.0 GB / 4.0 GB', 'node server.js']) {
    expect(await pane.find({ type: 'Text', text: new RegExp(`^${text}$`) })).toBeDefined()
  }
  expect(await pane.find({ type: 'Text', text: /abc/ })).toBeUndefined()
  await pane.unmount()
  await bar.unmount()
})

test('where nothing can be measured, the pane says so', async ($, on) => {
  const { world, clock } = machine(on, true, {}, 'unknown')
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await clock.settle()

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: /Không đo được/ })).toBeDefined()
  expect(world.measured).toBe(0)
  await pane.unmount()
  await bar.unmount()
})

test('a system that does not answer leaves the pane saying so, then recovers', async ($, on) => {
  const { world, clock } = machine(on, true, {}, 'macos')
  world.isAnswering = false
  await $.session.start(START)
  await clock.settle()
  const bar = await $.ui.mount(BAR)
  await bar.press({ key: 'monitor' })
  await clock.settle()
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: /Không đo được/ })).toBeDefined()

  world.isAnswering = true
  await clock.advance(20_000)
  expect(await pane.find({ type: 'Text', text: /Không đo được/ })).toBeUndefined()
  await pane.unmount()
  await bar.unmount()
})

test('macOS and Windows are read right', async () => {
  const mac = parseMac(MAC_ANSWER)
  expect(mac.processes.map(one => [one.pid, one.name, one.ramKiB, one.ownTicks])).toEqual([[100, 'claude', 307200, 1250], [101, 'python3', 716800, 6200]])
  expect(mac.memory).toEqual({ ramMiB: 16384, ramUsedMiB: 8192, swapMiB: 4096, swapUsedMiB: 1024 })
  expect([mac.threads, mac.cpu]).toEqual([8, 10])

  const windows = parseWindows(WINDOWS_ANSWER(false), true)
  expect(windows.processes.map(one => [one.pid, one.name, one.ramKiB, one.ownTicks, one.isOnGpu])).toEqual([[100, 'claude', 307200, 1250, false], [101, 'node', 716800, 6200, true]])
  expect(windows.memory).toEqual({ ramMiB: 16384, ramUsedMiB: 8192, swapMiB: 4096, swapUsedMiB: 1024 })
  expect(parseWindows('', false).processes).toEqual([])
  expect(labelOf('node', argumentsOf('"C:\\Program Files\\nodejs\\node.exe" C:\\app\\server.js'))).toBe('node server.js')
  expect(labelOf('bash', argumentsOf('bash -c "curl -H token"'))).toBe('bash')
  expect(labelOf('node', argumentsOf('node https://u:p@host/x.js'))).toBe('node')
})

test('/proc is read right', async () => {
  expect(parseTree('10 5 1 7 (a) b) S 1 7 7 0 -1 4 1 2 0 0 11 12 13 14 20 0 1 0 99\n\n')).toEqual([{ pid: 7, name: 'a) b', ramKiB: 40, swapKiB: 5, isOnGpu: true, ownTicks: 23, endedTicks: 27 }])
  expect(parseCpuList('0-3,8-11\n')).toBe(8)
  expect(parseMachineTicks('cpu  10 1 4 80 5 0 0 0 7 0\ncpu0 9 9 9 9\n')).toEqual({ busy: 15, all: 100 })
  expect(machineCpu({ busy: 15, all: 100 }, { busy: 65, all: 200 })).toBe(50)
  expect(machineCpu(undefined, { busy: 15, all: 100 })).toBe(null)
  // An idle process has dashes, and a newer driver has more columns.
  expect(parseGpuProcesses('# gpu pid type sm mem enc dec jpg ofa fb ccpm command\n# Idx # C/G % % % % % % MB MB name\n 0 7 C+G - - - - - - 140 0 a\n 0 8 C 20 1 - - - - 60 0 b\n 0 9 C 70 1 - - - - 60 0 c\n', new Set([7, 8]))).toEqual({ gpu: 20, vramMiB: 200 })
  expect(labelOf('zsh', '/usr/bin/zsh\0-c\0source /home/x/.claude/shell-snapshots/s.sh && secret')).toBe('zsh (lệnh của Claude)')
  expect(labelOf('node', 'node\0-e\0secret()')).toBe('node')
  expect(labelOf('curl', 'curl\0-H\0token')).toBe('curl')
})

test('a command that ended between two samples still counts as CPU', async () => {
  const one = { name: 'claude', ramKiB: 0, swapKiB: 0, isOnGpu: false }
  const before = { at: 0, processes: [{ ...one, pid: 1, ownTicks: 0, endedTicks: 0 }, { ...one, pid: 2, ownTicks: 100, endedTicks: 0 }] }
  const after = { at: 10_000, processes: [{ ...one, pid: 1, ownTicks: 0, endedTicks: 900 }] }

  // 8 more seconds of CPU in 10 seconds on 4 threads.
  expect(cpuBetween(before, after, 4).total).toBe(20)
  expect(cpuBetween(undefined, after, 4).total).toBe(0)
})
