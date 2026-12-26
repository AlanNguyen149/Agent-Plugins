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
  // The app gives the band 40 px at least, and 14 px of padding above and below a line,
  // so 48 for one line. Parts 24 px high that count as 12 give the 40, and stay centered.
  // The margin is on the parts since the app drops one on the row itself.
  const height = 1.2
  const slim = { marginY: -0.6 } as const
  // A small tinted tile that lights up, with its words beside it, under the pointer.
  const tile = (key: string, label: string, color: string, drawing: RenderElement, onPress: () => unknown) => (
    <Box {...slim} flexShrink={0}>
      <Button key={key} plain label={label} onPress={() => void onPress()}>
        <Box
          borderStyle="round"
          borderColor={`${color}59`}
          backgroundColor={`${color}1f`}
          hover={{ scope: `alan-${key}`, backgroundColor: `${color}47`, borderColor: color }}
          paddingX={1}
          paddingY={0}
          height={height}
          alignItems="center"
          justifyContent="center"
        >
          {drawing}
        </Box>
      </Button>
    </Box>
  )
  const picture = (paths: string, color: string, label: string) => <Svg source={icon(paths, color)} alt={label} width={16} height={16} />
  const hint = (key: string, text: string) => (
    <Box {...slim} display="none" hover={{ scope: `alan-${key}`, display: 'flex' }}>
      <Text size="caption" dimColor>{text}</Text>
    </Box>
  )
  const words = figures.map(pair => pair.join(' ')).join(', ')

  return (
    <Box alignItems="center" gap={1} marginRight={-0.5}>
      {/* Its light under the pointer reaches past the figures, into the band's own padding. */}
      <Box {...slim} marginLeft={-1} flexGrow={1} flexShrink={1} flexDirection="column">
        <Button key="monitor" plain label={`${words || 'Tài nguyên'}. Mở hoặc đóng chi tiết`} onPress={() => void actions.toggle()}>
          <Box alignItems="center" gap={1.5} height={height} paddingX={1} overflow="hidden">
            <Svg source={icon(CHIP, LEVEL_COLORS[level])} alt="" width={16} height={16} />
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
// `0.5%`: most sessions are under one percent of something.
const finePercent = (share: number) => {
  const amount = Math.max(0, share || 0) * 100

  return `${amount > 0 && amount < 10 ? amount.toFixed(1) : Math.round(amount)}%`
}

const UNUSED = 'Không dùng'
const CARD = { borderStyle: 'round', borderColor: '#8b897640', backgroundColor: '#8b897614', paddingX: 'md', paddingY: 'sm' } as const

export function drawDetail(ui: Ui, isTerminal: boolean, detail: MonitorDetail | null): RenderElement {
  const { Box, Text } = ui

  if (detail === null) {
    return <Text dimColor>Đang đo...</Text>
  }
  const { session, machine, totals, processes } = detail
  const hidden = detail.processCount - processes.length
  const hasGpu = totals.vramMiB > 0
  const isOnGpu = session.gpu > 0 || session.vramMiB > 0
  const card = isTerminal ? {} : CARD

  const heading = (title: string) => <Text size="footnote" weight="semibold" dimColor>{title}</Text>
  // The session's own figures: the number first, as an empty bar would say nothing.
  const tile = (name: string, value: string, note: string) => (
    <Box {...card} width="50%" flexDirection="column">
      <Text size="caption" dimColor>{name}</Text>
      <Text size={value === UNUSED ? 'body' : 'heading'} weight={value === UNUSED ? 'regular' : 'semibold'} dimColor={value === UNUSED} tabular>{value}</Text>
      <Text size="caption" dimColor>{note}</Text>
    </Box>
  )
  // The machine's: one line each, so the bars start and end together.
  const meter = (name: string, share: number, value: string, color: string) => (
    <Box alignItems="center" gap={1}>
      <Box width={6} flexShrink={0}><Text size="caption">{name}</Text></Box>
      {isTerminal ? (
        <Box flexGrow={1} height={1} backgroundColor="userMessageBackground">
          <Box width={percent(share)} height={1} backgroundColor={color} />
        </Box>
      ) : (
        // A border of the fill's own color is what rounds a Box.
        <Box flexGrow={1} height={0.4} borderStyle="round" borderColor="#8b897633" backgroundColor="#8b897633" paddingX={0} paddingY={0} overflow="hidden">
          {percent(share) !== '0%' && <Box width={percent(share)} borderStyle="round" borderColor={color} backgroundColor={color} paddingX={0} paddingY={0} />}
        </Box>
      )}
      <Box width={16} flexShrink={0} justifyContent="flex-end"><Text size="caption" tabular dimColor>{value}</Text></Box>
    </Box>
  )
  const size = (mib: number, total: number) => `${sizeOf(mib)} / ${sizeOf(total)}`

  return (
    <Box flexDirection="column" gap={isTerminal ? 1 : 'md'}>
      <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
        {heading('Session này')}
        <Box gap={isTerminal ? 1 : 'xs'}>
          {tile('RAM', sizeOf(session.ramMiB), `${finePercent(session.ramMiB / totals.ramMiB)} RAM của máy`)}
          {tile('CPU', `${session.cpu ?? 0}%`, 'tính trên mọi nhân')}
        </Box>
        {(hasGpu || totals.swapMiB > 0) && (
          <Box gap={isTerminal ? 1 : 'xs'}>
            {hasGpu && tile('GPU', isOnGpu ? `${session.gpu}%` : UNUSED, `VRAM ${sizeOf(session.vramMiB)}`)}
            {totals.swapMiB > 0 && tile('Swap', session.swapMiB > 0 ? sizeOf(session.swapMiB) : UNUSED, `${finePercent(session.swapMiB / totals.swapMiB)} swap của máy`)}
          </Box>
        )}
      </Box>
      <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
        {heading('Cả máy')}
        <Box {...card} flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
          {meter('CPU', (machine.cpu ?? 0) / 100, machine.cpu === null ? 'Đang đo...' : `${machine.cpu}%`, COLORS.cpu)}
          {meter('RAM', machine.ramMiB / totals.ramMiB, size(machine.ramMiB, totals.ramMiB), COLORS.cpu)}
          {hasGpu && meter('GPU', machine.gpu / 100, `${machine.gpu}%`, COLORS.gpu)}
          {hasGpu && meter('VRAM', machine.vramMiB / totals.vramMiB, size(machine.vramMiB, totals.vramMiB), COLORS.vram)}
          {totals.swapMiB > 0 && meter('Swap', machine.swapMiB / totals.swapMiB, size(machine.swapMiB, totals.swapMiB), COLORS.swap)}
        </Box>
      </Box>
      {/* With Claude alone, the list would only repeat the tiles. */}
      {processes.length > 1 && (
        <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
          {heading('Tiến trình của session')}
          <Box {...card} flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
            {processes.map(one => (
              <Box gap={1}>
                <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="caption" wrap="truncate-end">{one.label}</Text></Box>
                <Box width={8} flexShrink={0} justifyContent="flex-end"><Text size="caption" tabular>{sizeOf(one.ramMiB)}</Text></Box>
                <Box width={5} flexShrink={0} justifyContent="flex-end"><Text size="caption" tabular dimColor>{`${one.cpu}%`}</Text></Box>
              </Box>
            ))}
            {hidden > 0 && <Text size="caption" dimColor>{`và ${hidden} tiến trình nhỏ hơn`}</Text>}
          </Box>
        </Box>
      )}
    </Box>
  )
}

/** One session past 15% of the machine's RAM is worth a look, past 30% worth an action. */
export const levelOf = (ramMiB: number, machineMiB: number): MonitorLine['level'] => {
  const share = machineMiB > 0 ? ramMiB / machineMiB : 0

  return share >= 0.3 ? 'bad' : share >= 0.15 ? 'warn' : 'ok'
}
