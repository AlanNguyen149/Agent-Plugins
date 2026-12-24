import type { Register, ThemeSetArgs } from 'claude-code'

import { COLORS } from './colors.js'
import { registerGuard, startGuard } from './guard.js'
import { drawWallpaper, seedOf } from './wallpaper.js'

// alan-theme for the desktop and mobile apps: Monokai with AnphaShop's turquoise
// as the accent. The terminal uses themes/alan-theme.json.

// The wallpaper: the owner's project logos. Nothing in it moves, so it costs one
// drawing and then nothing.
const SCENE = 'logos'

const LOOK: ThemeSetArgs = {
  colors: COLORS,
  // Clear glass: no tint, and no blur, which is the one part that costs anything while
  // the chat scrolls. (`glass: false` would bring back a solid band by the input.)
  backdrop: { scene: SCENE, glass: { blur: 0, tint: '#2b2c26', opacity: 0 } },
  style: {
    Heading: { color: '#3fe8f0' },
    UserMessage: {
      backgroundColor: '#163f44',
      color: '#f2feff',
      borderColor: '#01dbe566',
      borderWidth: 1,
      radius: [16, 16, 4, 16],
      paddingX: 15,
      paddingY: 9,
    },
    // Replies sit on a solid pane with a soft sheen, so words never lie on the logos.
    AssistantMessage: {
      backgroundColor: '#30322c',
      fill: { gradient: { angle: 155, stops: ['#3b3d35', '#30322c', '#2c3331'] } },
      color: '#f8f8f2',
      borderColor: '#ffffff24',
      borderWidth: 1,
      radius: 16,
      shadow: { y: 4, blur: 16, color: '#00000047' },
      paddingX: 16,
      paddingY: 12,
    },
    ToolUse: { color: '#7fe6ec', backgroundColor: '#272822', radius: 8, paddingX: 8 },
  },
}

// The last drawing, since a session asks for the same one again and again.
let drawn = { id: '', source: '' }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'alan-theme',
      description: 'Turn alan-theme on or off',
    })

    if ((await $.store.get('isAlanThemeOff')) !== true) {
      await $.theme.set(LOOK)
    }
    await startGuard($).catch(() => undefined)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE) {
      return next(e)
    }
    const id = await $.session.id()

    if (drawn.id !== id) {
      drawn = { id, source: drawWallpaper(seedOf(id)) }
    }
    const { Svg } = $.ui.resolve(e)

    return <Svg source={drawn.source} alt="Project logos on a dark ground" />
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

  registerGuard(on)
}
