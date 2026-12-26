import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { MonitorDetail, MonitorLine } from '../types'
import { drawBar, drawDetail, levelOf } from './monitor-look.js'
import { askGpu, cpuBetween, describe, parseCpuList, parseMachine, ramOf, readTree } from './monitor-measure.js'
import type { Sample } from './monitor-measure.js'

// The session monitor: a thin row above the prompt with what this session uses and two
// buttons for the session skills, and a pane with the details. Each session measures
// itself alone. One that is idle, runs nothing and has its pane closed has no timer.

const PANE = 'alan-monitor'
const RESTORE = 'alan:restore-sessions'
const CLEAN = 'alan:clean-sessions'

const PANE_BUSY_MS = 3_000
const PANE_IDLE_MS = 15_000
const TURN_MS = 10_000
// Idle, but a server or another command of the session still runs.
const CHILDREN_MS = 30_000
// Closer together, the CPU figure is noise.
const MIN_GAP_MS = 2_000
const ASK_MS = 8_000

const line = atom({ plugin: 'alan', key: 'monitorLine' } as const, null)
const detail = atom({ plugin: 'alan', key: 'monitorDetail' } as const, null)
const gpu = atom({ plugin: 'alan', key: 'monitorGpu' } as const, null)
const isAsking = atom({ plugin: 'alan', key: 'isMonitorAsking' } as const, false)

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Unset where there is no /proc to measure from, as on macOS.
let threads: number | undefined
let last: Sample | undefined
let shownLine: MonitorLine | null = null
let shownDetail: MonitorDetail | null = null
let timer: Timer | undefined
let askTimer: Timer | undefined
let isMeasuring = false
let isPaneOpen = false
const turns = new Set<string>()
const waiting = new Set<string>()

function schedule($: EngineInterface) {
  timer?.cancel()
  timer = undefined
  const isBusy = turns.size > 0
  const hasChildren = (last?.processes.length ?? 0) > 1
  const wait = isPaneOpen
    ? isBusy || hasChildren ? PANE_BUSY_MS : PANE_IDLE_MS
    : isBusy ? TURN_MS : hasChildren ? CHILDREN_MS : undefined

  if (wait !== undefined) {
    timer = $.clock.after(wait, () => void measure($))
  }
}

async function measure($: EngineInterface) {
  // The one under way sets the next timer.
  if (threads === undefined || isMeasuring) {
    return
  }
  isMeasuring = true

  try {
    const at = await $.clock.now()

    if (last !== undefined && at - last.at < MIN_GAP_MS && (!isPaneOpen || shownDetail !== null)) {
      return
    }
    const [processes, meminfo] = await Promise.all([readTree($), $.fs.read('/proc/meminfo')])
    const sample = { at, processes }
    const machine = parseMachine(meminfo)
    const ramMiB = ramOf(sample) / 1024
    const next: MonitorLine = {
      ramMiB: Math.round(ramMiB / 10) * 10,
      cpu: Math.round(cpuBetween(last, sample, threads).total),
      level: levelOf(ramMiB, machine.ramMiB),
    }

    if (!isSame(next, shownLine)) {
      shownLine = next
      await update($, line, () => next)
    }
    if (isPaneOpen) {
      const found = await describe($, last, sample, threads, machine)

      if (!isSame(found, shownDetail)) {
        shownDetail = found
        await update($, detail, () => found)
      }
    }
    last = sample
  } catch {
    // The next one may do better.
  } finally {
    isMeasuring = false
    schedule($)
  }
}

// Called by the plugin's one `session.start` hook, in register.tsx.
export async function startMonitor($: EngineInterface) {
  try {
    threads = parseCpuList(await $.fs.read('/sys/devices/system/cpu/online'))
  } catch {
    // The row keeps its buttons and shows no figures.
    return
  }
  // After a reload the pane may still stand.
  isPaneOpen = (await $.ui.panes().catch(() => [])).some(pane => pane.id === PANE)
  await measure($)
}

async function toggle($: EngineInterface) {
  if (isPaneOpen) {
    isPaneOpen = false
    await $.ui.close({ id: PANE })

    return
  }
  isPaneOpen = true
  // A figure from an earlier opening would pass for the present one.
  shownDetail = null
  await update($, detail, () => null)
  await $.ui.open({ id: PANE, title: 'Tài nguyên', columns: 44 })
  void measure($)
}

async function runSkill($: EngineInterface, command: string, isWorking: boolean) {
  if (waiting.has(command)) {
    return
  }
  waiting.add(command)

  if (isWorking) {
    $.ui.toast(`/${command} sẽ chạy khi Claude xong lượt này.`)
  }
  try {
    await $.command.run({ command })
  } catch (error) {
    $.ui.toast(`Không chạy được /${command}: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    waiting.delete(command)
  }
}

async function setAsking($: EngineInterface, value: boolean) {
  askTimer?.cancel()
  askTimer = value ? $.clock.after(ASK_MS, () => void update($, isAsking, () => false)) : undefined
  await update($, isAsking, () => value)
}

async function measureGpu($: EngineInterface) {
  await update($, gpu, () => ({ kind: 'measuring' as const }))
  const found = await askGpu($, new Set(last?.processes.map(one => one.pid)))
  await update($, gpu, () => found)
}

export function registerMonitor(on: On) {
  on('turn.start', ($, e, next) => {
    turns.add(e.agentId ?? 'main')
    void measure($)

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    turns.delete(e.agentId ?? 'main')
    void measure($)

    return next(e)
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    isPaneOpen = false

    return closed
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    const kit = e.surface === 'desktop' ? $.ui.resolve(e) : undefined
    const ui = kit ?? $.ui.resolve(e)
    const { isWorking } = e.props

    return drawBar({ ui, Svg: kit?.Svg }, await read($, line), await read($, isAsking), {
      toggle: () => toggle($),
      restore: () => runSkill($, RESTORE, isWorking),
      askClean: () => setAsking($, true),
      clean: async () => {
        await setAsking($, false)
        await runSkill($, CLEAN, isWorking)
      },
      keep: () => setAsking($, false),
    })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    drawDetail($.ui.resolve(e), e.surface === 'terminal', await read($, detail), await read($, gpu), () => measureGpu($)),
  )
}
