import type { Elements, RenderElement } from 'claude-code'

import type { MonitorDetail, MonitorLine, MonitorMenu } from '../types'

type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>
type Desktop = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button' | 'Svg' | 'Markdown'>
// The desktop's row has pictures; elsewhere a button shows its words.
export type Kit = { ui: Ui; desktop: Desktop | undefined }

// Colors that read on alan-theme's dark and light grounds, and on the app's own.
const LEVEL_COLORS = { ok: '#01a0c0', warn: '#fd971f', bad: '#f92672' }
const RESTORE_COLOR = '#01a0c0'
const CLEAN_COLOR = '#f0567f'
const GREY = '#8b8976'
const COLORS = { cpu: '#01a0c0', gpu: '#9b7bea', vram: '#9b7bea', swap: '#c99a2e' }

const icon = (paths: string, color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

// One picture for each figure, in place of its name.
const FIGURE_ICONS: Record<FigureName, string> = {
  // A memory stick on its pins.
  RAM: '<rect x="2.5" y="5.5" width="19" height="10" rx="1.5"/><path d="M7 15.5v3.5M12 15.5v3.5M17 15.5v3.5M7.5 9.5v2M12 9.5v2M16.5 9.5v2"/>',
  // A processor.
  CPU: '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9.5 2.5v3M14.5 2.5v3M9.5 18.5v3M14.5 18.5v3M2.5 9.5h3M2.5 14.5h3M18.5 9.5h3M18.5 14.5h3"/>',
  // A graphics card with its fan.
  GPU: '<path d="M3 4v16"/><path d="M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3"/><circle cx="13" cy="12" r="2.5"/><path d="M7 17v3"/>',
  // Layers of the card's memory.
  VRAM: '<path d="M12 3.5 3 8l9 4.5L21 8z"/><path d="M3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5"/>',
  // Out to the disk and back.
  Swap: '<path d="M4 8.5h15M15.5 5l3.5 3.5-3.5 3.5"/><path d="M20 15.5H5M8.5 12 5 15.5 8.5 19"/>',
}
const MORE = '<circle cx="12" cy="5" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="12" cy="19" r=".9"/>'
const CLOSE = '<path d="M6 6l12 12M18 6 6 18"/>'
// A clock whose hand turns back.
const RESTORE = '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.3"/><path d="M3.5 3.5v4.8h4.8"/><path d="M12 7.8V12l2.8 1.8"/>'
// A broom, for old sessions swept away.
const CLEAN = '<path d="M19.5 4.5 13 11"/><path d="M10.2 8.7l5.1 5.1"/><path d="M10.2 8.7C7.5 9.3 5 11 3.5 13.5l7 7c2.5-1.5 4.2-4 4.8-6.7"/><path d="M7 17l2-2"/>'

type FigureName = 'RAM' | 'CPU' | 'GPU' | 'VRAM' | 'Swap'
type Figure = [FigureName, string]

export const sizeOf = (mib: number) => (mib < 1000 ? `${Math.round(mib)} MB` : `${(mib / 1024).toFixed(1)} GB`)

/** The figures of the row; one that is zero is left out. */
export const figuresOf = (line: MonitorLine | null): Figure[] =>
  line === null
    ? []
    : ([
        ['RAM', line.ramMiB, sizeOf(line.ramMiB)],
        ['CPU', line.cpu, `${line.cpu}%`],
        ['GPU', line.gpu, `${line.gpu}%`],
        ['VRAM', line.vramMiB, sizeOf(line.vramMiB)],
        ['Swap', line.swapMiB, sizeOf(line.swapMiB)],
      ] as const).flatMap(([name, amount, text]): Figure[] => (amount > 0 ? [[name, text]] : []))

export type BarActions = {
  toggle: () => unknown
  // Opens or closes the menu, or asks before cleaning.
  show: (menu: MonitorMenu) => unknown
  restore: () => unknown
  clean: () => unknown
}

export function drawBar(kit: Kit, line: MonitorLine | null, menu: MonitorMenu, actions: BarActions): RenderElement {
  const figures = figuresOf(line)

  return kit.desktop === undefined
    ? drawTextBar(kit.ui, figures, menu, actions)
    : drawDesktopBar(kit.desktop, line?.level ?? 'ok', figures, menu, actions)
}

const drawTextBar = ({ Box, Text, Button }: Ui, figures: Figure[], menu: MonitorMenu, actions: BarActions) => (
  <Box justifyContent="flex-end" alignItems="center" gap="sm">
    {menu === 'closed' && (
      <Button
        key="monitor"
        plain
        label={figures.length === 0 ? 'Tài nguyên' : figures.map(pair => pair.join(' ')).join(' · ')}
        onPress={() => void actions.toggle()}
      />
    )}
    {menu === 'open' && <Button key="restore" label="Khôi phục session" onPress={() => void actions.restore()} />}
    {menu === 'open' && <Button key="clean" label="Dọn session cũ" onPress={() => void actions.show('ask')} />}
    {menu === 'ask' && <Text color={LEVEL_COLORS.bad}>Xóa vĩnh viễn session cũ?</Text>}
    {menu === 'ask' && <Button key="clean-yes" label="Xóa" onPress={() => void actions.clean()} />}
    <Button
      key="menu"
      dimColor
      label={menu === 'closed' ? '⋮' : menu === 'open' ? 'Đóng' : 'Thôi'}
      onPress={() => void actions.show(menu === 'closed' ? 'open' : 'closed')}
    />
  </Box>
)

// The desktop app shows an arrow over every button and a hand over links alone. So a
// link lies over each button: a clear picture, cut to the button's size. A plain click
// on it is a press; one with ctrl or the middle button opens this page, as links do.
const PAGE = 'https://github.com/AlanNguyen149/agent-plugins#session-monitor'
const CLEAR = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%222000%22%20height=%222000%22/%3E'

function drawDesktopBar(
  { Box, Text, Button, Svg, Markdown }: Desktop,
  level: MonitorLine['level'],
  figures: Figure[],
  menu: MonitorMenu,
  actions: BarActions,
) {
  // The app gives the band 40 px at least, and 14 px of padding above and below a line,
  // so 48 for one line. The cluster, 26 px high, counts as 12 to give the 40, and stays
  // centered. The margin is on the cluster since the app drops one on the row itself.
  const height = 1.2
  const picture = (paths: string, color: string) => <Svg source={icon(paths, color)} alt="" width={16} height={16} />
  // A part of the cluster that lights up under the pointer and is pressed as one.
  const part = (key: string, label: string, color: string, onPress: () => unknown, children: RenderElement[]) => (
    <Box flexShrink={0}>
      <Button key={key} plain label={label} onPress={() => void onPress()}>
        <Box
          borderStyle="round"
          borderColor={`${color}00`}
          hover={{ scope: `alan-${key}`, backgroundColor: `${color}33`, borderColor: `${color}66` }}
          alignItems="center"
          gap={1.4}
          height={height}
          paddingX={1}
          paddingY={0}
        >
          {children}
        </Box>
      </Button>
      {/* The app counts a Box into a hover group only if the hover changes it, if to nothing seen. */}
      <Box position="absolute" top={0} left={0} right={0} height={height} overflow="hidden" hover={{ scope: `alan-${key}`, backgroundColor: `${color}00` }}>
        {/* Larger than the cut, which leaves out the line the app draws around a picture. */}
        <Box position="absolute" top={-0.4} left={-1} right={-1} flexDirection="column">
          <Markdown key={`${key}-link`} text={`[![${label}](${CLEAR})](${PAGE})`} onLinkPress={() => void onPress()} />
        </Box>
      </Box>
    </Box>
  )
  const item = (key: string, label: string, paths: string, color: string, onPress: () => unknown) =>
    part(key, label, color, onPress, [
      <Box alignItems="center" gap={0.7}>{picture(paths, color)}<Text size="caption">{label}</Text></Box>,
    ])
  const words = figures.map(pair => pair.join(' ')).join(', ')
  const colorOf = (name: FigureName) => (name === 'RAM' ? LEVEL_COLORS[level] : name === 'CPU' ? COLORS.cpu : name === 'Swap' ? COLORS.swap : COLORS.gpu)

  return (
    <Box justifyContent="flex-end" alignItems="center">
      {/* The band is a grey strip across the chat. This name is the color around it, in both
          modes and in alan-theme's wallpaper, so the strip goes and the cluster stands alone. */}
      <Box position="absolute" top={-0.7} bottom={-0.7} left={-2} right={-2} backgroundColor="userMessageBackground" />
      <Box marginY={-0.7} marginRight={-0.5} flexShrink={0} alignItems="center" borderStyle="round" borderColor={`${GREY}59`} backgroundColor={`${GREY}1f`} paddingX={0} paddingY={0}>
        {/* The app places a Box that holds a placed one, and only so does this lie over the color. */}
        <Box position="absolute" top={0} left={0} width={0} height={0} />
        {menu === 'closed' &&
          part('monitor', `${words || 'Tài nguyên'}. Mở hoặc đóng chi tiết`, GREY, actions.toggle, figures.length === 0
            ? [picture(FIGURE_ICONS.CPU, COLORS.cpu)]
            : figures.map(([name, text]) => (
                <Box alignItems="center" gap={0.6}>
                  {picture(FIGURE_ICONS[name], colorOf(name))}
                  <Text size="caption" tabular>{text}</Text>
                </Box>
              )))}
        {menu === 'open' && item('restore', 'Khôi phục session', RESTORE, RESTORE_COLOR, actions.restore)}
        {menu === 'open' && item('clean', 'Dọn session cũ', CLEAN, CLEAN_COLOR, () => actions.show('ask'))}
        {menu === 'ask' && <Box paddingLeft={1}><Text size="caption" color={LEVEL_COLORS.bad}>Xóa vĩnh viễn session cũ?</Text></Box>}
        {menu === 'ask' && item('clean-yes', 'Xóa', CLEAN, CLEAN_COLOR, actions.clean)}
        {part('menu', menu === 'closed' ? 'Khôi phục hoặc dọn session' : 'Đóng', GREY, () => actions.show(menu === 'closed' ? 'open' : 'closed'), [
          picture(menu === 'closed' ? MORE : CLOSE, GREY),
        ])}
      </Box>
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

export function drawDetail(ui: Ui, isTerminal: boolean, detail: MonitorDetail | 'failed' | null): RenderElement {
  const { Box, Text } = ui

  if (detail === null) {
    return <Text dimColor>Đang đo...</Text>
  }
  if (detail === 'failed') {
    return <Text dimColor>Không đo được trên máy này.</Text>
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
        {((hasGpu && detail.hasSessionGpu) || (totals.swapMiB > 0 && detail.hasSessionSwap)) && (
          <Box gap={isTerminal ? 1 : 'xs'}>
            {hasGpu && detail.hasSessionGpu && tile('GPU', isOnGpu ? `${session.gpu}%` : UNUSED, `VRAM ${sizeOf(session.vramMiB)}`)}
            {totals.swapMiB > 0 && detail.hasSessionSwap && tile('Swap', session.swapMiB > 0 ? sizeOf(session.swapMiB) : UNUSED, `${finePercent(session.swapMiB / totals.swapMiB)} swap của máy`)}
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
