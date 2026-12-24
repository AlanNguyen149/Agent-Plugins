import type { EngineInterface } from 'claude-code'

/**
 * Words that name this launch of the desktop app: every session it runs gets the same
 * ones, and the next launch gets others. They are the number of the app's oldest
 * process, its main one, on Linux; elsewhere, one fixed word.
 */
export async function appLaunch($: EngineInterface) {
  const listed = await $.process
    .run(['ps', '-o', 'pid=', '--sort=start_time', '-C', 'claude-desktop'])
    .then(({ stdout }) => stdout, () => '')

  return /^\s*(\d+)/.exec(listed)?.[1] ?? 'alan-theme'
}
