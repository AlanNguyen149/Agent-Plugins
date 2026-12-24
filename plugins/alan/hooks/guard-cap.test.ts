import { expect, test } from 'claude-code/testing'

import { cappedCommand, sliceOf } from './guard-cap.js'
import { classify } from './guard-classify.js'

const CAP = { memoryMaxGiB: 9, workers: 11 }
const PREFIX = 'systemd-run --user --scope -q --slice=alanguard-t1t1.slice -p MemoryMax=9G -p CPUQuota=1100% nice -n 5 '
const capped = (command: string) => cappedCommand(command, classify(command), CAP, 'alanguard-t1t1.slice')

test('the cap goes before the heavy program and changes nothing else', async () => {
  const lines: [string, string][] = [
    ['ffmpeg -i "a b.mov" \'it\'"\'"\'s.mp4\'', '^ffmpeg -i "a b.mov" \'it\'"\'"\'s.mp4\''],
    ['cd web && FOO="a b" npm run build 2>&1 | tail -20', 'cd web && FOO="a b" ^npm run build 2>&1 | tail -20'],
    ['timeout 60 make all; echo $?', '^timeout 60 make all; echo $?'],
    ['npm ci && npm run build', '^npm ci && ^npm run build'],
    ['cat > a.txt <<\'EOF\'\nit\'s "npm test"\nEOF\nmake all', 'cat > a.txt <<\'EOF\'\nit\'s "npm test"\nEOF\n^make all'],
    ['for f in *.mov; do\n  ffmpeg -i "$f" x.mp4\ndone', 'for f in *.mov; do\n  ^ffmpeg -i "$f" x.mp4\ndone'],
    ['out="$(make all)"', 'out="$(^make all)"'],
    ['bash -c \'cd a && make "x y"\'', '^bash -c \'cd a && make "x y"\''],
    ['echo "ffmpeg" && make', 'echo "ffmpeg" && ^make'],
    ['echo "xin chào" && make', 'echo "xin chào" && ^make'],
  ]

  for (const [command, expected] of lines) {
    expect(capped(command)).toBe(expected.replaceAll('^', PREFIX))
  }
})

test('nothing is capped twice, and a daemon or eval not at all', async () => {
  expect(capped(capped('make all') ?? '')).toBe(undefined)
  expect(capped('systemd-run --user --scope -p MemoryMax=4G make')).toBe(undefined)
  expect(capped('docker compose up')).toBe(undefined)
  expect(capped('eval "make all"')).toBe(undefined)
  expect(capped('ls')).toBe(undefined)
})

test('a slice name holds letters and digits only', async () => {
  expect(sliceOf('toolu_0116gHb1X6UhWBoC3Fjk1DK6')).toBe('alanguard-X6UhWBoC3Fjk1DK6.slice')
  expect(sliceOf('a; rm-x')).toBe('alanguard-armx.slice')
})
