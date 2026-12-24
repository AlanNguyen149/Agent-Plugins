import { expect, test } from 'claude-code/testing'

import { classify, MAY_BE_HEAVY } from './guard-classify.js'

const HEAVY: [string, string][] = [
  ['ffmpeg -i a.mov b.mp4', 'video'],
  ['/usr/bin/ffmpeg -y -i "a b.mov" out.mp4 2>&1 | tail -5', 'video'],
  ['cd x && ffmpeg -i a b.mp4', 'video'],
  ['FOO=1 BAR="a b" timeout 60 nice -n 10 ffmpeg -i a b.mp4', 'video'],
  ['for f in *.mov; do ffmpeg -i "$f" "${f%.mov}.mp4"; done', 'video'],
  ['if true; then ffmpeg -i a b.mp4; fi', 'video'],
  ['find . -name "*.mov" -exec ffmpeg -i {} {}.mp4 \\;', 'video'],
  ['ls *.mov | xargs -P 4 -I{} ffmpeg -i {} {}.mp4', 'video'],
  ['bunx remotion render Main out.mp4', 'video'],
  ['blender -b scene.blend -a', '3d'],
  ['docker compose -f dev.yml up -d', 'docker'],
  ['docker run --rm -it ubuntu bash', 'docker'],
  ['docker --context x build .', 'docker'],
  ['docker buildx build .', 'docker'],
  ['docker-compose up', 'docker'],
  ['sudo -u me docker build -t a .', 'docker'],
  ['npm install', 'install'],
  ['npm ci --prefix web', 'install'],
  ['pnpm add zod', 'install'],
  ['yarn', 'install'],
  ['bun i', 'install'],
  ['pip3 install torch', 'install'],
  ['python3 -m pip install torch', 'install'],
  ['uv pip install numpy', 'install'],
  ['sudo apt-get install -y ffmpeg', 'install'],
  ['npx create-next-app@latest web', 'install'],
  ['npx playwright install chromium', 'install'],
  ['npm run build', 'build'],
  ['npm --prefix web run build:prod', 'build'],
  ['pnpm --filter web build', 'build'],
  ['yarn build', 'build'],
  ['bun run build', 'build'],
  ['npx -y next@15 build', 'build'],
  ['pnpm exec vite build', 'build'],
  ['turbo run build --filter=web', 'build'],
  ['make -j8', 'build'],
  ['mkdir -p b && cd b && cmake .. && make', 'build'],
  ['cmake --build build -j', 'build'],
  ['./gradlew assembleDebug', 'build'],
  ['cargo +nightly build --release', 'build'],
  ['go build ./...', 'build'],
  ['out=$(npm run build)', 'build'],
  ['echo "done: $(make all)"', 'build'],
  ['echo `make all`', 'build'],
  ['bash -c "cd web && npm run build"', 'build'],
  ['(cd web; npm run build)', 'build'],
  ['case $x in a) make all;; esac', 'build'],
  ['cat <<EOF > a.txt\nhello\nEOF\nmake all', 'build'],
  ['npm test', 'test'],
  ['npm run test:unit', 'test'],
  ['bun test', 'test'],
  ['npx jest', 'test'],
  ['python -m pytest -q', 'test'],
  ['uv run --with x pytest', 'test'],
  ['cargo test', 'test'],
  ['go test ./...', 'test'],
  ['claude plugin test plugins/alan', 'test'],
  ['npx eslint .', 'lint'],
  ['eslint src --fix', 'lint'],
  ['npx tsc --noEmit', 'lint'],
  ['tsc -p tsconfig.json', 'lint'],
  ['npx playwright test', 'browser'],
  ['google-chrome --headless=new --screenshot x', 'browser'],
  ['chromium --headless --dump-dom http://localhost', 'browser'],
  ['ollama run llama3', 'model'],
  ['whisper a.wav --model large', 'model'],
  ['llama-cli -m a.gguf', 'model'],
]

const LIGHT = [
  'ls -la',
  'git status && git diff',
  'grep ffmpeg README.md',
  'grep -rn "npm run build" .',
  'echo "ffmpeg -i a b"',
  "echo 'make all'",
  'echo make all',
  'git commit -m "npm run build works; make test too"',
  'git commit -m "fix: x\n\nnpm install && make"',
  'cat ./ffmpeg/readme.txt',
  'ls /opt/blender/',
  'cat docker/build.sh',
  'ffmpeg -version',
  'ffmpeg --help',
  'ffmpeg -hide_banner -encoders',
  'ffprobe a.mp4',
  'which ffmpeg blender',
  'command -v docker',
  'docker ps',
  'docker compose logs -f',
  'docker compose down',
  'docker --version',
  'npm --version',
  'npm ls',
  'npm run dev',
  'npm view next version',
  'pnpm dev',
  'yarn dev',
  'bun run dev',
  'bun run scripts/build.ts',
  'node build.js',
  'pip list',
  'cargo --version',
  'cargo fmt',
  'cargo metadata',
  'make clean',
  'make -n all',
  './gradlew --version',
  './gradlew tasks',
  'go version',
  'tsc --version',
  'eslint src/a.ts src/b.ts',
  'python3 script.py',
  'google-chrome http://localhost',
  'ollama list',
  'claude plugin validate plugins/alan',
  'claude --version',
  'cat <<EOF > a.sh\nnpm run build\nmake all\nEOF',
  "cat <<'EOF' > a.sh\n$(make all)\nffmpeg -i a b\nEOF\nls",
  '# npm run build\nls',
  'for x in ffmpeg make; do echo "$x"; done',
  'case make in make) ls;; esac',
  '[[ $x == ffmpeg || make == $y ]] && ls',
  'echo $((make + 1))',
  'tools=(ffmpeg make docker)',
  'sed -i "s/make all/make test/" a.txt',
  'ls > make',
  'echo hi 2>&1 > docker',
]

test('heavy commands are seen, whatever stands around them', async () => {
  for (const [command, kind] of HEAVY) {
    expect(`${command} => ${classify(command)[0]?.kind}`).toBe(`${command} => ${kind}`)
  }
})

test('a heavy name in a string, a path or a question does not count', async () => {
  for (const command of LIGHT) {
    expect(`${command} => ${classify(command).length}`).toBe(`${command} => 0`)
  }
})

test('the pattern the engine tests first lets every heavy command in', async () => {
  for (const [command] of HEAVY) {
    expect(`${command} ${MAY_BE_HEAVY.test(command)}`).toBe(`${command} true`)
  }
  for (const command of ['ls -la', 'git status', 'cat a.txt | sort', 'rm -rf dist', 'python3 a.py']) {
    expect(MAY_BE_HEAVY.test(command)).toBe(false)
  }
})

test('the prefix goes before the program, after assignments and shell words', async () => {
  const at = (command: string) => command.slice(classify(command)[0]?.at)

  expect(at('cd x && FOO=1 make all')).toBe('make all')
  expect(at('FOO=1 timeout 60 make all')).toBe('timeout 60 make all')
  expect(at('time make all')).toBe('make all')
  expect(at('! make all')).toBe('make all')
  expect(at('exec make all')).toBe('make all')
  expect(at('out="$(make all)"')).toBe('make all)"')
  expect(at('npx jest')).toBe('npx jest')
})

test('it knows a capped command, a daemon and the GPU', async () => {
  expect(classify('systemd-run --user --scope -q -p MemoryMax=9G nice -n 5 make')[0]?.isCapped).toBe(true)
  expect(classify('make')[0]?.isCapped).toBe(false)
  expect(classify('docker run a')[0]?.canCap).toBe(false)
  expect(classify('eval "make all"')[0]?.canCap).toBe(false)
  expect(classify('ffmpeg -i a -c:v h264_nvenc b.mp4')[0]?.usesGpu).toBe(true)
  expect(classify('ffmpeg -i a b.mp4')[0]?.usesGpu).toBe(false)
})

test('broken shell text never throws or hangs', async () => {
  for (const command of ['make "', "make '", 'make $(', 'make `', 'make ${', 'make <<EOF', 'make )', 'make ((', 'make \\', '&& make |', 'make <', 'case make in']) {
    expect(Array.isArray(classify(command))).toBe(true)
  }
})
