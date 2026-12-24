// Resource Guard: its colors (alan-theme's Monokai and turquoise), its words for a
// state, and the small drawings of the pane as SVG text. Numbers in, text out.

import type { GuardCause, GuardNow, GuardProfile } from '../types'
import { decide } from './guard-decide.js'
import type { Limits } from './guard-limits.js'

export const COLOR = {
  text: '#f8f8f2',
  muted: '#aba891',
  accent: '#01dbe5',
  ok: '#a6e22e',
  warn: '#fd971f',
  bad: '#f92672',
  violet: '#ae81ff',
  panel: '#2d2e28',
  chip: '#34352e',
  empty: '#3d3e36',
  line: '#45463d',
}

export const PROFILE_NAMES: Record<GuardProfile, string> = { mine: 'Của tôi', safe: 'An toàn' }

export const CAUSE_TITLES: Record<GuardCause, string> = {
  ram: 'không đủ RAM',
  load: 'load quá cao',
  psi: 'áp lực RAM cao',
  jobs: 'đã đủ số việc nặng',
  vram: 'không đủ VRAM',
}

export type Mood = { color: string; icon: string; title: string; sub: string }

export const moodOf = (now: GuardNow | null, limits: Limits): Mood => {
  const jobs = now?.jobs.length ?? 0
  const verdict = now === null ? undefined : decide({ sample: now.sample, jobs, limits })

  if (verdict?.kind === 'deny') {
    const cause = verdict.causes[0] ?? 'ram'

    return { color: COLOR.bad, icon: '×', title: 'Đang chặn việc mới', sub: cause === 'ram' ? 'Không đủ RAM trống' : (CAUSE_TITLES[cause][0] ?? '').toUpperCase() + CAUSE_TITLES[cause].slice(1) }
  }
  if (verdict?.kind === 'near') {
    return { color: COLOR.warn, icon: '!', title: 'Sát ngưỡng', sub: 'Chưa nên chạy thêm' }
  }

  return jobs > 0
    ? { color: COLOR.accent, icon: '▶', title: `Đang chạy ${jobs} việc nặng`, sub: 'Còn dư tài nguyên' }
    : { color: COLOR.ok, icon: '✓', title: 'Máy đang rảnh', sub: 'Không có việc nặng' }
}

const inUnit = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0)
const two = (value: number): string => String(value).padStart(2, '0')

// `01:42`, or `1:02:03` past an hour.
export const clockOf = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const rest = `${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`

  return hours === 0 ? rest : `${hours}:${rest}`
}

export const timeOf = (at: number): string => {
  const date = new Date(at)

  return `${two(date.getHours())}:${two(date.getMinutes())}`
}

export const slotsOf = (taken: number, all: number): string => '■'.repeat(Math.min(taken, all)) + '□'.repeat(Math.max(0, all - taken))

// A level in characters, for the terminal.
export const barOf = (share: number, width: number): string => {
  const filled = Math.round(inUnit(share) * width)

  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

export const percentOf = (share: number): `${number}%` => `${Math.round(inUnit(share) * 100)}%`

// A ring filled to `share`, with a mark at its limit.
export const ringSvg = (share: number, mark: number, color: string): string => {
  const around = 2 * Math.PI * 20
  const angle = inUnit(mark) * 2 * Math.PI - Math.PI / 2
  const point = (radius: number) => [26 + radius * Math.cos(angle), 26 + radius * Math.sin(angle)].map(value => value.toFixed(1))
  const [x1, y1] = point(15)
  const [x2, y2] = point(25)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 52 52"><circle cx="26" cy="26" r="20" fill="none" stroke="${COLOR.empty}" stroke-width="6"/><circle cx="26" cy="26" r="20" fill="none" stroke="${color}" stroke-width="6" stroke-dasharray="${(inUnit(share) * around).toFixed(1)} ${around.toFixed(1)}" transform="rotate(-90 26 26)"/>${mark > 0 ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${COLOR.text}" stroke-width="2"/>` : ''}</svg>`
}

// Free RAM over the last minutes, newest at the right, over a dashed line at the limit.
export const sparkSvg = (values: readonly number[], limit: number, top: number, color: string): string => {
  const y = (value: number) => (58 - (Math.min(value, top) / top) * 54).toFixed(1)
  const step = 308 / Math.max(1, values.length - 1)
  const points = values.map((value, index) => `${(index * step).toFixed(1)},${y(value)}`).join(' ')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="308" height="62" viewBox="0 0 308 62" preserveAspectRatio="none"><polygon points="0,62 ${points} 308,62" fill="${color}" opacity="0.14"/><polyline points="${points}" fill="none" stroke="${color}" stroke-width="2"/><line x1="0" x2="308" y1="${y(limit)}" y2="${y(limit)}" stroke="${COLOR.bad}" stroke-dasharray="4 4"/></svg>`
}

const BLOCKS = '▁▂▃▄▅▆▇█'

export const sparkText = (values: readonly number[], top: number, width: number): string =>
  values.slice(-width).map(value => BLOCKS[Math.round(inUnit(value / top) * (BLOCKS.length - 1))]).join('')

// How near the pressure is to the point where the system kills an app.
export const OOMD_LIMIT = 50
export const pressureSvg = (psi: number, stop: number, color: string): string => {
  const x = (value: number) => (inUnit(value / OOMD_LIMIT) * 306).toFixed(1)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="308" height="14" viewBox="0 0 308 14" preserveAspectRatio="none"><rect x="0" y="3" width="308" height="8" rx="4" fill="${COLOR.empty}"/><rect x="0" y="3" width="${Math.max(6, Number(x(psi)))}" height="8" rx="4" fill="${color}"/><rect x="${x(stop)}" y="0" width="2" height="14" fill="${COLOR.text}"/><rect x="306" y="0" width="2" height="14" fill="${COLOR.bad}"/></svg>`
}
