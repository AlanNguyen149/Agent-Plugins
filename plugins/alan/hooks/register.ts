import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// Monokai for the desktop and mobile apps. The terminal uses themes/monokai.json.
const { theme } = makeColors({
  label: 'Monokai',
  only: 'dark',
  roles: {
    accent: '#fd971f',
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

const LOOK: ThemeSetArgs = { colors: theme }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'monokai',
      description: 'Turn the Monokai theme on or off',
    })

    if ((await $.store.get('isMonokaiOff')) !== true) {
      await $.theme.set(LOOK)
    }

    return next(e)
  })

  on('command.run', { command: 'monokai' }, async $ => {
    const wasOff = (await $.store.get('isMonokaiOff')) === true

    await $.store.set('isMonokaiOff', !wasOff)

    if (wasOff) {
      await $.theme.set(LOOK)

      return { text: 'Monokai theme on.' }
    }

    await $.theme.clear()

    return { text: 'Monokai theme off.' }
  })
}
