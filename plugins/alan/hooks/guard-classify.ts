// Resource Guard: which shell commands are heavy. It goes by the names of the
// programs a line runs, so a script that calls one inside is not seen.

import { simpleCommandsOf } from './guard-shell.js'
import type { SimpleCommand } from './guard-shell.js'

export type HeavyKind = 'video' | '3d' | 'docker' | 'install' | 'build' | 'test' | 'lint' | 'browser' | 'model'

export type HeavyHit = {
  kind: HeavyKind
  // The heavy program, for a short label.
  name: string
  // Where a prefix such as `nice` can be put in the text.
  at: number
  // False where a prefix would do nothing (a daemon does the work) or would not run.
  canCap: boolean
  isCapped: boolean
  usesGpu: boolean
}

export const KIND_LABELS: Record<HeavyKind, string> = {
  video: 'xử lý video',
  '3d': 'render 3D',
  docker: 'Docker',
  install: 'cài gói',
  build: 'build',
  test: 'chạy test',
  lint: 'kiểm tra cả dự án',
  browser: 'trình duyệt ẩn',
  model: 'chạy model AI',
}

// Every heavy command holds one of these words. The engine tests this before it
// runs the hook, so nothing is read, measured or started for any other command.
export const MAY_BE_HEAVY =
  /(?:^|[^\w-])(?:ffmpeg|melt|HandBrakeCLI|manim|remotion|x26[45]|blender|docker|docker-compose|podman|npm|npx|pnpm|pnpx|yarn|bun|bunx|deno|node|pip[\d.]*|uv|uvx|poetry|pipenv|pdm|conda|mamba|composer|bundle|gem|apt|apt-get|dnf|pacman|brew|turbo|nx|lerna|vite|next|nuxt|astro|webpack|rollup|tsup|parcel|expo|eas|react-native|electron-builder|electron-forge|ng|gatsby|storybook|build-storybook|vue-cli-service|docusaurus|jest|vitest|mocha|ava|playwright|cypress|puppeteer|lighthouse|pytest|py\.test|tox|nox|unittest|manage\.py|go|phpunit|rspec|claude|dotnet|eslint|tsc|vue-tsc|tsgo|google-chrome[\w-]*|chrome|chromium[\w-]*|brave[\w-]*|firefox|microsoft-edge[\w-]*|ollama|llama-[\w-]+|vllm|whisper[\w-]*|torchrun|accelerate|demucs|cargo|make|gmake|ninja|cmake|meson|bazel|scons|mvn|mvnw|gradle|gradlew|xcodebuild|swift|flutter)(?:$|[^\w])/

type Unwrapped = { words: SimpleCommand; at: number; isCapped: boolean; canCap: boolean }

const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/
// Words of the shell itself: a prefix goes after them.
const SHELL_PREFIXES = new Set(['command', 'exec', 'builtin', 'noglob', 'nocorrect'])

// Programs that run another program: the options that take a value, and how many
// plain words come before the program.
const WRAPPERS: Record<string, { valued: string[]; plain?: number }> = {
  env: { valued: ['-u', '--unset', '-C', '--chdir'] },
  'cross-env': { valued: [] },
  timeout: { valued: ['-s', '--signal', '-k', '--kill-after'], plain: 1 },
  gtimeout: { valued: ['-s', '--signal', '-k', '--kill-after'], plain: 1 },
  nice: { valued: ['-n', '--adjustment'] },
  ionice: { valued: ['-c', '-n', '-p', '--class', '--classdata'] },
  nohup: { valued: [] },
  setsid: { valued: [] },
  stdbuf: { valued: ['-i', '-o', '-e'] },
  time: { valued: ['-f', '-o', '--format', '--output'] },
  sudo: { valued: ['-u', '-g', '-p', '-C', '-U', '-r', '-t', '-T', '-D', '-R'] },
  doas: { valued: ['-u', '-C'] },
  'systemd-run': { valued: ['-p', '--property', '-u', '--unit', '--slice', '-E', '--setenv', '--working-directory', '--description', '-M', '-H', '--uid', '--gid', '--nice'] },
  'xvfb-run': { valued: ['-s', '--server-args', '-n', '--server-num', '-e', '-f', '-p', '-w'] },
  taskset: { valued: [], plain: 1 },
  chrt: { valued: [], plain: 1 },
  unbuffer: { valued: [] },
  caffeinate: { valued: ['-t', '-w'] },
  watch: { valued: ['-n', '--interval'] },
  xargs: { valued: ['-n', '-P', '-I', '-L', '-d', '-a', '-s', '-E', '--max-procs', '--max-args', '--delimiter'] },
  parallel: { valued: ['-j', '--jobs', '-n', '-N', '-a', '--timeout', '--delay'] },
  npx: { valued: ['-p', '--package'] },
  pnpx: { valued: ['-p', '--package'] },
  bunx: { valued: ['-p', '--package'] },
  uvx: { valued: ['--from', '--with', '-p', '--python'] },
}

// The same, for a program with a subcommand.
const SUB_WRAPPERS: Record<string, { subs: string[]; valued: string[] }> = {
  npm: { subs: ['exec', 'x'], valued: ['-p', '--package', '-w', '--workspace', '--prefix'] },
  pnpm: { subs: ['exec', 'dlx'], valued: ['-C', '--dir', '--filter', '-F', '--package'] },
  yarn: { subs: ['exec', 'dlx'], valued: ['--cwd', '-p', '--package'] },
  bun: { subs: ['x'], valued: ['--cwd', '-p', '--package'] },
  uv: { subs: ['run'], valued: ['--with', '-p', '--python', '--project', '--directory', '--extra', '--group', '--env-file'] },
  poetry: { subs: ['run'], valued: ['-C', '--directory'] },
  pipenv: { subs: ['run'], valued: [] },
  pdm: { subs: ['run'], valued: ['-p'] },
  hatch: { subs: ['run'], valued: ['-e'] },
  bundle: { subs: ['exec'], valued: [] },
}

// `/usr/bin/ffmpeg` and `playwright@1.50` are ffmpeg and playwright.
const nameOf = (text: string): string =>
  text
    .replace(/^.*\//, '')
    .replace(/(.)@.*$/, '$1')
    .replace(/\.(?:exe|cmd)$/, '')

// How many words the options at the front take.
const optionsLength = (words: SimpleCommand, from: number, valued: readonly string[]): number => {
  let index = from

  while (index < words.length) {
    const text = words[index]?.text ?? ''

    if (text === '--') {
      return index + 1
    }
    if (!text.startsWith('-') || text === '-') {
      return index
    }
    index += valued.includes(text) ? 2 : 1
  }

  return index
}

const unwrap = (command: SimpleCommand): Unwrapped => {
  let words = command
  let at: number | undefined
  let isCapped = false
  let canCap = true

  for (let depth = 0; depth < 12 && words.length > 0; depth += 1) {
    const text = words[0]?.text ?? ''
    const name = nameOf(text)
    const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined
    const sub = Object.hasOwn(SUB_WRAPPERS, name) ? SUB_WRAPPERS[name] : undefined

    if (ASSIGNMENT.test(text) || (at === undefined && SHELL_PREFIXES.has(text))) {
      words = words.slice(1)
      continue
    }
    if (name === 'find' || name === 'fd') {
      const exec = words.findIndex(word => /^(?:-exec|-execdir|-x|-X|--exec|--exec-batch)$/.test(word.text))

      if (exec === -1) {
        break
      }
      at ??= words[0]?.start
      words = words.slice(exec + 1)
      continue
    }
    if (/^python[\d.]*$/.test(name)) {
      const start = optionsLength(words, 1, ['-W', '-X'])

      // `python -m pytest`: optionsLength has gone past `-m`.
      if (words[start - 1]?.text === '-m') {
        at ??= words[0]?.start
        words = words.slice(start)
        continue
      }
      break
    }
    if (sub !== undefined) {
      const subAt = optionsLength(words, 1, sub.valued)

      if (!sub.subs.includes(words[subAt]?.text ?? '')) {
        break
      }
      at ??= words[0]?.start
      words = words.slice(optionsLength(words, subAt + 1, sub.valued))
      continue
    }
    if (wrapper === undefined) {
      break
    }
    at ??= words[0]?.start
    isCapped ||= name === 'systemd-run'
    words = words.slice(optionsLength(words, 1, wrapper.valued) + (wrapper.plain ?? 0))
  }
  if (words[0]?.text === 'eval') {
    canCap = false
  }

  return { words, at: at ?? words[0]?.start ?? 0, isCapped, canCap }
}

const SCRIPT_KINDS: [RegExp, HeavyKind][] = [
  [/^(?:test|tests|e2e|coverage|spec|jest|vitest|playwright|cypress|ci)$/, 'test'],
  [/^(?:build|rebuild|compile|bundle|dist|export|prebuild|package)$/, 'build'],
  [/^(?:lint|typecheck|types|tsc|check|eslint)$/, 'lint'],
  [/^render$/, 'video'],
]

// A package script goes by its name: `build`, `test:unit`, `web:build`.
const kindOfScript = (script: string): HeavyKind | undefined => {
  const parts = script.replace(/type-check/g, 'typecheck').split(/[:._/-]/)

  if (parts.some(part => /^(?:dev|start|serve|watch|clean|info)$/.test(part))) {
    return undefined
  }

  return SCRIPT_KINDS.find(([pattern]) => parts.some(part => pattern.test(part)))?.[1]
}

const plainWords = (args: readonly string[], valued: readonly string[] = []): string[] =>
  args.filter((arg, index) => !arg.startsWith('-') && !valued.includes(args[index - 1] ?? ''))

const PACKAGE_VALUED = ['--prefix', '-C', '--dir', '--cwd', '--filter', '-F', '-w', '--workspace', '--registry', '--config']
const INSTALLS: Record<string, string[]> = {
  npm: ['i', 'install', 'ci', 'add', 'update', 'up', 'rebuild', 'create', 'init', 'install-test', 'dedupe'],
  pnpm: ['i', 'install', 'add', 'update', 'up', 'create', 'rebuild', 'import'],
  yarn: ['install', 'add', 'upgrade', 'up', 'create'],
  bun: ['i', 'install', 'add', 'update', 'create'],
  pip: ['install', 'wheel'],
  uv: ['sync', 'add', 'lock', 'tool', 'build'],
  poetry: ['install', 'add', 'update', 'lock'],
  pipenv: ['install', 'sync', 'update'],
  pdm: ['install', 'add', 'sync', 'update'],
  conda: ['install', 'create', 'update'],
  mamba: ['install', 'create', 'update'],
  composer: ['install', 'update', 'require', 'create-project'],
  bundle: ['install', 'update'],
  gem: ['install'],
  apt: ['install', 'upgrade', 'full-upgrade', 'dist-upgrade'],
  'apt-get': ['install', 'upgrade', 'dist-upgrade'],
  dnf: ['install', 'upgrade', 'update'],
  brew: ['install', 'upgrade', 'reinstall'],
}
// With no subcommand at all these install everything.
const BARE_INSTALLS = new Set(['yarn', 'bundle'])

const kindOfPackageManager = (name: string, args: readonly string[]): HeavyKind | undefined => {
  const plain = plainWords(args, PACKAGE_VALUED)
  const [first = '', second = ''] = plain

  if (first === '' && args.length === 0 && BARE_INSTALLS.has(name)) {
    return 'install'
  }
  if (INSTALLS[name]?.includes(first)) {
    // `npm init` alone writes one file; `npm init vite` fetches a package.
    return first === 'init' && second === '' ? undefined : 'install'
  }
  if (first === 'run' || first === 'run-script') {
    return /\.[cm]?[jt]sx?$/.test(second) ? undefined : kindOfScript(second)
  }
  if (first === 'test' || (name === 'npm' && first === 't')) {
    return 'test'
  }
  if (name === 'bun' && first === 'build') {
    return 'build'
  }
  // `yarn build` and `pnpm build` run a script; npm and bun need `run`.
  if (name === 'yarn' || name === 'pnpm') {
    return kindOfScript(first) ?? kindOf(first, args.slice(args.indexOf(first) + 1))
  }

  return undefined
}

type Rule = (args: readonly string[], plain: readonly string[]) => HeavyKind | undefined

const always = (kind: HeavyKind): Rule => () => kind
const whenFirst = (kind: HeavyKind, ...subs: string[]): Rule => (_, plain) =>
  subs.includes(plain[0] ?? '') ? kind : undefined
const unless = (kind: HeavyKind, ...subs: string[]): Rule => (_, plain) =>
  plain.length > 0 && plain.every(word => subs.includes(word)) ? undefined : kind

const COMPOSE_HEAVY = ['up', 'build', 'run', 'create']
const kindOfCompose: Rule = args =>
  COMPOSE_HEAVY.includes(plainWords(args, ['-f', '--file', '-p', '--project-name', '--profile', '--env-file'])[0] ?? '') ? 'docker' : undefined

const kindOfDocker: Rule = args => {
  const plain = plainWords(args, ['--context', '-c', '-H', '--host', '--config', '-l', '--log-level'])
  const [first = '', second = ''] = plain

  if (first === 'compose') {
    return kindOfCompose(args.slice(args.indexOf('compose') + 1), [])
  }
  if (first === 'run' || first === 'build') {
    return 'docker'
  }

  return (first === 'buildx' && ['build', 'bake'].includes(second)) || (['image', 'container'].includes(first) && ['build', 'run'].includes(second)) ? 'docker' : undefined
}

// A linter over named files is quick; over a folder or the project it is not.
const kindOfWholeProject = (valued: readonly string[]): Rule => args => {
  const targets = plainWords(args, valued)
  const isFewFiles = targets.length > 0 && targets.every(target => /\.\w+$/.test(target) && !/[*{$]/.test(target))

  return isFewFiles ? undefined : 'lint'
}
const ESLINT_VALUED = ['-c', '--config', '--ext', '-f', '--format', '-o', '--output-file', '--rule', '--cache-location', '--parser', '--plugin', '--max-warnings', '--ignore-pattern']
const TSC_VALUED = ['-p', '--project', '--outDir', '--target', '--module', '--lib', '--jsx', '--moduleResolution', '--rootDir', '--declarationDir']

const kindOfMonorepo: Rule = (_, plain) => {
  const tasks = plain.filter(word => word !== 'run' && word !== 'exec')

  if (['run-many', 'affected'].includes(plain[0] ?? '')) {
    return 'build'
  }

  return tasks.map(kindOfScript).find(kind => kind !== undefined)
}

const kindOfMake: Rule = (args, plain) =>
  args.some(arg => /^(?:-n|--dry-run|--just-print|-p)$/.test(arg)) ? undefined : unless('build', 'clean', 'distclean', 'help', 'fmt', 'format', 'info')(args, plain)

const kindOfBrowser: Rule = args => (args.some(arg => /^--?headless(?:=|$)/.test(arg)) ? 'browser' : undefined)

const RULES: Record<string, Rule> = {
  // Asking ffmpeg what it can do is not a job.
  ffmpeg: args => (args.length === 0 || args.some(arg => /^-(?:encoders|decoders|codecs|formats|muxers|demuxers|filters|hwaccels|pix_fmts|protocols|devices|bsfs|L|buildconf)$/.test(arg)) ? undefined : 'video'),
  melt: always('video'),
  HandBrakeCLI: always('video'),
  manim: always('video'),
  x264: always('video'),
  x265: always('video'),
  remotion: whenFirst('video', 'render', 'still', 'benchmark', 'bundle'),
  blender: always('3d'),
  docker: kindOfDocker,
  podman: kindOfDocker,
  'docker-compose': kindOfCompose,
  pacman: args => (args.some(arg => /^-S/.test(arg) && !/^-S[si]/.test(arg)) ? 'install' : undefined),
  turbo: kindOfMonorepo,
  nx: kindOfMonorepo,
  lerna: kindOfMonorepo,
  vite: whenFirst('build', 'build'),
  next: whenFirst('build', 'build', 'export'),
  nuxt: whenFirst('build', 'build', 'generate'),
  astro: whenFirst('build', 'build', 'check'),
  gatsby: whenFirst('build', 'build'),
  docusaurus: whenFirst('build', 'build'),
  storybook: whenFirst('build', 'build'),
  'vue-cli-service': whenFirst('build', 'build'),
  parcel: whenFirst('build', 'build'),
  webpack: (_, plain) => (plain[0] === 'serve' ? undefined : 'build'),
  rollup: always('build'),
  tsup: always('build'),
  'build-storybook': always('build'),
  'electron-builder': always('build'),
  'electron-forge': whenFirst('build', 'make', 'package', 'publish'),
  expo: whenFirst('build', 'export', 'prebuild', 'run:android', 'run:ios'),
  eas: args => (args.includes('--local') ? 'build' : undefined),
  'react-native': whenFirst('build', 'run-android', 'run-ios', 'build-android', 'build-ios', 'bundle'),
  ng: (_, plain) => (plain[0] === 'build' ? 'build' : ['test', 'e2e'].includes(plain[0] ?? '') ? 'test' : undefined),
  jest: always('test'),
  vitest: always('test'),
  mocha: always('test'),
  ava: always('test'),
  pytest: always('test'),
  'py.test': always('test'),
  unittest: always('test'),
  tox: always('test'),
  nox: always('test'),
  phpunit: always('test'),
  rspec: always('test'),
  'manage.py': whenFirst('test', 'test'),
  node: args => (args.includes('--test') ? 'test' : undefined),
  deno: (_, plain) => (plain[0] === 'test' ? 'test' : ['compile', 'install'].includes(plain[0] ?? '') ? 'build' : undefined),
  claude: (_, plain) => (plain[0] === 'plugin' && plain[1] === 'test' ? 'test' : undefined),
  playwright: (_, plain) => (['install', 'install-deps'].includes(plain[0] ?? '') ? 'install' : ['test', 'screenshot', 'pdf'].includes(plain[0] ?? '') ? 'browser' : undefined),
  cypress: whenFirst('browser', 'run', 'open'),
  puppeteer: whenFirst('install', 'browsers'),
  lighthouse: always('browser'),
  eslint: kindOfWholeProject(ESLINT_VALUED),
  tsc: kindOfWholeProject(TSC_VALUED),
  'vue-tsc': kindOfWholeProject(TSC_VALUED),
  tsgo: kindOfWholeProject(TSC_VALUED),
  chrome: kindOfBrowser,
  firefox: kindOfBrowser,
  ollama: whenFirst('model', 'run', 'create'),
  vllm: always('model'),
  torchrun: always('model'),
  accelerate: whenFirst('model', 'launch'),
  demucs: always('model'),
  cargo: (_, plain) => {
    const sub = plain.find(word => !word.startsWith('+')) ?? ''

    return ['test', 't', 'nextest', 'bench', 'miri'].includes(sub) ? 'test' : ['build', 'b', 'check', 'c', 'clippy', 'run', 'r', 'install', 'doc', 'rustc'].includes(sub) ? 'build' : undefined
  },
  go: (_, plain) => (plain[0] === 'test' ? 'test' : ['build', 'install', 'vet', 'run', 'generate'].includes(plain[0] ?? '') ? 'build' : undefined),
  make: kindOfMake,
  gmake: kindOfMake,
  ninja: kindOfMake,
  scons: always('build'),
  cmake: args => (args.includes('--build') ? 'build' : undefined),
  meson: whenFirst('build', 'compile', 'test', 'install'),
  bazel: whenFirst('build', 'build', 'test', 'run', 'coverage'),
  mvn: unless('build', 'clean', 'help', 'validate'),
  mvnw: unless('build', 'clean', 'help', 'validate'),
  gradle: unless('build', 'tasks', 'projects', 'properties', 'help', 'dependencies', 'clean', 'wrapper'),
  gradlew: unless('build', 'tasks', 'projects', 'properties', 'help', 'dependencies', 'clean', 'wrapper'),
  dotnet: (_, plain) => (plain[0] === 'test' ? 'test' : ['build', 'publish', 'restore', 'run', 'pack'].includes(plain[0] ?? '') ? 'build' : undefined),
  xcodebuild: always('build'),
  swift: whenFirst('build', 'build', 'test', 'run'),
  flutter: whenFirst('build', 'build', 'test', 'run'),
}

const PATTERN_RULES: [RegExp, Rule][] = [
  [/^(?:google-chrome|chromium|brave|microsoft-edge)[\w-]*$/, kindOfBrowser],
  [/^llama-(?:cli|server|bench|run|batched|perplexity|quantize)[\w-]*$/, always('model')],
  [/^whisper(?:x|-cli|-server|-ctranslate2|\.cpp)?$/, always('model')],
  [/^create-[\w-]+$/, always('install')],
]

const isQuestion = (args: readonly string[]): boolean => {
  const own = args.includes('--') ? args.slice(0, args.indexOf('--')) : args

  return own.some(arg => /^--?(?:version|help)$/.test(arg)) || (own.length === 1 && /^(?:-h|-v|-V|version|help)$/.test(own[0] ?? ''))
}

function kindOf(name: string, args: readonly string[]): HeavyKind | undefined {
  if (isQuestion(args)) {
    return undefined
  }
  const manager = /^pip[\d.]*$/.test(name) ? 'pip' : name

  if (Object.hasOwn(INSTALLS, manager)) {
    return kindOfPackageManager(manager, manager === 'uv' && args[0] === 'pip' ? args.slice(1) : args)
      ?? (manager === 'uv' && args[0] === 'pip' && args[1] === 'install' ? 'install' : undefined)
  }
  const rule = Object.hasOwn(RULES, name) ? RULES[name] : PATTERN_RULES.find(([pattern]) => pattern.test(name))?.[1]

  return rule?.(args, plainWords(args))
}

const GPU_WORDS = /nvenc|nvdec|cuvid|cuda|hwaccel|npp|vulkan|--gpus|--n-gpu-layers|-ngl/i
// The work runs in a daemon, outside the command's own processes.
const DAEMONS = new Set(['docker', 'podman', 'docker-compose', 'ollama'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash'])

export const classify = (command: string, depth = 0): HeavyHit[] => {
  if (!MAY_BE_HEAVY.test(command)) {
    return []
  }
  const hits: HeavyHit[] = []

  for (const simple of simpleCommandsOf(command)) {
    const { words, at, isCapped, canCap } = unwrap(simple)
    const name = nameOf(words[0]?.text ?? '')
    const args = words.slice(1).map(word => word.text)

    if (SHELLS.has(name) || name === 'eval') {
      // `bash -c "npm run build"` runs its text as a command.
      const flag = args.findIndex(arg => /^-[a-z]*c$/.test(arg))
      const script = name === 'eval' ? args.join(' ') : flag === -1 ? '' : (args[flag + 1] ?? '')
      const inner = depth < 3 ? classify(script, depth + 1)[0] : undefined

      if (inner !== undefined) {
        hits.push({ ...inner, at, canCap: canCap && inner.canCap, isCapped: isCapped || inner.isCapped })
      }
      continue
    }
    const kind = kindOf(name, args)

    if (kind !== undefined) {
      const usesGpu = kind === 'model' || kind === '3d' || args.some(arg => GPU_WORDS.test(arg))
      hits.push({ kind, name, at, canCap: canCap && !DAEMONS.has(name), isCapped, usesGpu })
    }
  }

  return hits
}
