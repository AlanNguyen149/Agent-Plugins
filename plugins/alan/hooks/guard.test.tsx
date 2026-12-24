import { expect, mock, test } from 'claude-code/testing'

import { minutesOf } from './guard.js'

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const GIB_IN_KIB = 1024 ** 2
const FOLDER = '/user.slice/user-1000.slice/user@1000.service'

type World = {
  freeGiB: number
  load: number
  psi: number
  gpuUsedMiB: number
  platform: string
  canCap: boolean
  isBroken: boolean
  isHanging: boolean
  decide: (command: string) => string
  answer: (command: string) => any
  ran: string[]
  ids: string[]
  toasts: string[]
  prompts: any[]
  argvs: string[][]
  panes: { id: string }[]
  reads: string[]
  slice: { isPopulated: boolean } | undefined
}

// A made-up machine beneath the plugin: 14.4 GiB, 16 threads, an 8 GiB GPU.
const machine = (on: any, change: Partial<World> = {}, stored: Record<string, unknown> = {}) => {
  const world: World = {
    freeGiB: 8, load: 3, psi: 0, gpuUsedMiB: 500, platform: 'linux', canCap: true, isBroken: false, isHanging: false,
    decide: () => 'allow', answer: () => ({ result: { stdout: '', stderr: '', interrupted: false }, text: '' }),
    ran: [], ids: [], toasts: [], prompts: [], argvs: [], panes: [], reads: [], slice: undefined, ...change,
  }
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on, stored)
  on('command.register', (_: unknown, e: any) => ({ value: { command: e.name } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('theme.set', () => ({ value: { isDrawn: true } }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: world.platform, isHosted: false } }))
  on('session.id', () => ({ value: 'me' }))
  on('session.cwd', () => ({ value: '/home/x/my-app' }))
  on('settings.read', async () => {
    if (world.isHanging) await clock.sleep(600_000)
    return { value: {} }
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({ value: [] }))
  on('fs.read', (_: unknown, e: any) => {
    world.reads.push(e.path)
    if (world.isBroken) throw new Error('no such file')
    if (e.path === '/proc/meminfo') return { value: `MemTotal: ${14.4 * GIB_IN_KIB} kB\nMemAvailable: ${Math.round(world.freeGiB * GIB_IN_KIB)} kB\n` }
    if (e.path === '/proc/loadavg') return { value: `${world.load} 1 1 1/1 1\n` }
    if (e.path === '/proc/pressure/memory') return { value: `some avg10=${world.psi} avg60=0 avg300=0 total=1\n` }
    if (e.path.endsWith('/online')) return { value: '0-15\n' }
    if (world.slice === undefined) throw new Error('no such file')
    if (e.path.endsWith('cgroup.events')) return { value: `populated ${world.slice.isPopulated ? 1 : 0}\nfrozen 0\n` }
    return { value: String(2.1 * 1024 ** 3) }
  })
  on('process.run', (_: unknown, e: any) => {
    world.argvs.push([...e.argv])
    const stdout = e.argv[0] === 'nvidia-smi' ? `${world.gpuUsedMiB}, 8192\n` : e.argv[0] === 'systemd-run' ? `0::${FOLDER}/app.slice/run-1.scope\n` : e.argv[0] === 'journalctl' ? 'Killed /a due to memory pressure\nother\n' : ''
    return { value: { exitCode: e.argv[0] === 'systemd-run' && !world.canCap ? 1 : 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.check', (_: unknown, e: any) => ({ decision: world.decide(e.input.command) }))
  on('tool.call', (_: unknown, e: any) => {
    world.ran.push(e.command)
    return world.answer(e.command)
  })
  on('state.set', { plugin: 'alan', key: 'guardCards' }, (_: unknown, e: any, next: any) => {
    world.ids.push(e.id)
    return next(e)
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
  on('prompt.submit', (_: unknown, e: any) => {
    world.prompts.push(e)
    return { text: e.text }
  })

  return { world, clock }
}
const PREFIX = /^systemd-run --user --scope -q --slice=alanguard-\w+\.slice -p MemoryMax=9G -p CPUQuota=1100% nice -n 5 /
const bash = ($: any, command: string, more: object = {}) => $.tool.call({ tool: 'Bash', command, ...more })
const guard = ($: any, args: string, kind = 'composer') => $.command.run({ command: 'guard', args, origin: { kind } })

test('a light command goes straight through: nothing is read or started', async ($, on) => {
  const { world } = machine(on)
  await $.session.start(START)
  world.reads.length = 0

  await bash($, 'git status')
  await bash($, 'grep ffmpeg README.md')

  expect(world.ran).toEqual(['git status', 'grep ffmpeg README.md'])
  expect(world.reads).toEqual([])
  expect(world.argvs).toEqual([])
})

test('a heavy command runs capped, and gives its slot back', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  world.answer = () => ({ result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' })

  for (let turn = 0; turn < 5; turn += 1) {
    const ran = await bash($, 'cd web && make all')
    expect((ran as any).text).toBe('ok')
    await clock.settle()
  }

  expect(world.ran.length).toBe(5)
  expect(world.ran[0]).toMatch(/^cd web && systemd-run /)
  expect(world.ran[0]?.replace('cd web && ', '')).toMatch(PREFIX)
  expect(world.argvs.some(argv => argv[0] === 'nvidia-smi')).toBe(false)
})

test('over a limit the command is refused with its numbers, and never runs', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 2.3 })
  await $.session.start(START)

  const ran = await bash($, 'make all')

  expect(world.ran).toEqual([])
  expect(ran.deny ?? (ran as any).text).toContain('RAM trống 2.3 GiB, cần 2.9 GiB')
  await clock.settle()
})

test('close to a limit it runs with a toast', async ($, on) => {
  const { world } = machine(on, { freeGiB: 3.3 })
  await $.session.start(START)

  await bash($, 'make all')

  expect(world.ran.length).toBe(1)
  expect(world.toasts).toEqual(['RAM trống còn 3.3 GiB, chỉ hơn ngưỡng 0.4 GiB'])
})

test('if measuring fails or hangs, the command runs as it was written', async ($, on) => {
  const { world } = machine(on, { isBroken: true })
  await $.session.start(START)

  await bash($, 'make all')

  expect(world.ran).toEqual(['make all'])
})

test('a guard that hangs is given up after six seconds', async ($, on) => {
  const { world, clock } = machine(on, { isHanging: true })
  await $.session.start(START)

  const call = bash($, 'make all')
  await clock.advance(5900)
  expect(world.ran).toEqual([])
  await clock.advance(200)
  await call

  expect(world.ran).toEqual(['make all'])
})

test('a cap never changes what the permission rules say', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)

  // The capped line would slip past a rule that denies the plain one.
  world.decide = command => (command.startsWith('make') ? 'deny' : 'allow')
  const refused = await bash($, 'make all')
  expect((refused as any).text).toContain('denied')
  expect(world.ran).toEqual([])
  await clock.settle()
  // The capped line would bring up a question the plain one does not.
  world.decide = command => (command.startsWith('make') ? 'allow' : 'ask')
  await bash($, 'make all')

  expect(world.ran).toEqual(['make all'])
})

test('without systemd the command runs uncapped', async ($, on) => {
  const { world } = machine(on, { canCap: false })
  await $.session.start(START)

  await bash($, 'make all')

  expect(world.ran).toEqual(['make all'])
})

test('if systemd-run cannot start the program, the line runs as written', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)
  world.answer = command => command.startsWith('systemd-run')
    ? { isError: true, result: 'x', text: 'Exit code 1\nFailed to find executable make: No such file or directory' }
    : { result: { stdout: '', stderr: '', interrupted: false }, text: 'made' }

  const ran = await bash($, 'make all')
  await clock.settle()
  await bash($, 'make all')

  expect((ran as any).text).toBe('made')
  expect(world.ran.map(command => command.slice(0, 7))).toEqual(['systemd', 'make al', 'make al'])
})

test('jobs of other sessions fill the slots, a stale lease does not', async ($, on) => {
  const other = (id: string, expiresAt: number) => ({ id, sessionId: 'other', who: 'x', command: 'make', startedAt: 0, expiresAt, ramGiB: null })
  const { world, clock } = machine(on, {}, { guardLeases: [other('a', 1_050_000), other('b', 1_050_000), other('c', 1_050_000)] })
  await $.session.start(START)

  await bash($, 'make all')
  expect(world.ran.length).toBe(0)

  await clock.set(1_051_000)
  await bash($, 'make all')
  expect(world.ran.length).toBe(1)
})

test('two commands at once want the last slot: one runs', async ($, on) => {
  const other = (id: string) => ({ id, sessionId: 'other', who: 'x', command: 'make', startedAt: 0, expiresAt: 9_000_000, ramGiB: null })
  const { world } = machine(on, {}, { guardLeases: [other('a'), other('b')] })
  await $.session.start(START)
  world.answer = () => new Promise(resolve => setTimeoutLike(() => resolve({ result: { stdout: '', stderr: '', interrupted: false }, text: '' })))

  await Promise.all([bash($, 'make one'), bash($, 'make two')])

  expect(world.ran.length).toBe(1)
})
// Lets both calls get as far as they can before the first one ends.
const setTimeoutLike = async (done: () => void) => {
  for (let step = 0; step < 200; step += 1) await Promise.resolve()
  done()
}

test('a background command keeps its slot until its notice', async ($, on) => {
  const { world, clock } = machine(on, { slice: { isPopulated: true } })
  await $.session.start(START)
  world.answer = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: 'started' })
  await bash($, 'make one', { run_in_background: true })
  await bash($, 'make two', { run_in_background: true })
  world.answer = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b2' }, text: 'started' })
  await bash($, 'make three', { run_in_background: true })

  // Long past the lease: the heartbeat keeps all three.
  await clock.advance(200_000)
  await bash($, 'make four')
  expect(world.ran.length).toBe(3)

  await $.prompt.submit({ text: '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>', origin: { kind: 'task-notification' }, wait: false } as any)
  await clock.settle()
  await bash($, 'make four')
  expect(world.ran.length).toBe(4)
})

test('a background command missing at the end of a turn is over', async ($, on) => {
  const { world, clock } = machine(on, { slice: { isPopulated: true } })
  on('classic.Stop', () => ({}))
  await $.session.start(START)
  world.answer = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: '' })
  for (const name of ['a', 'b', 'c']) await bash($, `make ${name}`)

  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await clock.settle()
  await bash($, 'make d')

  expect(world.ran.length).toBe(4)
})

test('/guard allow lets one heavy command through, once', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 })
  await $.session.start(START)

  await guard($, 'allow')
  await bash($, 'make all')
  await clock.settle()
  await bash($, 'make all')

  expect(world.ran.length).toBe(1)
})

test('only the person may let a command through or turn the guard off', async ($, on) => {
  const { world } = machine(on, { freeGiB: 1 })
  await $.session.start(START)

  for (const kind of ['plugin', 'peer', 'peer-send-message', 'scheduled-trigger', 'task-notification', 'unclassified']) {
    expect((await guard($, 'allow', kind) as any).text).toContain('Chỉ người dùng')
    expect((await guard($, 'off', kind) as any).text).toContain('Chỉ người dùng')
  }
  await bash($, 'make all')

  expect(world.ran).toEqual([])
})

test('/guard off rests for a while, /guard on ends it', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 })
  await $.session.start(START)

  await guard($, 'off 10m')
  await bash($, 'make all')
  expect(world.ran).toEqual(['make all'])

  await clock.advance(10 * 60_000 + 1)
  await bash($, 'make all')
  expect(world.ran.length).toBe(1)

  await guard($, 'off')
  await guard($, 'on')
  await bash($, 'make all')
  expect(world.ran.length).toBe(1)

  expect(minutesOf('2h')).toBe(120)
  expect(minutesOf('90')).toBe(90)
  expect(minutesOf('99999h')).toBe(undefined)
  expect(minutesOf('9999h')).toBe(1440)
  expect(minutesOf('x')).toBe(undefined)
  expect((await guard($, 'off soon') as any).text).toContain('Cách dùng')
})

test('a refused command waits, and Claude is told once there is room', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 })
  await $.session.start(START)
  await bash($, 'make all')

  await clock.advance(60_000)
  expect(world.prompts).toEqual([])

  world.freeGiB = 8
  await clock.advance(15_000)
  expect(world.prompts.length).toBe(1)
  expect(world.prompts[0].text).toContain('make all')

  // The queue is empty and nothing runs: the timer is gone.
  world.reads.length = 0
  await clock.advance(120_000)
  expect(world.reads).toEqual([])
  expect(world.prompts.length).toBe(1)
})

test('one command is called back three times at most', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)

  for (let turn = 0; turn < 5; turn += 1) {
    world.freeGiB = 1
    await bash($, 'make all')
    await clock.settle()
    world.freeGiB = 8
    await clock.advance(30_000)
  }

  expect(world.prompts.length).toBe(3)
})

test('nvidia-smi runs only for a command that uses the GPU', async ($, on) => {
  const { world, clock } = machine(on, { gpuUsedMiB: 7500 })
  await $.session.start(START)

  await bash($, 'ffmpeg -i a.mov b.mp4')
  await clock.settle()
  expect(world.argvs.some(argv => argv[0] === 'nvidia-smi')).toBe(false)

  const ran = await bash($, 'ffmpeg -i a.mov -c:v h264_nvenc b.mp4')
  expect(ran.deny ?? (ran as any).text).toContain('VRAM 7.3 GiB, tối đa 6.8 GiB')
})

test('a Terminal line is measured, never rewritten', async ($, on) => {
  const { world, clock } = machine(on)
  await $.session.start(START)

  await $.tool.call({ tool: 'mcp__terminal__run_in_terminal', command: 'make all' } as any)
  expect(world.ran).toEqual(['make all'])
  await clock.settle()

  world.freeGiB = 1
  await $.tool.call({ tool: 'mcp__terminal__run_in_terminal', command: 'make all' } as any)
  expect(world.ran.length).toBe(1)
})

test('on Windows it turns itself off and says so once', async ($, on) => {
  const { world, clock } = machine(on, { platform: 'windows', freeGiB: 1 })
  await $.session.start(START)
  await clock.settle()

  await bash($, 'make all')
  await bash($, 'make all')

  expect(world.ran).toEqual(['make all', 'make all'])
  expect(world.toasts.length).toBe(1)
})

const rowOf = (command: string, id = 'call-1', tool = 'Bash') => ({
  plugin: 'alan', component: 'ToolUse', requestId: id,
  props: { tool_use_id: id, tool, input: { command }, isRunning: true, isErrored: false, isInterrupted: false },
}) as const
const BAND = {
  plugin: 'alan', component: 'AbovePrompt', requestId: 'above-prompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
const SURFACES = ['desktop', 'terminal'] as const
const engineRows = (on: any) =>
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
// The id the engine gave the last call, as the card's own state is kept under it.
const idOfLast = (world: World) => world.ids.at(-1) ?? ''

test('the card says why a command was refused, with its three answers', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 2.3 }, { guardSettings: { queue: false } })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make all')
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...rowOf('make all', idOfLast(world)), surface } as any)

    expect(await ui.find({ type: 'Text', text: 'engine row' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Guard đã chặn: không đủ RAM' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'RAM trống 2.3 / 2.9 GiB' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Thiếu 0.6 GiB' })).toBeDefined()
    expect((await ui.findAll({ type: 'Button' })).map((button: any) => button.text)).toEqual(['Chạy khi đủ', 'Chạy bản nhẹ hơn', 'Cho chạy một lần'])
    await ui.unmount()
  }
})

test('"Chạy khi đủ" queues the command, "Bỏ chờ" takes it out', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 2.3 }, { guardSettings: { queue: false } })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make all')
  await clock.settle()
  const ui = await $.ui.mount({ ...rowOf('make all', idOfLast(world)), surface: 'desktop' } as any)

  await ui.press({ key: `guard-queue-${idOfLast(world)}` })
  expect(await ui.find({ type: 'Text', text: 'Đang chờ' })).toBeDefined()
  await ui.press({ key: `guard-unqueue-${idOfLast(world)}` })
  world.freeGiB = 8
  await clock.advance(60_000)
  expect(world.prompts).toEqual([])

  await ui.press({ key: `guard-queue-${idOfLast(world)}` })
  await clock.advance(60_000)
  expect(world.prompts.length).toBe(1)
  expect(await ui.find({ type: 'Text', text: 'đã nhắc Claude' })).toBeDefined()
  await ui.unmount()
})

test('"Cho chạy một lần" lets it through once, in the person\'s name', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make all')
  await clock.settle()
  const ui = await $.ui.mount({ ...rowOf('make all', idOfLast(world)), surface: 'desktop' } as any)

  await ui.press({ key: `guard-allow-${idOfLast(world)}` })
  expect(world.prompts[0].text).toContain('make all')
  await bash($, 'make all')
  await clock.settle()
  await bash($, 'make all')

  expect(world.ran.length).toBe(1)
  await ui.unmount()
})

test('"Chạy bản nhẹ hơn" gives a smaller cap and needs less free RAM', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 2.6 })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make -j16')
  await clock.settle()
  const ui = await $.ui.mount({ ...rowOf('make -j16', idOfLast(world)), surface: 'desktop' } as any)

  await ui.press({ key: `guard-lighter-${idOfLast(world)}` })
  expect(world.prompts[0].text).toContain('tối đa 5 luồng')
  await bash($, 'make -j4')

  expect(world.ran[0]).toContain('-p MemoryMax=1G -p CPUQuota=500% nice -n 5 make -j4')
  await ui.unmount()
})

test('the card follows a command from its start to its end', async ($, on) => {
  const { world, clock } = machine(on, { slice: { isPopulated: true } })
  engineRows(on)
  await $.session.start(START)
  world.answer = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: '' })
  await bash($, 'make all', { run_in_background: true })
  await clock.advance(102_000)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...rowOf('make all', idOfLast(world)), surface } as any)
    expect(await ui.find({ type: 'Text', text: 'Đủ tài nguyên, đang chạy' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '01:40' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'MemoryMax=9G · CPUQuota=1100% · nice -n 5' })).toBeDefined()
    await ui.unmount()
  }
  await $.prompt.submit({ text: '<task-id>b1</task-id><status>completed</status>', origin: { kind: 'task-notification' }, wait: false } as any)
  await clock.settle()
  const ui = await $.ui.mount({ ...rowOf('make all', idOfLast(world)), surface: 'desktop' } as any)
  expect(await ui.find({ type: 'Text', text: 'Chạy xong' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Đỉnh RAM 2.1 GiB' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '1 phút 42 giây' })).toBeDefined()
  await ui.unmount()
})

test('a light row is the engine\'s own', async ($, on) => {
  machine(on)
  engineRows(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...rowOf('git status'), surface: 'desktop' } as any)

  expect((await ui.drawn() as any).type).toBe('Text')
  await ui.unmount()
})

test('the band rests with no numbers, then shows the machine', async ($, on) => {
  const { world, clock } = machine(on, { slice: { isPopulated: true } })
  engineRows(on)
  await $.session.start(START)
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface } as any)
    expect(await ui.find({ type: 'Text', text: 'đang nghỉ' })).toBeDefined()
    await ui.unmount()
  }
  world.answer = () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: '' })
  await bash($, 'make all', { run_in_background: true })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface } as any)
    expect(await ui.find({ type: 'Text', text: 'RAM 8 GiB trống' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '■□□' })).toBeDefined()
    await ui.unmount()
  }
  await guard($, 'off 10m')
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as any)
  expect(await ui.find({ type: 'Text', text: 'tạm tắt đến' })).toBeDefined()
  await ui.unmount()
})

const PANE = {
  plugin: 'alan', component: 'Pane', requestId: 'guard',
  props: { title: 'Resource Guard', isFocused: false, bodyColumns: 44, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const textsOf = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text).join('\n')

test('/guard opens the pane, which measures only while it is open', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 7.5 })
  engineRows(on)
  await $.session.start(START)
  await clock.settle()

  expect((await guard($, '') as any).text).toContain('Đã mở')
  await clock.advance(60_000)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface } as any)
    const texts = await textsOf(ui)
    expect(texts).toContain('Máy đang rảnh')
    expect(texts).toContain('7.5 GiB')
    expect(texts).toContain('Khoảng cách tới oomd')
    // The desktop draws rings and curves; the terminal says the same in text.
    expect((await ui.findAll({ type: 'Svg' })).length).toBe(surface === 'desktop' ? 6 : 0)
    await ui.unmount()
  }
  expect(world.argvs.some(argv => argv[0] === 'nvidia-smi')).toBe(false)

  world.panes = []
  await clock.advance(10_000)
  world.reads.length = 0
  await clock.advance(300_000)
  expect(world.reads).toEqual([])
})

test('the pane keeps 120 samples', async ($, on) => {
  const { clock } = machine(on)
  let kept = 0
  on('state.set', { plugin: 'alan', key: 'guardTrail' }, (_: any, e: any, next: any) => {
    kept = e.value.value.length
    return next(e)
  })
  engineRows(on)
  await $.session.start(START)
  await guard($, '')
  await clock.advance(130 * 5000)

  expect(kept).toBe(120)
})

test('Việc nặng lists the jobs of every session and the queue', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 }, { guardLeases: [{ id: 'a', sessionId: 'other', who: 'de-what-if', command: 'node tools/stems.mjs', startedAt: 700_000, expiresAt: 99_000_000, ramGiB: 1.3 }] })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make all')
  await guard($, '')
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface } as any)
    await ui.press({ key: 'guard-tab-jobs' })
    const texts = await textsOf(ui)
    expect(texts).toContain('Chỗ đang dùng: 1 / 3')
    expect(texts).toContain('de-what-if · 1.3 GiB · 05:00')
    expect(texts).toContain('make all')
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' } as any)
  const drop = (await ui.findAll({ type: 'Button', text: 'Bỏ' }))[0] as any
  await ui.press({ key: drop.key ?? drop.props?.key })
  expect(await textsOf(ui)).toContain('Trống.')
  world.freeGiB = 8
  await clock.advance(60_000)
  expect(world.prompts).toEqual([])
  await ui.unmount()
})

test('Lịch sử shows what ran and what was refused', async ($, on) => {
  const { world, clock } = machine(on)
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make all')
  await clock.settle()
  world.freeGiB = 1
  await bash($, 'docker compose up')
  await guard($, '')
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface } as any)
    await ui.press({ key: 'guard-tab-log' })
    const texts = await textsOf(ui)
    expect(texts).toContain('Hôm nay: 1 lệnh nặng')
    expect(texts).toContain('1 lần chặn')
    expect(texts).toContain('1 lần app bị tắt')
    expect(texts).toContain('docker compose up')
    expect(texts).toContain('Chạy xong')
    await ui.unmount()
  }
})

test('Cài đặt changes the profile and the switches of this machine', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 3.2 })
  engineRows(on)
  await $.session.start(START)
  await guard($, '')
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface } as any)
    await ui.press({ key: 'guard-tab-set' })
    await ui.press({ key: 'guard-profile-mine' })
    expect(await textsOf(ui)).toContain('2.9 GiB')
    await ui.press({ key: 'guard-profile-safe' })
    expect(await textsOf(ui)).toContain('3.6 GiB')
    await ui.unmount()
  }
  // 3.2 GiB is enough for "Của tôi" and too little for "An toàn".
  await bash($, 'make all')
  expect(world.ran).toEqual([])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' } as any)
  await ui.press({ key: 'guard-profile-mine' })
  await ui.press({ key: 'guard-switch-toast' })
  await ui.press({ key: 'guard-switch-band' })
  await bash($, 'make all')
  expect(world.ran.length).toBe(1)
  expect(world.toasts).toEqual([])
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as any)
  expect(await band.find({ type: 'Text', text: 'engine row' })).toBeDefined()
  await band.unmount()
  await ui.unmount()
})

test('as a widget the pane is a glance', async ($, on) => {
  const { clock } = machine(on)
  engineRows(on)
  await $.session.start(START)
  await guard($, '')
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'widget', anchoredEdges: [] }, surface: 'desktop' } as any)

  expect(await textsOf(ui)).toContain('RAM trống 8 GiB')
  expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
  await ui.unmount()
})

test('calls folded into one line have their cards under it', async ($, on) => {
  const { world, clock } = machine(on, { freeGiB: 1 }, { guardSettings: { queue: false } })
  engineRows(on)
  await $.session.start(START)
  await bash($, 'make one')
  await clock.settle()
  const one = idOfLast(world)
  await bash($, 'make two')
  await clock.settle()
  const two = idOfLast(world)
  const call = (id: string, command: string) => ({ tool_use_id: id, tool: 'Bash', input: { command }, isRunning: false, isErrored: true, isInterrupted: false })
  const group = (calls: object[]) => ({ plugin: 'alan', component: 'ToolGroup', requestId: 'group', props: { calls, isActive: false, isExpanded: false } }) as any

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...group([call('x', 'ls'), call(one, 'make one'), call(two, 'make two')]), surface })
    expect((await ui.findAll({ type: 'Text', text: 'Guard đã chặn' })).length).toBe(2)
    expect((await ui.findAll({ type: 'Text', text: 'engine row' })).length).toBe(1)
    await ui.press({ key: `guard-queue-${one}` })
    expect((await ui.findAll({ type: 'Text', text: 'Đang chờ' })).length).toBe(1)
    await ui.press({ key: `guard-unqueue-${one}` })
    await ui.unmount()
  }
  const light = await $.ui.mount({ ...group([call('x', 'ls'), call('y', 'cat a')]), surface: 'desktop' })
  expect((await light.drawn() as any).type).toBe('Text')
  await light.unmount()
})
