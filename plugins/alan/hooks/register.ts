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
        'surface-0': '#111111',
        'surface-1': '#161616',
        'surface-2': '#1b1b1b',
        'surface-3': '#212121',
        'text-primary': '#f8f8f2',
        'text-secondary': '#d6d6c8',
        'text-muted': '#aba891',
      },
    },
  },
  codeTheme: { dark: 'monokai' },
})

const LOOK: ThemeSetArgs = { colors: theme }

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
