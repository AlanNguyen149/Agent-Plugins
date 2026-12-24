import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import { appLaunch } from './app-launch.js'
import { COLORS } from './colors.js'
import { drawWallpaper, seedOf } from './wallpaper.js'

// alan-theme for the desktop and mobile apps: Monokai with AnphaShop's turquoise
// as the accent. The terminal uses themes/alan-theme.json.

// The wallpaper: the owner's project logos, strewn anew each time the app is opened
// and the same in every session until it is closed.
const SCENE = 'logos'

const LOOK: ThemeSetArgs = {
  colors: COLORS,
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

const LOOK_WITH_WALLPAPER: ThemeSetArgs = {
  ...LOOK,
  // Clear glass: no tint, and no blur, which is the one part that costs anything while
  // the chat scrolls. (`glass: false` would bring back a solid band by the input.)
  backdrop: { scene: SCENE, glass: { blur: 0, tint: '#2b2c26', opacity: 0 } },
}

let drawing: Promise<string> | undefined

// Worked out once a session, in about 45 ms.
function wallpaper($: EngineInterface) {
  drawing ??= appLaunch($).then(launch => drawWallpaper(seedOf(launch)))

  return drawing
}

// What the person turned off, kept across sessions.
async function readSwitches($: EngineInterface) {
  const [isThemeOff, isWallpaperOff] = await Promise.all([
    $.store.get('isAlanThemeOff'),
    $.store.get('isAlanWallpaperOff'),
  ])

  return { isThemeOff: isThemeOff === true, isWallpaperOff: isWallpaperOff === true }
}

const lookOf = (isWallpaperOff: boolean) => (isWallpaperOff ? LOOK : LOOK_WITH_WALLPAPER)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The look goes first: until it is set, the app shows its own colors.
    const { isThemeOff, isWallpaperOff } = await readSwitches($)

    if (!isThemeOff) {
      await $.theme.set(lookOf(isWallpaperOff))
    }
    await $.command.register({
      name: 'alan-theme',
      description: 'Turn alan-theme on or off, or only its wallpaper with "background"',
      argumentHint: '[background]',
    })

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)

    return <Svg source={await wallpaper($)} alt="Project logos on a dark ground" />
  })

  on('command.run', { command: 'alan-theme' }, async ($, e) => {
    const { isThemeOff, isWallpaperOff } = await readSwitches($)
    const word = e.args.trim().toLowerCase()

    if (word === 'background') {
      await $.store.set('isAlanWallpaperOff', !isWallpaperOff)

      if (!isThemeOff) {
        await $.theme.set(lookOf(!isWallpaperOff))
      }
      const state = isWallpaperOff ? 'on' : 'off'

      return {
        text: isThemeOff
          ? `Wallpaper ${state}, for when alan-theme is on again.`
          : `Wallpaper ${state}. Colors and message panes stay.`,
      }
    }
    if (word !== '') {
      return { text: 'Use /alan-theme for the whole theme, or /alan-theme background for the wallpaper alone.' }
    }

    await $.store.set('isAlanThemeOff', !isThemeOff)

    if (isThemeOff) {
      await $.theme.set(lookOf(isWallpaperOff))

      return { text: 'alan-theme on (desktop and mobile). In a terminal, pick it in /theme.' }
    }

    await $.theme.clear()

    return { text: 'alan-theme off (desktop and mobile).' }
  })
}
