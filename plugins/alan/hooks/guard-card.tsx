// Resource Guard: what it shows beside the chat's own text: the card under a heavy
// command's row, and the band above the prompt.

import type { Elements, RenderElement } from 'claude-code'

import type { GuardCard, GuardMachine, GuardNow } from '../types'
import { figure, ramOf } from './guard-decide.js'
import type { Limits } from './guard-limits.js'
import { barOf, CAUSE_TITLES, clockOf, COLOR, moodOf, percentOf, slotsOf, timeOf } from './guard-look.js'
import { canOfferLighter, durationOf } from './guard-run.js'

export type Ui = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button'>
export type CardAnswer = 'queued' | 'lighter' | 'allowed' | 'none'

const LOOKS: Record<GuardCard['status'], { color: string; icon: string }> = {
  run: { color: COLOR.accent, icon: '▶' },
  near: { color: COLOR.warn, icon: '!' },
  blocked: { color: COLOR.bad, icon: '×' },
  done: { color: COLOR.ok, icon: '✓' },
  failed: { color: COLOR.warn, icon: '!' },
}

const titleOf = (card: GuardCard): string =>
  ({
    run: 'Đủ tài nguyên, đang chạy',
    near: 'Vẫn chạy, nhưng đang sát ngưỡng',
    blocked: `Guard đã chặn: ${card.causes.map(cause => CAUSE_TITLES[cause]).join(', ')}`,
    done: 'Chạy xong',
    failed: 'Kết thúc có lỗi',
  })[card.status]

const tagOf = (card: GuardCard): string =>
  card.status === 'blocked' ? 'chưa chạy' : card.status === 'run' || card.status === 'near' ? clockOf(card.elapsedMs) : durationOf(card.elapsedMs)

const adviceOf = (card: GuardCard, limits: Limits): string => {
  if (card.answer === 'queued') {
    return 'Đang chờ. Khi đủ tài nguyên, guard sẽ nhắc Claude chạy lại.'
  }
  if (card.answer === 'woken') {
    return 'Đã đủ tài nguyên, đã nhắc Claude chạy lại.'
  }
  if (card.answer === 'lighter') {
    return 'Đã nhờ Claude chạy một bản nhẹ hơn.'
  }
  if (card.answer === 'allowed') {
    return 'Bạn đã cho lệnh này chạy một lần.'
  }
  const missing = card.causes.includes('ram') ? `Thiếu ${figure(Math.max(0.1, limits.startGiB - card.sample.freeGiB))} GiB. ` : ''

  return `${missing}Đợi việc đang chạy xong${canOfferLighter(card) ? ', hoặc chạy bản nhẹ hơn' : ''}.`
}

// `id` keeps the buttons of two cards in one drawing apart.
export const drawCard = (ui: Ui, isTerminal: boolean, id: string, card: GuardCard, limits: Limits, onAnswer: (answer: CardAnswer) => unknown): RenderElement => {
  const { Box, Text, Button } = ui
  const { color, icon } = LOOKS[card.status]
  const { sample } = card
  const isOver = card.status === 'done' || card.status === 'failed'
  const facts: [string, boolean][] = [
    [`RAM trống ${figure(sample.freeGiB)} / ${figure(limits.startGiB)} GiB`, card.causes.includes('ram')],
    [`Load ${figure(sample.load)} / ${limits.load}`, card.causes.includes('load')],
    ...(sample.vramUsedGiB === null ? [] : [[`VRAM ${figure(sample.vramUsedGiB)} / ${figure(limits.vramGiB)} GiB`, card.causes.includes('vram')] as [string, boolean]]),
    ...(card.causes.includes('psi') ? [[`Áp lực RAM ${figure(sample.psi ?? 0)} / ${limits.psi}%`, true] as [string, boolean]] : []),
  ]
  const cap = card.cap === null ? 'Chạy không bọc giới hạn' : `Đã bọc MemoryMax=${card.cap.memoryMaxGiB}G · CPUQuota=${card.cap.workers * 100}% · nice -n 5`
  const isAnswerable = card.status === 'blocked' && (card.answer === 'none' || card.answer === 'queued')

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={isTerminal ? color : COLOR.line} {...(isTerminal ? {} : { backgroundColor: COLOR.panel })} paddingX={1} gap={isTerminal ? 0 : 'xs'}>
      <Box justifyContent="space-between" gap={1}>
        <Text color={color} weight="semibold">{icon} {titleOf(card)}</Text>
        <Text color={COLOR.muted} size="caption" tabular>{tagOf(card)}</Text>
      </Box>
      {!isOver && (
        <Box gap={1} flexWrap="wrap">
          {facts.map(([text, isHot]) => (
            <Box {...(isTerminal ? {} : { backgroundColor: COLOR.chip, paddingX: 1 })}>
              <Text size="caption" color={isHot ? color : COLOR.text}>{text}</Text>
            </Box>
          ))}
        </Box>
      )}
      {isOver && (
        <Text color={COLOR.muted} size="caption">
          {card.text.startsWith('Đã gõ') ? card.text : `${card.peakGiB === null ? '' : `Đỉnh RAM ${ramOf(card.peakGiB)} · `}đã trả lại chỗ cho việc khác`}
        </Text>
      )}
      {(card.status === 'run' || card.status === 'near') && <Text color={COLOR.muted} size="caption">{cap}</Text>}
      {card.status === 'blocked' && <Text>{adviceOf(card, limits)}</Text>}
      {isAnswerable && (
        <Box gap={1} flexWrap="wrap">
          {card.answer === 'none' ? (
            <Button key={`guard-queue-${id}`} variant="primary" label="Chạy khi đủ" onPress={() => onAnswer('queued')} />
          ) : (
            <Button key={`guard-unqueue-${id}`} label="Bỏ chờ" onPress={() => onAnswer('none')} />
          )}
          {canOfferLighter(card) && <Button key={`guard-lighter-${id}`} label="Chạy bản nhẹ hơn" onPress={() => onAnswer('lighter')} />}
          <Button key={`guard-allow-${id}`} label="Cho chạy một lần" onPress={() => onAnswer('allowed')} />
        </Box>
      )}
    </Box>
  )
}

type BandFacts = { now: GuardNow | null; machine: GuardMachine; limits: Limits; offUntil: number; queued: number }

export const drawBand = (ui: Ui, isTerminal: boolean, { now, machine, limits, offUntil, queued }: BandFacts, onOpen: () => unknown): RenderElement => {
  const { Box, Text, Button } = ui
  const mood = moodOf(now, limits)
  const level = (label: string, share: number, color: string) => (
    <Box gap={1} alignItems="center">
      <Text size="caption" tabular>{label}</Text>
      {isTerminal ? (
        <Text color={color}>{barOf(share, 6)}</Text>
      ) : (
        <Box width={6} height={0.3} backgroundColor={COLOR.empty}>
          <Box width={percentOf(share)} height={0.3} backgroundColor={color} />
        </Box>
      )}
    </Box>
  )
  const isOff = offUntil > 0

  return (
    <Box gap={2} rowGap={0} flexWrap="wrap" alignItems="center" {...(isTerminal ? {} : { backgroundColor: COLOR.panel, paddingX: 1 })}>
      <Text color={isOff ? COLOR.muted : mood.color} weight="semibold">{isOff ? '○' : mood.icon} Guard</Text>
      {isOff && <Text size="caption" color={COLOR.muted}>tạm tắt đến {timeOf(offUntil)}</Text>}
      {!isOff && now === null && <Text size="caption" color={COLOR.muted}>đang nghỉ, chỉ đo khi có việc nặng</Text>}
      {!isOff && now !== null && level(`RAM ${figure(now.sample.freeGiB)} GiB trống`, 1 - now.sample.freeGiB / machine.ramGiB, mood.color)}
      {!isOff && now !== null && level(`Load ${figure(now.sample.load)}`, now.sample.load / machine.threads, COLOR.accent)}
      {!isOff && now !== null && now.sample.vramUsedGiB !== null && machine.vramGiB > 0 && level(`VRAM ${figure(now.sample.vramUsedGiB)}`, now.sample.vramUsedGiB / machine.vramGiB, COLOR.violet)}
      {!isOff && now !== null && (
        <Text size="caption">Việc nặng <Text color={COLOR.accent}>{slotsOf(now.jobs.length, limits.heavyJobs)}</Text>{queued > 0 ? ` · chờ ${queued}` : ''}</Text>
      )}
      <Button key="guard-open" plain dimColor label="Chi tiết ›" onPress={onOpen} />
    </Box>
  )
}
