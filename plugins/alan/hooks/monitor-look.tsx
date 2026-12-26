import type { Elements, RenderElement } from 'claude-code'

import type { MonitorDetail, MonitorLine } from '../types'

type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>
// `Svg` is there on the desktop alone; elsewhere a button shows its words.
export type Kit = { ui: Ui; Svg: Elements['desktop']['Svg'] | undefined }

// Colors that read on alan-theme's dark and light grounds, and on the app's own.
const LEVEL_COLORS = { ok: '#01a0c0', warn: '#fd971f', bad: '#f92672' }
const RESTORE_COLOR = '#01a0c0'
const CLEAN_COLOR = '#f0567f'
const COLORS = { cpu: '#01a0c0', gpu: '#9b7bea', vram: '#9b7bea', swap: '#c99a2e' }

const icon = (paths: string, color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

const CHIP = '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9.5 2.5v3M14.5 2.5v3M9.5 18.5v3M14.5 18.5v3M2.5 9.5h3M2.5 14.5h3M18.5 9.5h3M18.5 14.5h3"/>'
// A clock whose hand turns back.
const RESTORE = '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.3"/><path d="M3.5 3.5v4.8h4.8"/><path d="M12 7.8V12l2.8 1.8"/>'
// A broom, for old sessions swept away.
const CLEAN = '<path d="M19.5 4.5 13 11"/><path d="M10.2 8.7l5.1 5.1"/><path d="M10.2 8.7C7.5 9.3 5 11 3.5 13.5l7 7c2.5-1.5 4.2-4 4.8-6.7"/><path d="M7 17l2-2"/>'

export const sizeOf = (mib: number) => (mib < 1000 ? `${Math.round(mib)} MB` : `${(mib / 1024).toFixed(1)} GB`)

/** The figures of the row; one that is zero is left out. */
export const figuresOf = (line: MonitorLine | null): [string, string][] =>
  line === null
    ? []
    : ([
        ['RAM', line.ramMiB, sizeOf(line.ramMiB)],
        ['CPU', line.cpu, `${line.cpu}%`],
        ['GPU', line.gpu, `${line.gpu}%`],
        ['VRAM', line.vramMiB, sizeOf(line.vramMiB)],
        ['Swap', line.swapMiB, sizeOf(line.swapMiB)],
      ] as const).flatMap(([name, amount, text]): [string, string][] => (amount > 0 ? [[name, text]] : []))

export type BarActions = {
  toggle: () => unknown
  restore: () => unknown
  askClean: () => unknown
  clean: () => unknown
  keep: () => unknown
}

export function drawBar(kit: Kit, line: MonitorLine | null, isAsking: boolean, actions: BarActions): RenderElement {
  const figures = figuresOf(line)

  return kit.Svg === undefined
    ? drawTextBar(kit.ui, figures, isAsking, actions)
    : drawDesktopBar(kit.ui, kit.Svg, line?.level ?? 'ok', figures, isAsking, actions)
}

const drawTextBar = ({ Box, Text, Button }: Ui, figures: [string, string][], isAsking: boolean, actions: BarActions) => (
  <Box justifyContent="space-between" alignItems="center" gap="sm">
    <Button
      key="monitor"
      plain
      label={figures.length === 0 ? 'Tài nguyên' : figures.map(pair => pair.join(' ')).join(' · ')}
      onPress={() => void actions.toggle()}
    />
    {isAsking ? (
      <Box alignItems="center" gap="sm">
        <Text color={LEVEL_COLORS.bad}>Xóa vĩnh viễn session cũ?</Text>
        <Button key="clean-yes" label="Xóa" onPress={() => void actions.clean()} />
        <Button key="clean-no" dimColor label="Thôi" onPress={() => void actions.keep()} />
      </Box>
    ) : (
      <Box alignItems="center" gap="sm">
        <Button key="restore" dimColor label="Khôi phục session" onPress={() => void actions.restore()} />
        <Button key="clean" dimColor label="Dọn session cũ" onPress={() => void actions.askClean()} />
      </Box>
    )}
  </Box>
)

function drawDesktopBar(
  { Box, Text, Button }: Ui,
  Svg: Elements['desktop']['Svg'],
  level: MonitorLine['level'],
  figures: [string, string][],
  isAsking: boolean,
  actions: BarActions,
) {
  // The app pads one line of the band up to 48 px, and drops a margin of the row itself.
  // Half a line off each side of every part gives 28 px, with the parts still centered.
  const slim = { marginY: -1 } as const
  // A small tinted tile that lights up, with its words beside it, under the pointer.
  const tile = (key: string, label: string, color: string, drawing: RenderElement, onPress: () => unknown) => (
    <Box {...slim} flexShrink={0}>
      <Button key={key} plain label={label} onPress={() => void onPress()}>
        <Box
          borderStyle="single"
          borderColor={`${color}59`}
          backgroundColor={`${color}1f`}
          hover={{ scope: `alan-${key}`, backgroundColor: `${color}47`, borderColor: color }}
          paddingX={0.8}
          paddingY={0}
          height={1}
          alignItems="center"
          justifyContent="center"
        >
          {drawing}
        </Box>
      </Button>
    </Box>
  )
  const picture = (paths: string, color: string, label: string) => <Svg source={icon(paths, color)} alt={label} width={14} height={14} />
  const hint = (key: string, text: string) => (
    <Box {...slim} display="none" hover={{ scope: `alan-${key}`, display: 'flex' }}>
      <Text size="caption" dimColor>{text}</Text>
    </Box>
  )
  const words = figures.map(pair => pair.join(' ')).join(', ')

  return (
    <Box alignItems="center" gap={1}>
      <Box {...slim} flexGrow={1} flexShrink={1} flexDirection="column">
        <Button key="monitor" plain label={`${words || 'Tài nguyên'}. Mở hoặc đóng chi tiết`} onPress={() => void actions.toggle()}>
          <Box alignItems="center" gap={1.5} height={1} overflow="hidden">
            <Svg source={icon(CHIP, LEVEL_COLORS[level])} alt="" width={14} height={14} />
            {figures.length === 0 && <Text size="caption" dimColor>Tài nguyên</Text>}
            {figures.map(([name, text]) => (
              <Text size="caption" tabular wrap="truncate-end">
                <Text dimColor>{name}</Text> {text}
              </Text>
            ))}
          </Box>
        </Button>
      </Box>
      {isAsking && <Box {...slim} flexShrink={0}><Text size="caption" color={LEVEL_COLORS.bad}>Xóa vĩnh viễn session cũ?</Text></Box>}
      {isAsking && tile('clean-yes', 'Xóa', LEVEL_COLORS.bad, <Text size="caption" color={LEVEL_COLORS.bad}>Xóa</Text>, actions.clean)}
      {isAsking && tile('clean-no', 'Thôi', '#8b8976', <Text size="caption">Thôi</Text>, actions.keep)}
      {!isAsking && hint('restore', 'Khôi phục session')}
      {!isAsking && hint('clean', 'Dọn session cũ')}
      {!isAsking && tile('restore', 'Khôi phục session', RESTORE_COLOR, picture(RESTORE, RESTORE_COLOR, 'Khôi phục session'), actions.restore)}
      {!isAsking && tile('clean', 'Dọn session cũ', CLEAN_COLOR, picture(CLEAN, CLEAN_COLOR, 'Dọn session cũ'), actions.askClean)}
    </Box>
  )
}

const percent = (share: number): `${number}%` => `${Math.round(Math.max(0, Math.min(1, share || 0)) * 100)}%`

const gauge = ({ Box, Text }: Ui, isTerminal: boolean, name: string, value: string, share: number, color: string) => (
  <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
    <Box justifyContent="space-between" gap={1}>
      <Text>{name}</Text>
      <Text tabular dimColor>{value}</Text>
    </Box>
    <Box height={isTerminal ? 1 : 0.3} backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}>
      <Box width={percent(share)} height={isTerminal ? 1 : 0.3} backgroundColor={color} />
    </Box>
  </Box>
)

export function drawDetail(ui: Ui, isTerminal: boolean, detail: MonitorDetail | null): RenderElement {
  const { Box, Text } = ui

  if (detail === null) {
    return <Text dimColor>Đang đo...</Text>
  }
  const { session, machine, totals, processes } = detail
  const hidden = detail.processCount - processes.length
  // The same rows for both, in the same order, so the two are read side by side. A
  // machine without an NVIDIA GPU or without swap has no row for it.
  const gauges = (use: MonitorDetail['machine'], ramColor: string) => {
    const size = (mib: number, total: number) => `${sizeOf(mib)} / ${sizeOf(total)}`

    return (
      <Box flexDirection="column" gap={isTerminal ? 0 : 'sm'}>
        {gauge(ui, isTerminal, 'CPU', use.cpu === null ? 'Đang đo...' : `${use.cpu}%`, (use.cpu ?? 0) / 100, COLORS.cpu)}
        {gauge(ui, isTerminal, 'RAM', size(use.ramMiB, totals.ramMiB), use.ramMiB / totals.ramMiB, ramColor)}
        {totals.vramMiB > 0 && gauge(ui, isTerminal, 'GPU', `${use.gpu}%`, use.gpu / 100, COLORS.gpu)}
        {totals.vramMiB > 0 && gauge(ui, isTerminal, 'VRAM', size(use.vramMiB, totals.vramMiB), use.vramMiB / totals.vramMiB, COLORS.vram)}
        {totals.swapMiB > 0 && gauge(ui, isTerminal, 'Swap', size(use.swapMiB, totals.swapMiB), use.swapMiB / totals.swapMiB, COLORS.swap)}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap={1}>
      <Text weight="semibold">Session này</Text>
      {gauges(session, LEVEL_COLORS[levelOf(session.ramMiB, totals.ramMiB)])}
      <Text weight="semibold">Cả máy</Text>
      {gauges(machine, LEVEL_COLORS.ok)}
      <Text weight="semibold">Tiến trình của session</Text>
      <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
        {processes.map(one => (
          <Box justifyContent="space-between" gap={1}>
            <Box flexShrink={1}><Text size="caption" wrap="truncate-end">{one.label}</Text></Box>
            <Box flexShrink={0}><Text size="caption" tabular dimColor>{`${sizeOf(one.ramMiB)} · ${one.cpu}%`}</Text></Box>
          </Box>
        ))}
        {hidden > 0 && <Text size="caption" dimColor>{`và ${hidden} tiến trình nhỏ hơn`}</Text>}
      </Box>
    </Box>
  )
}

/** One session past 15% of the machine's RAM is worth a look, past 30% worth an action. */
export const levelOf = (ramMiB: number, machineMiB: number): MonitorLine['level'] => {
  const share = machineMiB > 0 ? ramMiB / machineMiB : 0

  return share >= 0.3 ? 'bad' : share >= 0.15 ? 'warn' : 'ok'
}
