// Works out alan-theme's colors and draws its wallpaper once, and writes both to the
// mod as plain data, so a session has nothing to compute as it opens. Change a color,
// or ARRANGEMENT for another scatter of the logos, then run:
//   node tools/theme/build.mjs
import { writeFileSync } from 'node:fs'

import { makeColors } from './make-colors.js'
import { drawWallpaper, seedOf } from './wallpaper.ts'

// Any words: other words strew the logos another way.
const ARRANGEMENT = '3980607b-b271-42cb-988c-a738232025bf'

const { theme, problems } = makeColors({
  label: 'alan-theme',
  only: 'dark',
  roles: {
    accent: '#01dbe5',
    danger: '#f92672',
    success: '#a6e22e',
    warning: '#e6db74',
    pro: '#ae81ff',
  },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#272822',
        'surface-1': '#2b2c26',
        'surface-2': '#2f302a',
        'surface-3': '#33342d',
        'text-primary': '#f8f8f2',
        'text-secondary': '#d6d6c8',
        'text-muted': '#aba891',
      },
      // The sidebar, a step darker than the chat.
      stops: { 890: '#1f201b' },
    },
  },
  codeTheme: { dark: 'monokai' },
})

const unpainted = problems.filter(line => line.startsWith("Desktop won't paint"))

if (unpainted.length > 0) {
  throw new Error(unpainted.join('\n'))
}

// Turquoise for the person's own bubble, which makeColors does not take.
theme.inputs.dark = {
  ...theme.inputs.dark,
  'bg-user-message': '#163f44',
  'text-user-message': '#f2feff',
}

const write = (name, text) =>
  writeFileSync(
    new URL(`../../plugins/alan/hooks/${name}`, import.meta.url),
    `// Written by tools/theme/build.mjs. Change it there, not here.\n${text}\n`,
  )
const wallpaper = drawWallpaper(seedOf(ARRANGEMENT))

write(
  'colors.ts',
  `import type { ThemeColors } from 'claude-code'

export const COLORS: ThemeColors = ${JSON.stringify(theme, null, 2)}`,
)
write('wallpaper.ts', `export const WALLPAPER = '${wallpaper}'`)
console.log(`${Object.keys(theme.inputs.dark).length} colors and a ${wallpaper.length} character wallpaper written`)
