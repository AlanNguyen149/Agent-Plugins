import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// alan-theme for the desktop and mobile apps: Monokai with AnphaShop's turquoise
// as the accent. The terminal uses themes/alan-theme.json.
const { theme } = makeColors({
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
    },
  },
  codeTheme: { dark: 'monokai' },
})

// Turquoise on the parts that carry context: the person's bubble, headings, tool rows.
theme.inputs.dark = {
  ...theme.inputs.dark,
  'bg-user-message': '#163f44',
  'text-user-message': '#f2feff',
}

const LOOK: ThemeSetArgs = {
  colors: theme,
  style: {
    Heading: { color: '#3fe8f0' },
    UserMessage: {
      backgroundColor: '#163f44',
      color: '#f2feff',
      borderColor: '#01dbe580',
      borderWidth: 1,
      radius: 14,
      paddingX: 14,
      paddingY: 10,
    },
    ToolUse: { color: '#7fe6ec' },
  },
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'alan-theme',
      description: 'Turn alan-theme on or off',
    })

    if ((await $.store.get('isAlanThemeOff')) !== true) {
      await $.theme.set(LOOK)
    }

    return next(e)
  })

  on('command.run', { command: 'alan-theme' }, async $ => {
    const wasOff = (await $.store.get('isAlanThemeOff')) === true

    await $.store.set('isAlanThemeOff', !wasOff)

    if (wasOff) {
      await $.theme.set(LOOK)

      return { text: 'alan-theme on (desktop and mobile). In a terminal, pick it in /theme.' }
    }

    await $.theme.clear()

    return { text: 'alan-theme off (desktop and mobile).' }
  })
}
