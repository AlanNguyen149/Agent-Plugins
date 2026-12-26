import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import { appLaunch } from './app-launch.js'
import { COLORS } from './colors.js'
import { registerMonitor, startMonitor } from './monitor.js'
import { drawWallpaper, seedOf } from './wallpaper.js'

// alan-theme for the desktop and mobile apps: Monokai with AnphaShop's turquoise
// as the accent, in dark and light. The terminal uses the files in themes/.

// The wallpaper: the owner's project logos, strewn anew each time the app is opened
// and the same in every session until it is closed.
const SCENE = 'logos'

// A color here is the same in both modes unless it is a name, which follows the mode.
// The four message names are set in tools/theme/build.mjs; `text-assistant-message` is
// the turquoise of headings and tool calls.
const LOOK: ThemeSetArgs = {
  colors: COLORS,
  style: {
    Heading: { color: 'text-assistant-message' },
    UserMessage: {
      backgroundColor: 'bg-user-message',
      color: 'text-user-message',
      borderColor: '#01dbe566',
      borderWidth: 1,
      radius: [16, 16, 4, 16],
      paddingX: 15,
      paddingY: 9,
    },
    // Replies sit on a solid pane with a soft sheen, so words never lie on the logos.
    AssistantMessage: {
      backgroundColor: 'bg-assistant-message',
      fill: { gradient: { angle: 155, stops: ['#ffffff0d', '#ffffff00', '#01a0c00a'] } },
      color: 'text-primary',
      borderColor: '#8b897655',
      borderWidth: 1,
      radius: 16,
      shadow: { y: 4, blur: 16, color: '#0000002e' },
      paddingX: 16,
      paddingY: 12,
    },
    ToolUse: { color: 'text-assistant-message', backgroundColor: 'surface-0', radius: 8, paddingX: 8 },
  },
}

const LOOK_WITH_WALLPAPER: ThemeSetArgs = {
  ...LOOK,
  // Clear glass, with no blur, which is the one part that costs anything while the chat
  // scrolls. (`glass: false` would bring back a solid band by the input.)
  backdrop: { scene: SCENE, glass: { blur: 0, opacity: 0 } },
}

let drawing: Promise<string> | undefined

// Worked out once a session, in about 45 ms.
function wallpaper($: EngineInterface) {
  drawing ??= appLaunch($).then(launch => drawWallpaper(seedOf(launch)))

  return drawing
}

type Choices = {
  isThemeOff: boolean
  isWallpaperOff: boolean
  // Absent, the app's own light or dark setting stands.
  mode?: 'light' | 'dark'
}

// What the person chose with /alan-theme, kept across sessions.
async function readChoices($: EngineInterface): Promise<Choices> {
  const [isThemeOff, isWallpaperOff, mode] = await Promise.all([
    $.store.get('isAlanThemeOff'),
    $.store.get('isAlanWallpaperOff'),
    $.store.get('alanThemeMode'),
  ])

  return {
    isThemeOff: isThemeOff === true,
    isWallpaperOff: isWallpaperOff === true,
    mode: mode === 'light' || mode === 'dark' ? mode : undefined,
  }
}

const lookOf = ({ isWallpaperOff, mode }: Choices): ThemeSetArgs => ({
  ...(isWallpaperOff ? LOOK : LOOK_WITH_WALLPAPER),
  ...(mode && { overrideColorScheme: mode }),
})

const USAGE = [
  '/alan-theme: the whole theme off or on',
  '/alan-theme background: the wallpaper alone off or on',
  '/alan-theme light, dark or auto: the mode, auto being the app\'s own setting',
].join('\n')

export const register: Register = on => {
  registerMonitor(on)

  on('session.start', async ($, e, next) => {
    // The look goes first: until it is set, the app shows its own colors.
    const choices = await readChoices($)

    if (!choices.isThemeOff) {
      await $.theme.set(lookOf(choices))
    }
    await $.command.register({
      name: 'alan-theme',
      description: 'Turn alan-theme or only its wallpaper on or off, or pick light or dark',
      argumentHint: '[background | light | dark | auto]',
    })
    await $.command.register({
      name: 'alan-monitor',
      description: 'Turn the session monitor above the prompt on or off',
      argumentHint: '[on | off]',
      immediate: true,
    })
    // Not waited for: a session opens no later for being measured.
    void startMonitor($)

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
    const choices = await readChoices($)
    const { isThemeOff, isWallpaperOff } = choices
    const word = e.args.trim().toLowerCase()
    const whenShown = isThemeOff ? ' It shows when alan-theme is on again.' : ''

    if (word === 'background') {
      await $.store.set('isAlanWallpaperOff', !isWallpaperOff)

      if (!isThemeOff) {
        await $.theme.set(lookOf({ ...choices, isWallpaperOff: !isWallpaperOff }))
      }

      return { text: `Wallpaper ${isWallpaperOff ? 'on' : 'off'}.${whenShown}` }
    }
    if (word === 'light' || word === 'dark' || word === 'auto') {
      await $.store.set('alanThemeMode', word)

      if (!isThemeOff) {
        await $.theme.set(lookOf({ ...choices, mode: word === 'auto' ? undefined : word }))
      }

      return { text: `alan-theme ${word === 'auto' ? "follows the app's light or dark setting" : `is ${word}`}.${whenShown}` }
    }
    if (word !== '') {
      return { text: USAGE }
    }

    await $.store.set('isAlanThemeOff', !isThemeOff)

    if (isThemeOff) {
      await $.theme.set(lookOf(choices))

      return { text: 'alan-theme on (desktop and mobile). In a terminal, pick it in /theme.' }
    }

    await $.theme.clear()

    return { text: 'alan-theme off (desktop and mobile).' }
  })
}
