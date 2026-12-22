/**
 * scripts/vercel-ignore.sh against made-up histories: which merges into v2
 * build production. Exit 0 skips, 1 builds. The remote is a local repo (git's
 * insteadOf) and the live site is a stand-in `curl`, so nothing leaves the
 * machine.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const SCRIPT = join(ROOT, 'scripts/vercel-ignore.sh')
const GITHUB = 'https://github.com/arkin0x/ONOSENDAI.git'

let dir = ''
let origin = ''
const env = (more: Record<string, string> = {}): Record<string, string> => ({
  PATH: `${dir}/bin:${process.env.PATH}`, HOME: dir, LC_ALL: 'C',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${origin}.insteadOf`, GIT_CONFIG_VALUE_0: GITHUB,
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', ...more,
})
const git = (...args: string[]): string => execFileSync('git', args, { cwd: origin, env: env(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

/** A commit on v2 that writes (or with null removes) these files; its sha. */
let n = 0
function merge(files: Record<string, string | null>): string {
  for (const [path, text] of Object.entries(files)) {
    const at = join(origin, path)
    if (text === null) { rmSync(at); continue }
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, text)
  }
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', `merge ${++n}`)
  return git('rev-parse', 'HEAD')
}
/** What the live site answers for /version.json: a build, some other text, or null for no answer. */
function site(answer: string | null): void {
  const text = answer !== null && /^[0-9a-f]{40}$/.test(answer) ? JSON.stringify({ build: answer, minChainEpoch: 2 }) : answer
  writeFileSync(join(dir, 'bin/curl'), text === null ? '#!/bin/bash\nexit 22\n' : `#!/bin/bash\necho '${text}'\n`)
  chmodSync(join(dir, 'bin/curl'), 0o755)
}
/** Vercel's look at a commit: a clone ten deep, checked out at it, and the script. */
function look(sha: string, more: Record<string, string> = {}): { builds: boolean; said: string } {
  const clone = join(dir, `clone-${++n}`)
  git('branch', '-f', 'look', sha)
  execFileSync('git', ['clone', '-q', '--depth=10', '--branch', 'look', `file://${origin}`, clone], { env: env(), stdio: 'ignore' })
  const run = spawnSync('bash', [SCRIPT], { cwd: clone, env: env({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: sha, ...more }), encoding: 'utf8' })
  expect([0, 1]).toContain(run.status)
  return { builds: run.status === 1, said: run.stdout }
}

let live = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vercel-ignore-'))
  origin = join(dir, 'origin')
  mkdirSync(join(dir, 'bin'))
  mkdirSync(origin)
  git('init', '-q', '-b', 'v2')
  live = merge({ 'src/main.tsx': 'app 1', 'src/lib/__tests__/a.test.ts': 'test 1', 'scripts/x-shots.mjs': '1', 'package.json': '{}' })
  site(live)
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const TESTS = { 'src/lib/__tests__/a.test.ts': 'test 2' }
const APP = { 'src/main.tsx': 'app 2' }

describe('production, by what changed since the live build', () => {
  it('skips a merge of only tests, .github, notes and scripts', () => {
    const at = merge({ ...TESTS, 'src/test/helper.ts': '1', 'src/lib/tv/__tests__/deep/b.json': '1', '.github/workflows/suite.yml': '1', '.scratch/n.md': '1', 'README.md': '1', 'scripts/x-shots.mjs': '2' })
    expect(look(at)).toMatchObject({ builds: false, said: expect.stringContaining('only tests') })
  })
  it.each([
    'src/main.tsx', 'src/styles.css', 'src/lib/testKit.ts', 'src/lib/test/x.ts', 'src/lib/a.test.ts', 'src/store/fixtures/f.json', 'src/lib/seeds/__fixtures__/f.json', 'src/lib/x__tests__/y.ts',
    'public/logo.png', 'public/audio/CREDITS.md', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'vercel.json', '.gitignore', '.npmrc', 'NOTICE.md',
    'scripts/vercel-ignore.sh', 'tools/og-card.html', 'something/new.txt', 'src/lib/é.ts',
  ])('builds for %s, even beside a test', (path) => {
    expect(look(merge({ ...TESTS, [path]: 'changed' })).builds).toBe(true)
  })
  it('builds a merge of tests that follows an app change which never went live', () => {
    const app = merge(APP)
    const tests = merge(TESTS)
    expect(look(app)).toMatchObject({ builds: false, said: expect.stringContaining('v2 has moved on') })
    expect(look(tests)).toMatchObject({ builds: true, said: expect.stringContaining('src/main.tsx') })
    // And the next one, while that build runs or if it failed.
    expect(look(merge({ '.github/x': '1' })).builds).toBe(true)
  })
  it('skips again once the app change is live, however many skipped merges stand between', () => {
    site(merge(APP))
    for (let i = 0; i < 14; i++) merge({ 'src/lib/__tests__/a.test.ts': `again ${i}` })
    expect(look(git('rev-parse', 'HEAD')).builds).toBe(false)
  })
  it('builds when an app change was made and undone since: the first may be on its way to live', () => {
    merge(APP)
    merge({ 'src/main.tsx': 'app 1' })
    expect(look(merge(TESTS)).builds).toBe(true)
  })
  it('builds when an app file is removed, or moved in among the tests', () => {
    expect(look(merge({ 'src/main.tsx': null, 'src/lib/__tests__/main.tsx': 'app 1' })).builds).toBe(true)
  })
  it('sees an app change that came in through a merge commit', () => {
    git('checkout', '-q', '-b', 'side')
    merge(APP)
    git('checkout', '-q', 'v2')
    merge(TESTS)
    git('merge', '-q', '--no-ff', '-m', 'side in', 'side')
    expect(look(git('rev-parse', 'HEAD')).builds).toBe(true)
  })
})

describe('production, in doubt: builds', () => {
  it.each([['no answer', null], ['a page, not the file', '<!doctype html>'], ['a dev build', '{"build":"dev"}'], ['a commit nobody knows', 'f'.repeat(40)]])('the live site gives %s', (_, answer) => {
    site(answer)
    expect(look(merge(TESTS)).builds).toBe(true)
  })
  it('the same commit again (a redeploy), and an empty commit', () => {
    expect(look(live).builds).toBe(true)
    merge(TESTS)
    expect(look(merge({}))).toMatchObject({ builds: true, said: expect.stringContaining('changes no file') })
  })
  it('the live build is not in v2 (a preview promoted by hand), or newer than this commit', () => {
    git('checkout', '-q', '-b', 'other')
    const other = merge(APP)
    git('checkout', '-q', 'v2')
    site(other)
    expect(look(merge(TESTS)).builds).toBe(true)
  })
  it('GitHub does not answer, or the commit is not named', () => {
    const at = merge(TESTS)
    expect(look(at, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.file:///nowhere.insteadOf', GIT_CONFIG_VALUE_0: GITHUB }).builds).toBe(true)
    expect(look(at, { VERCEL_GIT_COMMIT_SHA: '' }).builds).toBe(true)
  })
})

describe('previews, as before', () => {
  it('build only when asked', () => {
    const at = merge(APP)
    expect(look(at, { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_MESSAGE: 'x' }).builds).toBe(false)
    expect(look(at, { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_MESSAGE: 'x [preview]' }).builds).toBe(true)
    expect(look(at, { VERCEL_ENV: '' }).builds).toBe(true)
  })
})

describe('what the script calls out of the site is out of it', () => {
  it('no app file, page or config takes anything from tests, scripts or notes', () => {
    const files = execFileSync('git', ['ls-files', '--', 'src', 'index.html', 'vite.config.ts', 'package.json', 'tsconfig.json', 'tsconfig.node.json', 'vercel.json'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
      .filter((f) => /\.(tsx?|css|html|json)$/.test(f) && !/(^|\/)__tests__\/|^src\/test\//.test(f) && existsSync(join(ROOT, f)))
    expect(files.length).toBeGreaterThan(500)
    // In quotes or in a stylesheet's url(): the comments name tests freely. Vitest's own setupFiles line is not the build's.
    const path = /(?:['"`]|url\()(?:[^'"`()\s]*\/)?(?:__tests__|(?:\.{1,2}|src)\/test|scripts|\.github|\.scratch)\/[^'"`)\s]*/g
    const takes = files.flatMap((f) => readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => !/^\s*setupFiles:/.test(l)).flatMap((l) => (l.match(path) ?? []).map((m) => `${f}: ${m}`)))
    expect(takes).toEqual([])
  })
  it('the build runs nothing from scripts/', () => {
    const scripts = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    for (const name of ['preinstall', 'install', 'postinstall', 'prepare', 'prebuild', 'build', 'postbuild', 'vercel-build']) expect(scripts[name] ?? '').not.toContain('scripts/')
  })
})
