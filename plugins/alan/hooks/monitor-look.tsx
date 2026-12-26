import type { Elements, RenderElement } from 'claude-code'

import type { MonitorDetail, MonitorGpu, MonitorLine } from '../types'

type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>
// `Svg` is there on the desktop alone; elsewhere a button shows its words.
export type Kit = { ui: Ui; Svg: Elements['desktop']['Svg'] | undefined }

// A grey that reads on alan-theme's dark and light grounds, and on the app's own.
const ICON = '#8b8976'
const LEVEL_COLORS = { ok: '#01a0c0', warn: '#fd971f', bad: '#f92672' }

const icon = (paths: string, color = ICON) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

const CHIP = '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'
const RESTORE = '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'
const CLEAN = '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6"/>'

export const sizeOf = (mib: number) => (mib < 1000 ? `${Math.round(mib)} MB` : `${(mib / 1024).toFixed(1)} GB`)

export type BarActions = {
  toggle: () => unknown
  restore: () => unknown
  askClean: () => unknown
  clean: () => unknown
  keep: () => unknown
}

export function drawBar({ ui, Svg }: Kit, line: MonitorLine | null, isAsking: boolean, actions: BarActions): RenderElement {
  const { Box, Text, Button } = ui
  const figures = line === null ? 'Tài nguyên' : `RAM ${sizeOf(line.ramMiB)} · CPU ${line.cpu}%`
  const iconButton = (key: string, label: string, paths: string, onPress: () => unknown) =>
    Svg === undefined ? (
      <Button key={key} dimColor label={label} onPress={() => void onPress()} />
    ) : (
      <Button key={key} plain label={label} onPress={() => void onPress()}>
        <Svg source={icon(paths)} alt={label} width={16} height={16} />
      </Button>
    )
  // The words of an icon, shown beside the icons while the pointer is on it.
  const hint = (scope: string, text: string) => (
    <Box display="none" hover={{ scope, display: 'flex' }}>
      <Text size="caption" dimColor>{text}</Text>
    </Box>
  )

  return (
    <Box justifyContent="space-between" alignItems="center" gap="sm">
      {Svg === undefined ? (
        <Button key="monitor" plain label={figures} onPress={() => void actions.toggle()} />
      ) : (
        <Button key="monitor" plain label={`${figures}. Mở chi tiết`} onPress={() => void actions.toggle()}>
          <Box alignItems="center" gap="xs">
            <Svg source={icon(CHIP, LEVEL_COLORS[line?.level ?? 'ok'])} alt="" width={14} height={14} />
            <Text size="caption" tabular>{figures}</Text>
          </Box>
        </Button>
      )}
      {isAsking ? (
        <Box alignItems="center" gap="sm">
          <Text size="caption" color={LEVEL_COLORS.bad}>Xóa vĩnh viễn session cũ?</Text>
          <Button key="clean-yes" label="Xóa" onPress={() => void actions.clean()} />
          <Button key="clean-no" dimColor label="Thôi" onPress={() => void actions.keep()} />
        </Box>
      ) : (
        <Box alignItems="center" gap="sm">
          {Svg !== undefined && hint('alan-restore', 'Khôi phục session')}
          {Svg !== undefined && hint('alan-clean', 'Dọn session cũ')}
          <Box hover={{ scope: 'alan-restore' }}>{iconButton('restore', 'Khôi phục session', RESTORE, actions.restore)}</Box>
          <Box hover={{ scope: 'alan-clean' }}>{iconButton('clean', 'Dọn session cũ', CLEAN, actions.askClean)}</Box>
        </Box>
      )}
    </Box>
  )
}

const percent = (share: number): `${number}%` => `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`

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

const gpuText = (gpu: MonitorGpu | null) => {
  if (gpu === null) {
    return 'Chỉ đo khi bạn bấm'
  }
  if (gpu.kind === 'measuring') {
    return 'Đang đo...'
  }

  return gpu.kind === 'failed'
    ? 'Không đọc được GPU NVIDIA'
    : `Session ${sizeOf(gpu.sessionMiB)} · cả máy ${sizeOf(gpu.usedMiB)} / ${sizeOf(gpu.totalMiB)}`
}

export function drawDetail(
  ui: Ui,
  isTerminal: boolean,
  detail: MonitorDetail | null,
  gpu: MonitorGpu | null,
  measureGpu: () => unknown,
): RenderElement {
  const { Box, Text, Button } = ui

  if (detail === null) {
    return <Text dimColor>Đang đo...</Text>
  }
  const { machine } = detail
  const usedMiB = machine.ramMiB - machine.freeMiB
  const hidden = detail.processCount - detail.processes.length

  return (
    <Box flexDirection="column" gap={1}>
      <Text weight="semibold">Session này</Text>
      {gauge(ui, isTerminal, 'RAM', `${sizeOf(detail.ramMiB)} (${percent(detail.ramMiB / machine.ramMiB)} máy)`, detail.ramMiB / machine.ramMiB, LEVEL_COLORS[levelOf(detail.ramMiB, machine.ramMiB)])}
      {gauge(ui, isTerminal, 'CPU', `${detail.cpu}% máy`, detail.cpu / 100, LEVEL_COLORS.ok)}
      <Box flexDirection="column" gap={isTerminal ? 0 : 'xs'}>
        {detail.processes.map(one => (
          <Box justifyContent="space-between" gap={1}>
            <Box flexShrink={1}><Text size="caption" wrap="truncate-end">{one.label}</Text></Box>
            <Box flexShrink={0}><Text size="caption" tabular dimColor>{`${sizeOf(one.ramMiB)} · ${one.cpu}%`}</Text></Box>
          </Box>
        ))}
        {hidden > 0 && <Text size="caption" dimColor>{`và ${hidden} tiến trình nhỏ hơn`}</Text>}
      </Box>
      <Text weight="semibold">Cả máy</Text>
      {gauge(ui, isTerminal, 'RAM', `trống ${sizeOf(machine.freeMiB)} / ${sizeOf(machine.ramMiB)}`, usedMiB / machine.ramMiB, LEVEL_COLORS.ok)}
      {machine.swapMiB > 0 && gauge(ui, isTerminal, 'Swap', `${sizeOf(machine.swapUsedMiB)} / ${sizeOf(machine.swapMiB)}`, machine.swapUsedMiB / machine.swapMiB, LEVEL_COLORS.ok)}
      <Box justifyContent="space-between" alignItems="center" gap={1}>
        <Box flexDirection="column" flexShrink={1}>
          <Text>GPU</Text>
          <Text size="caption" dimColor>{gpuText(gpu)}</Text>
        </Box>
        <Button key="gpu" dimColor label="Đo GPU" onPress={() => void measureGpu()} />
      </Box>
    </Box>
  )
}

/** One session past 15% of the machine's RAM is worth a look, past 30% worth an action. */
export const levelOf = (ramMiB: number, machineMiB: number): MonitorLine['level'] => {
  const share = machineMiB > 0 ? ramMiB / machineMiB : 0

  return share >= 0.3 ? 'bad' : share >= 0.15 ? 'warn' : 'ok'
}
