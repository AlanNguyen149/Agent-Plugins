// Resource Guard: its pane, with the tabs Tổng quan, Việc nặng, Lịch sử and Cài đặt.

import type { Elements, RenderElement } from 'claude-code'

import type { GuardGpu, GuardHistory, GuardHistoryLine, GuardMachine, GuardNow, GuardQueued, GuardSettings, GuardTab, GuardTrail } from '../types'
import type { Ui } from './guard-card.js'
import { figure } from './guard-decide.js'
import { PROFILES } from './guard-limits.js'
import type { Limits } from './guard-limits.js'
import { barOf, clockOf, COLOR, moodOf, OOMD_LIMIT, pressureSvg, PROFILE_NAMES, ringSvg, slotsOf, sparkSvg, sparkText, timeOf } from './guard-look.js'

export type PaneFacts = {
  machine: GuardMachine
  settings: GuardSettings
  limits: Limits
  now: GuardNow | null
  trail: GuardTrail
  gpu: GuardGpu | null
  queue: GuardQueued[]
  history: GuardHistory
  kills: number | null
  tab: GuardTab
  offUntil: number
  sessionId: string
}

export type PaneActions = {
  pickTab: (tab: GuardTab) => unknown
  save: (change: Partial<GuardSettings>) => unknown
  drop: (item: GuardQueued) => unknown
  measureGpu: () => unknown
  turnOn: () => unknown
}

// `Svg` is there on the desktop alone; without it the same facts are text.
type Kit = { ui: Ui; Svg: Elements['desktop']['Svg'] | undefined; columns: number }

const TABS: [GuardTab, string][] = [['now', 'Tổng quan'], ['jobs', 'Việc nặng'], ['log', 'Lịch sử'], ['set', 'Cài đặt']]
const SWITCHES: ['gpu' | 'queue' | 'band' | 'toast' | 'sound', string][] = [
  ['gpu', 'Kiểm tra VRAM khi lệnh dùng GPU'],
  ['queue', 'Tự xếp hàng khi bị chặn'],
  ['band', 'Hiện dải trên ô nhập'],
  ['toast', 'Thông báo khi sát ngưỡng'],
  ['sound', 'Âm thanh khi việc nặng xong'],
]
const LINE_COLORS: Record<GuardHistoryLine['kind'], string> = { done: COLOR.ok, failed: COLOR.warn, near: COLOR.warn, blocked: COLOR.bad, allowed: COLOR.violet }

const panel = ({ ui: { Box }, Svg }: Kit, children: RenderElement[]): RenderElement => (
  <Box flexDirection="column" gap={Svg === undefined ? 0 : 'xs'} {...(Svg === undefined ? {} : { backgroundColor: COLOR.panel, paddingX: 1, paddingY: 'xs' })}>{children}</Box>
)

const heading = ({ ui: { Box, Text } }: Kit, title: string, note: string): RenderElement => (
  <Box justifyContent="space-between" gap={1} flexWrap="wrap">
    <Text weight="semibold">{title}</Text>
    <Text color={COLOR.muted} size="caption">{note}</Text>
  </Box>
)

type Gauge = { label: string; value: string; hint: string; share: number; mark: number; color: string }

const drawGauge = (kit: Kit, { label, value, hint, share, mark, color }: Gauge): RenderElement => {
  const { ui: { Box, Text }, Svg } = kit

  if (Svg === undefined) {
    return <Text>{label.padEnd(11)} <Text color={color}>{barOf(share, 12)}</Text> {value} <Text color={COLOR.muted}>{hint}</Text></Text>
  }

  return (
    <Box width="48%" gap={1} alignItems="center" backgroundColor={COLOR.panel} paddingX={1} paddingY="xs">
      <Svg source={ringSvg(share, mark, color)} alt={`${label}: ${value}, ${hint}`} width={48} height={48} />
      <Box flexDirection="column">
        <Text color={COLOR.muted} size="caption">{label}</Text>
        <Text weight="semibold" tabular>{value}</Text>
        <Text color={COLOR.muted} size="caption">{hint}</Text>
      </Box>
    </Box>
  )
}

const drawNow = (kit: Kit, facts: PaneFacts, actions: PaneActions): RenderElement => {
  const { ui: { Box, Text, Button }, Svg, columns } = kit
  const { machine, limits, now, trail, gpu } = facts

  if (now === null) {
    return <Text color={COLOR.muted}>Đang đo...</Text>
  }
  const { freeGiB, load, psi } = now.sample
  const mood = moodOf(now, limits)
  const ramColor = freeGiB < limits.startGiB ? COLOR.bad : freeGiB < limits.startGiB + 1 ? COLOR.warn : COLOR.ok
  const psiColor = (psi ?? 0) > limits.psi ? COLOR.bad : (psi ?? 0) > limits.psi * 0.7 ? COLOR.warn : COLOR.ok
  const hasVram = machine.hasGpu && gpu !== null && machine.vramGiB > 0
  const gauges: Gauge[] = [
    { label: 'RAM trống', value: `${figure(freeGiB)} GiB`, hint: `cần ${figure(limits.startGiB)}`, share: 1 - freeGiB / machine.ramGiB, mark: 1 - limits.startGiB / machine.ramGiB, color: ramColor },
    { label: 'Load', value: figure(load), hint: `tối đa ${limits.load}`, share: load / machine.threads, mark: limits.load / machine.threads, color: load > limits.load ? COLOR.bad : load > limits.load * 0.85 ? COLOR.warn : COLOR.accent },
    hasVram
      ? { label: 'VRAM', value: `${figure(gpu.usedGiB)} GiB`, hint: `tối đa ${figure(limits.vramGiB)} · lúc ${timeOf(gpu.at)}`, share: gpu.usedGiB / machine.vramGiB, mark: limits.vramGiB / machine.vramGiB, color: COLOR.violet }
      : { label: 'VRAM', value: machine.hasGpu ? 'chưa đo' : 'không có', hint: machine.hasGpu ? 'đo khi lệnh dùng GPU' : 'bỏ qua', share: 0, mark: 0, color: COLOR.empty },
    psi === null
      ? { label: 'Memory PSI', value: 'không có', hint: 'bỏ qua', share: 0, mark: 0, color: COLOR.empty }
      : { label: 'Memory PSI', value: figure(psi), hint: `dừng ở ${limits.psi}`, share: psi / OOMD_LIMIT, mark: limits.psi / OOMD_LIMIT, color: psiColor },
  ]
  const values = trail.map(point => point.freeGiB)
  const top = machine.ramGiB * 0.6
  const minutes = Math.max(1, Math.round(((trail.at(-1)?.at ?? 0) - (trail[0]?.at ?? 0)) / 60_000))

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexWrap="wrap" gap={Svg === undefined ? 0 : 1} {...(Svg === undefined ? { flexDirection: 'column' as const } : {})}>
        {gauges.map(gauge => drawGauge(kit, gauge))}
      </Box>
      {machine.hasGpu && <Button key="guard-gpu" dimColor label="Đo VRAM bây giờ" onPress={actions.measureGpu} />}
      {panel(kit, [
        heading(kit, 'RAM trống', `${minutes} phút qua${Svg === undefined ? '' : ', vạch đỏ: ngưỡng chặn'}`),
        values.length < 2 ? (
          <Text color={COLOR.muted} size="caption">Đang gom số đo...</Text>
        ) : Svg === undefined ? (
          <Text color={mood.color}>{sparkText(values, top, Math.max(10, columns - 2))}</Text>
        ) : (
          <Svg source={sparkSvg(values, limits.startGiB, top, mood.color)} alt={`RAM trống ${minutes} phút qua, giờ là ${figure(freeGiB)} GiB`} />
        ),
      ])}
      {psi !== null && panel(kit, [
        heading(kit, 'Khoảng cách tới oomd', `áp lực ${figure(psi)} / ${OOMD_LIMIT}%`),
        Svg === undefined ? <Text color={psiColor}>{barOf(psi / OOMD_LIMIT, Math.min(30, Math.max(10, columns - 2)))}</Text> : <Svg source={pressureSvg(psi, limits.psi, psiColor)} alt={`Áp lực RAM ${figure(psi)} trên ${OOMD_LIMIT} phần trăm`} />,
        <Text color={COLOR.muted} size="caption">Guard dừng ở {limits.psi}%. Hệ điều hành tắt app ở {OOMD_LIMIT}% kéo dài 20 giây.</Text>,
      ])}
    </Box>
  )
}

const drawItem = ({ ui: { Box, Text }, Svg }: Kit, color: string, title: string, note: string, side?: RenderElement): RenderElement => (
  <Box gap={1} justifyContent="space-between" {...(Svg === undefined ? {} : { backgroundColor: COLOR.panel, paddingX: 1, paddingY: 'xs' as const })}>
    <Box gap={1} flexShrink={1}>
      <Text color={color}>●</Text>
      <Box flexDirection="column" flexShrink={1}>
        <Text mono maxLines={2}>{title}</Text>
        <Text color={COLOR.muted} size="caption">{note}</Text>
      </Box>
    </Box>
    {side}
  </Box>
)

const drawJobs = (kit: Kit, { now, limits, queue, sessionId }: PaneFacts, actions: PaneActions): RenderElement => {
  const { Box, Text, Button } = kit.ui
  const jobs = now?.jobs ?? []

  return (
    <Box flexDirection="column" gap={1}>
      <Box justifyContent="space-between" gap={1}>
        <Text weight="semibold">Chỗ đang dùng: {jobs.length} / {limits.heavyJobs}</Text>
        <Text color={COLOR.accent}>{slotsOf(jobs.length, limits.heavyJobs)}</Text>
      </Box>
      {jobs.length === 0 && <Text color={COLOR.muted}>Không có việc nặng nào trên máy.</Text>}
      {jobs.map(job =>
        drawItem(kit, COLOR.accent, job.command, [
          job.sessionId === sessionId ? `${job.who} (phiên này)` : job.who,
          ...(job.ramGiB === null ? [] : [`${figure(job.ramGiB)} GiB`]),
          clockOf((now?.sample.at ?? job.startedAt) - job.startedAt),
        ].join(' · ')),
      )}
      <Text weight="semibold">Hàng chờ</Text>
      {queue.length === 0 && <Text color={COLOR.muted} size="caption">Trống.</Text>}
      {queue.map(item => drawItem(kit, COLOR.warn, item.command, 'chờ đủ tài nguyên, sẽ nhắc Claude', <Button key={`guard-drop-${item.id}`} label="Bỏ" onPress={() => actions.drop(item)} />))}
    </Box>
  )
}

const drawLog = (kit: Kit, { history, kills }: PaneFacts): RenderElement => {
  const { ui: { Box, Text }, Svg } = kit
  const chips = [`Hôm nay: ${history.heavy} lệnh nặng`, `${history.blocked} lần chặn`, ...(kills === null ? [] : [`${kills} lần app bị tắt`])]

  return (
    <Box flexDirection="column" gap={1}>
      <Box gap={1} flexWrap="wrap">
        {chips.map(chip => <Box {...(Svg === undefined ? {} : { backgroundColor: COLOR.chip, paddingX: 1 })}><Text size="caption">{chip}</Text></Box>)}
      </Box>
      {history.lines.length === 0 && <Text color={COLOR.muted}>Chưa có lệnh nặng nào.</Text>}
      {history.lines.map(line => drawItem(kit, LINE_COLORS[line.kind], line.command, `${timeOf(line.at)} · ${line.kind === 'blocked' ? 'Chặn · ' : ''}${line.text}`))}
    </Box>
  )
}

const drawSettings = (kit: Kit, { settings, limits, machine }: PaneFacts, actions: PaneActions): RenderElement => {
  const { Box, Text, Button } = kit.ui
  const share = PROFILES[settings.profile]
  const rows: [string, string, string][] = [
    ['RAM trống để bắt đầu', `${share.start}%`, `${figure(limits.startGiB)} GiB`],
    ['RAM giữ lại', `${share.keep}%`, `${figure(limits.keepGiB)} GiB`],
    ['MemoryMax mỗi lệnh', `${share.memoryMax}%`, `${limits.memoryMaxGiB} GiB`],
    ['Số luồng', `${share.workers}%`, String(limits.workers)],
    ['Ngưỡng load', `${share.load}%`, String(limits.load)],
    ['VRAM tối đa', `${share.vram}%`, limits.vramGiB > 0 ? `${figure(limits.vramGiB)} GiB` : machine.hasGpu ? 'chưa đo' : 'bỏ qua'],
    ['Swap', '', 'không giới hạn'],
    ['Việc nặng cùng lúc', '', String(limits.heavyJobs)],
  ]

  return (
    <Box flexDirection="column" gap={1}>
      <Box gap={1}>
        {(['mine', 'safe'] as const).map(profile => (
          <Button key={`guard-profile-${profile}`} variant={profile === settings.profile ? 'primary' : 'secondary'} label={PROFILE_NAMES[profile]} onPress={() => actions.save({ profile })} />
        ))}
      </Box>
      {panel(kit, rows.map(([name, percent, value]) => (
        <Box justifyContent="space-between" gap={1}>
          <Text>{name}</Text>
          <Text weight="semibold" tabular><Text color={COLOR.muted} weight="regular">{percent}</Text>{percent === '' ? '' : '  '}{value}</Text>
        </Box>
      )))}
      {panel(kit, SWITCHES.map(([key, name]) => (
        <Box justifyContent="space-between" alignItems="center" gap={1}>
          <Text>{name}</Text>
          <Button key={`guard-switch-${key}`} variant={settings[key] ? 'primary' : 'secondary'} label={settings[key] ? 'Bật' : 'Tắt'} onPress={() => actions.save({ [key]: !settings[key] })} />
        </Box>
      )))}
      <Text color={COLOR.muted} size="caption">Lưu riêng trên máy này, dùng chung cho mọi phiên Claude.</Text>
    </Box>
  )
}

export const drawPane = (kit: Kit, isWidget: boolean, facts: PaneFacts, actions: PaneActions): RenderElement => {
  const { Box, Text, Button } = kit.ui
  const { limits, now, offUntil, settings, tab } = facts
  const mood = offUntil > 0 ? { color: COLOR.muted, icon: '○', title: 'Guard đang tạm tắt', sub: `đến ${timeOf(offUntil)}, chỉ trong phiên này` } : moodOf(now, limits)
  const status = (
    <Box flexDirection="column">
      <Text color={mood.color} size="heading" weight="semibold">{mood.icon} {mood.title}</Text>
      <Text color={COLOR.muted} size="caption">{mood.sub} · hồ sơ {PROFILE_NAMES[settings.profile]}</Text>
    </Box>
  )

  if (isWidget) {
    return (
      <Box flexDirection="column" gap="xs">
        {status}
        {now !== null && <Text tabular>RAM trống {figure(now.sample.freeGiB)} GiB · Load {figure(now.sample.load)} · {slotsOf(now.jobs.length, limits.heavyJobs)}</Text>}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap={1}>
      {status}
      {offUntil > 0 && <Button key="guard-on" variant="primary" label="Bật lại" onPress={actions.turnOn} />}
      <Box gap={1} flexWrap="wrap">
        {TABS.map(([name, label]) => <Button key={`guard-tab-${name}`} variant={name === tab ? 'primary' : 'secondary'} label={label} onPress={() => actions.pickTab(name)} />)}
      </Box>
      {tab === 'now' && drawNow(kit, facts, actions)}
      {tab === 'jobs' && drawJobs(kit, facts, actions)}
      {tab === 'log' && drawLog(kit, facts)}
      {tab === 'set' && drawSettings(kit, facts, actions)}
    </Box>
  )
}
