// Resource Guard: the last heavy commands of every session on this machine.

import type { EngineInterface } from 'claude-code'

import type { GuardHistory, GuardHistoryLine } from '../types'
import { EMPTY_HISTORY } from './guard-state.js'

const HISTORY_KEY = 'guardHistory'
const MAX_LINES = 50
const MAX_TRIES = 5
const JOURNAL_TIMEOUT_MS = 5000

const dayOf = (at: number): string => {
  const date = new Date(at)

  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

const historyOf = (stored: unknown, now: number): GuardHistory => {
  const held = stored as GuardHistory | undefined

  if (!Array.isArray(held?.lines)) {
    return { ...EMPTY_HISTORY, day: dayOf(now) }
  }

  return held.day === dayOf(now) ? held : { lines: held.lines, day: dayOf(now), heavy: 0, blocked: 0 }
}

export const withLine = (stored: unknown, line: GuardHistoryLine): GuardHistory => {
  const held = historyOf(stored, line.at)
  const isBlocked = line.kind === 'blocked'

  return {
    lines: [line, ...held.lines].slice(0, MAX_LINES),
    day: held.day,
    heavy: held.heavy + (isBlocked ? 0 : 1),
    blocked: held.blocked + (isBlocked ? 1 : 0),
  }
}

export async function loadHistory($: EngineInterface): Promise<GuardHistory> {
  return historyOf(await $.store.get(HISTORY_KEY), await $.clock.now())
}

export async function addHistory($: EngineInterface, line: GuardHistoryLine): Promise<GuardHistory | undefined> {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const held = await $.store.get(HISTORY_KEY, { isVersioned: true })
    const next = withLine(held.value, line)

    if ((await $.store.set(HISTORY_KEY, next, { ifVersion: held.version })).isSet) {
      return next
    }
  }

  return undefined
}

// How many times the system killed something for memory today. One short read of the
// journal, made when the person opens the history tab.
export async function countKills($: EngineInterface): Promise<number | null> {
  const { exitCode, stdout } = await $.process.run(
    ['journalctl', '-t', 'systemd-oomd', '--since', 'today', '--no-pager', '-q', '-o', 'cat'],
    { timeoutMs: JOURNAL_TIMEOUT_MS },
  )

  return exitCode === 0 ? stdout.split('\n').filter(line => line.startsWith('Killed ')).length : null
}
