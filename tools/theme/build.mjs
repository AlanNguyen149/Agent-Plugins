// Works out alan-theme's colors and writes them to the mod as plain data, so a session
// has nothing to compute as it opens. Change a color, then run:
//   node tools/theme/build.mjs
import { writeFileSync } from 'node:fs'

import { makeColors } from './make-colors.js'

const { theme, problems } = makeColors({
  label: 'alan-theme',
  // Monokai turned over: its text color is the ground, and its ground the text. The
  // roles are the dark ones' hues, deep enough to read on it.
  light: {
    roles: {
      accent: '#01a4ad',
      danger: '#e0145f',
      success: '#5f8700',
      warning: '#a67c00',
      pro: '#7b4fd6',
    },
    gray: {
      anchors: {
        'surface-0': '#efefe6',
        'surface-1': '#f8f8f2',
        'surface-2': '#fdfdf9',
        'text-primary': '#272822',
        'text-secondary': '#4b4b40',
        'text-muted': '#68675a',
      },
    },
    git: {
      added: '#3f7a1c',
      removed: '#c2184f',
      modified: '#866200',
      merged: '#6d45c4',
      closed: '#c2184f',
      conflicting: '#a34d0e',
      draft: '#68675a',
    },
  },
  dark: {
    roles: {
      accent: '#01dbe5',
      danger: '#f92672',
      success: '#a6e22e',
      warning: '#e6db74',
      pro: '#ae81ff',
    },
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
  // Light code takes its colors from the roles.
  codeTheme: { dark: 'monokai' },
})

const unpainted = problems.filter(line => line.startsWith("Desktop won't paint"))

if (unpainted.length > 0) {
  throw new Error(unpainted.join('\n'))
}

// The four message colors, which makeColors does not take and any style rule may name,
// so they are how a style follows the mode. Replies take `text-primary`, which leaves
// `text-assistant-message` free for the turquoise of headings and tool calls.
Object.assign(theme.inputs.dark, {
  'bg-user-message': '#163f44',
  'text-user-message': '#f2feff',
  'bg-assistant-message': '#30322c',
  'text-assistant-message': '#3fe8f0',
})
Object.assign(theme.inputs.light, {
  'bg-user-message': '#c9f0f2',
  'text-user-message': '#0a3a3f',
  'bg-assistant-message': '#fefefb',
  'text-assistant-message': '#00727b',
})

const write = (name, text) =>
  writeFileSync(
    new URL(`../../plugins/alan/hooks/${name}`, import.meta.url),
    `// Written by tools/theme/build.mjs. Change it there, not here.\n${text}\n`,
  )

write(
  'colors.ts',
  `import type { ThemeColors } from 'claude-code'

export const COLORS: ThemeColors = ${JSON.stringify(theme, null, 2)}`,
)
console.log(`${Object.keys(theme.inputs.dark).length} dark and ${Object.keys(theme.inputs.light).length} light colors written`)
