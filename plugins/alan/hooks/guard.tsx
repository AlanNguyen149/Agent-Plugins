// Resource Guard: measures the machine before a heavy command and refuses, caps or
// lets it run. This file only ties the engine's events to the parts beside it.

import type { CommandRunInput, EngineInterface, On, RenderElement } from 'claude-code'

import type { GuardQueued, GuardTab } from '../types'
import { drawBand, drawCard } from './guard-card.js'
import type { Ui } from './guard-card.js'
import { MAY_BE_HEAVY } from './guard-classify.js'
import { figure } from './guard-decide.js'
import { countKills, loadHistory } from './guard-history.js'
import { readLeases } from './guard-jobs.js'
import { limitsOf } from './guard-limits.js'
import { readSample } from './guard-measure.js'
import { drawPane } from './guard-pane.js'
import { answerBlocked, dropQueued, endBackground, getMachine, givePass, guardCall, hasBackground, loadSettings, measureGpu, PANE, quietly, saveSettings, startTicker, tick } from './guard-run.js'
import { changeCard, changeHistory, changeIsPaneOpen, changeKills, changeOffUntil, changePassGiven, changeSettings, changeTab, readCard, readGpu, readHistory, readKills, readMachine, readNow, readOffUntil, readQueue, readSettings, readTab, readTrail } from './guard-state.js'

// Under one folded line, the newest cards alone.
const MAX_CARDS = 3
const DEFAULT_OFF_MINUTES = 10
const MAX_OFF_MINUTES = 24 * 60
// The person's own ways to type a command: the terminal, a phone, the desktop app.
// A plugin, another session or a schedule may open the pane and nothing more.
const PERSON_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const USAGE = 'Cách dùng: /guard (mở panel), /guard allow (cho lệnh nặng kế tiếp chạy một lần), /guard off 10m (tạm tắt), /guard on (bật lại).'

// Called when a session starts. Only the command is waited for.
export async function startGuard($: EngineInterface): Promise<void> {
  quietly(prepareSession($))
  await $.command.register({ name: 'guard', description: 'Resource Guard: xem máy, cho qua một lần, tạm tắt', argumentHint: '[allow | off 10m | on]' })
}

async function prepareSession($: EngineInterface): Promise<void> {
  const found = await getMachine($)

  if (found === undefined) {
    return
  }
  const settings = await loadSettings($)
  await changeSettings($, () => settings)
  // After a reload the pane may still stand, or a command still wait.
  const [panes, queue] = await Promise.all([$.ui.panes(), readQueue($)])
  const isPaneOpen = panes.some(pane => pane.id === PANE)

  if (isPaneOpen) {
    await changeIsPaneOpen($, () => true)
  }
  if (isPaneOpen || queue.length > 0) {
    startTicker($)
  }
}

export async function openPane($: EngineInterface): Promise<boolean> {
  const { isPlaced } = await $.ui.open({ id: 'guard', title: 'Resource Guard' })
  await changeIsPaneOpen($, () => isPlaced)

  if (isPlaced) {
    const history = await loadHistory($)
    await changeHistory($, () => history)
    startTicker($)
    quietly(tick($))
  }

  return isPlaced
}

// `row`, as the engine draws it, with the cards of its heavy calls under it; undefined
// when none has a card.
async function drawCards($: EngineInterface, ui: Ui, isTerminal: boolean, row: RenderElement, calls: readonly { tool_use_id?: string; input: unknown }[]): Promise<RenderElement | undefined> {
  const [machine, settings] = await Promise.all([readMachine($), readSettings($)])
  const heavy = calls.flatMap(({ tool_use_id: id, input }) => {
    const { command } = (input ?? {}) as { command?: unknown }

    return id !== undefined && typeof command === 'string' && MAY_BE_HEAVY.test(command) ? [{ id, command }] : []
  })
  const cards = (await Promise.all(heavy.map(async call => ({ ...call, card: await readCard($, call.id) })))).filter(({ card }) => card !== null).slice(-MAX_CARDS)

  if (machine === null || cards.length === 0) {
    return undefined
  }
  const limits = limitsOf(machine, settings.profile)

  return (
    <ui.Box flexDirection="column">
      {row}
      {cards.map(({ id, command, card }) => card && drawCard(ui, isTerminal, id, card, limits, answer => answerBlocked($, id, command, card, answer)))}
    </ui.Box>
  )
}

async function pickTab($: EngineInterface, tab: GuardTab): Promise<void> {
  await changeTab($, () => tab)

  if (tab === 'log') {
    const [history, kills] = await Promise.all([loadHistory($), countKills($).catch(() => null)])
    await changeHistory($, () => history)
    await changeKills($, () => kills)
  }
}

async function dropWaiting($: EngineInterface, item: GuardQueued): Promise<void> {
  await dropQueued($, item.command)
  await changeCard($, item.id, card => card && { ...card, answer: 'none' })
}

async function turnOn($: EngineInterface): Promise<void> {
  await changeOffUntil($, () => 0)
  await changePassGiven($, () => null)
}

async function describe($: EngineInterface): Promise<string> {
  const found = await getMachine($)

  if (found === undefined) {
    return 'Resource Guard không chạy trên máy này.'
  }
  const now = await $.clock.now()
  const [sample, leases, settings] = await Promise.all([readSample($, found.platform), readLeases($, now), loadSettings($)])
  const limits = limitsOf(found.facts, settings.profile)
  const psi = sample.psi === null ? '' : `, áp lực RAM ${figure(sample.psi)}% (dừng ở ${limits.psi}%)`

  return `RAM trống ${figure(sample.freeGiB)} GiB (cần ${figure(limits.startGiB)}), load ${figure(sample.load)} (tối đa ${limits.load})${psi}, ${leases.length}/${limits.heavyJobs} việc nặng.`
}

// `10m`, `2h`, `10`; undefined for anything else.
export const minutesOf = (text: string): number | undefined => {
  const [, digits, unit] = /^(\d{1,4})\s*(m|h)?$/.exec(text) ?? []
  const minutes = Number(digits) * (unit === 'h' ? 60 : 1)

  return digits === undefined || minutes < 1 ? undefined : Math.min(minutes, MAX_OFF_MINUTES)
}

async function runCommand($: EngineInterface, e: Pick<CommandRunInput, 'args' | 'origin'>): Promise<{ text: string }> {
  const [verb = '', ...rest] = e.args.trim().toLowerCase().split(/\s+/)

  if (verb === '') {
    return { text: (await openPane($)) ? 'Đã mở Resource Guard.' : await describe($) }
  }
  if (!['allow', 'on', 'off'].includes(verb)) {
    return { text: USAGE }
  }
  if (!PERSON_ORIGINS.has(e.origin.kind)) {
    return { text: 'Chỉ người dùng mới có thể đổi Resource Guard.' }
  }
  if (verb === 'allow') {
    await givePass($, 'once')

    return { text: 'Lệnh nặng kế tiếp trong phiên này được chạy một lần, trong vòng 10 phút.' }
  }
  if (verb === 'on') {
    await turnOn($)

    return { text: 'Resource Guard đang bật.' }
  }
  const minutes = rest.length === 0 ? DEFAULT_OFF_MINUTES : minutesOf(rest.join(''))

  if (minutes === undefined) {
    return { text: USAGE }
  }
  const until = (await $.clock.now()) + minutes * 60_000
  await changeOffUntil($, () => until)
  // Only to redraw the band; every command compares the time itself.
  $.clock.after(minutes * 60_000, () => quietly(changeOffUntil($, held => (held === until ? 0 : held))))

  return { text: `Resource Guard tạm tắt ${minutes} phút, chỉ trong phiên này. /guard on để bật lại.` }
}

export const registerGuard = (on: On): void => {
  on('command.run', { command: 'guard' }, ($, e) => runCommand($, e))

  // The engine tests the pattern, so a light command never runs the hook. A hook
  // that fails replays what already ran, or runs the command as it was written.
  on('tool.call', { tool: 'Bash', command: MAY_BE_HEAVY }, ($, e, next) =>
    guardCall($, e, command => next(command === e.command ? e : { ...e, command })),
  ).catch((_, e, next) => next(e))

  // A line typed into the Terminal panel is measured and refused, never rewritten.
  on('tool.call', { tool: 'mcp__terminal__run_in_terminal', command: MAY_BE_HEAVY }, ($, e, next) =>
    typeof e.command === 'string' ? guardCall($, { ...e, command: e.command }, () => next(e)) : next(e),
  ).catch((_, e, next) => next(e))

  on('prompt.submit', { origin: { kind: 'task-notification' } }, ($, e, next) => {
    if (hasBackground() && /<status>/.test(e.text)) {
      endBackground($, ({ id, taskId }) => e.text.includes(`>${id}<`) || e.text.includes(`>${taskId}<`), /<status>(?:failed|killed)/.test(e.text))
    }

    return next(e)
  })

  // A background command stopped without a notice is missing from this list.
  on('classic.Stop', ($, e, next) => {
    const tasks = e.background_tasks

    if (tasks !== undefined && hasBackground()) {
      endBackground($, ({ taskId }) => !tasks.some(task => task.id === taskId))
    }

    return next(e)
  })

  // A row whose command holds no heavy name is never asked about.
  on('ui.render', { component: 'ToolUse', props: { tool: ['Bash', 'mcp__terminal__run_in_terminal'], input: { command: MAY_BE_HEAVY } } }, async ($, e, next) => {
    const row = await next(e)

    return (await drawCards($, $.ui.resolve(e), e.surface === 'terminal', row, [e.props])) ?? row
  })

  // Calls folded into one line draw no row of their own, so their cards go under the line.
  on('ui.render', { component: 'ToolGroup', props: { isExpanded: false, calls: { input: { command: MAY_BE_HEAVY } } } }, async ($, e, next) => {
    const line = await next(e)

    return (await drawCards($, $.ui.resolve(e), e.surface === 'terminal', line, e.props.calls)) ?? line
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const [machine, settings] = await Promise.all([readMachine($), readSettings($)])

    if (e.props.hasSurvey || machine === null || !settings.band) {
      return next(e)
    }
    const [now, offUntil, queue] = await Promise.all([readNow($), readOffUntil($), readQueue($)])

    return drawBand($.ui.resolve(e), e.surface === 'terminal', { now, machine, limits: limitsOf(machine, settings.profile), offUntil, queued: queue.length }, () => openPane($))
  })

  on('ui.render', { component: 'Pane', requestId: 'guard' }, async ($, e) => {
    const [machine, settings, now, trail, gpu, queue, history, kills, tab, offUntil, sessionId] = await Promise.all([
      readMachine($), readSettings($), readNow($), readTrail($), readGpu($), readQueue($), readHistory($), readKills($), readTab($), readOffUntil($), $.session.id(),
    ])
    const ui = $.ui.resolve(e)

    if (machine === null) {
      return <ui.Text>Resource Guard không chạy trên máy này.</ui.Text>
    }

    return drawPane(
      // The terminal's table has an `Svg` that draws nothing.
      { ui, Svg: e.surface !== 'terminal' && 'Svg' in ui ? ui.Svg : undefined, columns: e.props.bodyColumns },
      e.props.placement === 'widget',
      { machine, settings, limits: limitsOf(machine, settings.profile), now, trail, gpu, queue, history, kills, tab, offUntil, sessionId },
      {
        pickTab: picked => pickTab($, picked),
        save: change => saveSettings($, change),
        drop: item => dropWaiting($, item),
        measureGpu: () => measureGpu($),
        turnOn: () => turnOn($),
      },
    )
  })

  on('ui.close', { id: 'guard' }, async ($, e, next) => {
    const closed = await next(e)
    await changeIsPaneOpen($, () => false)

    return closed
  })
}
