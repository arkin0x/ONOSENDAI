/// <reference types="vitest/config" />
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { resolveVersion, simpleVersion, UNVERSIONED } from './src/lib/version'
import { ROUTE_PAGES, withCard } from './src/lib/routeCard'
import { VERSION_FILE, versionFileOf } from './src/lib/chainRulesEpoch'

/**
 * cyberspace-core's own import of its version 1 hop list resolves to a guard,
 * so the 97 KB gzipped list stays out of the first load and out of the workers
 * (lib/v1HopListGuard). Tests load core as it is, with its real default; a test
 * holds every call in the app to passing its own list (lib/__tests__/v1HopList).
 */
function v1HopListGuard(): Plugin {
  const guard = fileURLToPath(new URL('./src/lib/v1HopListGuard.ts', import.meta.url))
  return {
    name: 'onosendai-v1-hop-list-guard',
    enforce: 'pre',
    resolveId(source, importer) {
      return source === './grandfathered_v1_hops.js' && importer && /cyberspace-core[\\/]dist[\\/]/.test(importer) ? guard : null
    },
  }
}

/** tv.html and workshop.html: the built page with each route's link preview, served at /tv and /workshop (src/lib/routeCard.ts). */
function routeCards(): Plugin {
  return {
    name: 'onosendai-route-cards',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html']
      if (!page || page.type !== 'asset') throw new Error('routeCards: no index.html in the bundle')
      for (const [fileName, card] of ROUTE_PAGES) this.emitFile({ type: 'asset', fileName, source: withCard(String(page.source), card) })
    },
  }
}

/**
 * The app's chunk (src/boot.tsx), fetched and compiled while main.tsx waits on
 * IndexedDB, instead of only after. main.tsx imports it dynamically, once the
 * records that moved out of localStorage are read (lib/kvStore.ts), and Vite
 * asks for a dynamic import's files only when the import runs: on a phone
 * after a deploy that put the download of the whole app behind the database.
 * A modulepreload link fetches and compiles a module without running it, so
 * nothing in it reads a record early. Its CSS is preloaded too, with
 * crossorigin, as Vite's own loader asks for it (a mismatch fetches it twice).
 */
function bootPreload(): Plugin {
  return {
    name: 'onosendai-boot-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
        const isBoot = (id: string | null | undefined): boolean => /[\\/]src[\\/]boot\.tsx(\?.*)?$/.test(id ?? '')
        const boot = chunks.find((c) => c.type === 'chunk' && (isBoot(c.facadeModuleId) || (c.isDynamicEntry && c.moduleIds.some(isBoot))))
        if (!boot || boot.type !== 'chunk') throw new Error(`bootPreload: no chunk for src/boot.tsx in the bundle (${chunks.map((c) => c.fileName + ':' + (c.type === 'chunk' ? c.facadeModuleId : '')).join(', ').slice(0, 600)})`)
        const js = new Set<string>()
        const css = new Set<string>()
        const walk = (fileName: string): void => {
          if (js.has(fileName)) return
          const c = bundle[fileName]
          if (!c || c.type !== 'chunk') return
          js.add(fileName)
          for (const f of c.viteMetadata?.importedCss ?? []) css.add(f)
          for (const f of c.imports) walk(f)
        }
        walk(boot.fileName)
        const has = (f: string): boolean => html.includes(`/${f}"`)
        return [
          ...[...js].filter((f) => !has(f)).map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${f}` }, injectTo: 'head' as const })),
          ...[...css].filter((f) => !has(f)).map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: true, href: `/${f}` }, injectTo: 'head' as const })),
        ]
      },
    },
  }
}

/**
 * The composer's WebGL2 check, answered without a throwaway context.
 * @react-three/postprocessing's EffectComposer asks three-stdlib's
 * isWebGL2Available() whether it may multisample, and that creates a canvas
 * and a whole second WebGL2 context just to ask, then loses it: a long task
 * at boot (about 300 ms in an earlier headless profile; on Windows a context
 * is an ANGLE/D3D context). The answer is already known when it asks: three
 * r163 and later render with WebGL2 only, and the composer mounts inside a
 * running renderer (arkinox, 2026-10-20: the laptop "still isn't great").
 *
 * Build only: in dev the package is pre-bundled, out of reach of transforms,
 * and one probe per page load is fine there. A dependency upgrade that moves
 * or changes the line only warns, deliberately: it costs speed, never
 * correctness, so it should not block a deploy.
 */
function composerKnowsWebGL2(): Plugin {
  const CALL = 'const webGL2Available = isWebGL2Available();'
  let replaced = false
  return {
    name: 'onosendai-composer-webgl2',
    apply: 'build',
    transform(code, id) {
      if (!/@react-three[\\/]postprocessing[\\/]dist[\\/]EffectComposer\.js$/.test(id)) return null
      if (!code.includes(CALL)) return null
      replaced = true
      return { code: code.replace(CALL, 'const webGL2Available = true;'), map: null }
    },
    buildEnd(error) {
      // A build that failed before reaching the composer has a real error to read.
      if (!error && !replaced) this.warn('composerKnowsWebGL2: never found isWebGL2Available() in @react-three/postprocessing\'s EffectComposer.js; the throwaway WebGL2 context is back. Update or remove this plugin.')
    },
  }
}

/**
 * version.json: the build id and the chain epoch this deploy requires, which
 * every open tab reads to learn whether it may still move (src/lib/chainRulesEpoch.ts,
 * src/lib/versionGate.ts). Emitted beside index.html by the build and served
 * by the dev server, so both answer the way a deploy does. vercel.json keeps
 * it out of every cache.
 */
function versionFile(build: string): Plugin {
  const source = `${JSON.stringify(versionFileOf(build))}\n`
  return {
    name: 'onosendai-version-file',
    configureServer(server) {
      server.middlewares.use(`/${VERSION_FILE}`, (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-store')
        res.end(source)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: VERSION_FILE, source })
    },
  }
}

/** The commit being built, which is the build's id: Vercel's variable, else git's, else "dev". */
function buildId(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA
  try { return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev' } catch { return 'dev' }
}

/** The subject of the commit being built: Vercel's variable, else git's. */
function commitMessage(): string | null {
  if (process.env.VERCEL_GIT_COMMIT_MESSAGE) return process.env.VERCEL_GIT_COMMIT_MESSAGE
  try { return execSync('git log -1 --format=%s', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
}

const BUILD = process.env.VITEST ? 'test' : buildId()

/** The app's simple version (src/lib/version.ts simpleVersion), from package.json: "2.1.0" is 2.1. Empty when it is not plain numbers. */
const APP_VERSION = simpleVersion((JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }).version) ?? ''

// Vercel's deployment environment ('preview', 'production', or unset off Vercel) as import.meta.env.VITE_VERCEL_ENV:
// a preview grants a Compiler to test with, a production deployment never does, whatever its address
// (src/lib/blueprint/devGrant.ts). Vite reads VITE_ variables from the environment once this config has loaded.
if (process.env.VERCEL_ENV && !process.env.VITE_VERCEL_ENV) process.env.VITE_VERCEL_ENV = process.env.VERCEL_ENV

export default defineConfig(async () => ({
  plugins: [react(), routeCards(), composerKnowsWebGL2(), versionFile(BUILD), v1HopListGuard(), bootPreload()],
  define: {
    // The same id version.json names, so a tab can tell a newer deploy from its own.
    __ONOSENDAI_BUILD__: JSON.stringify(BUILD),
    // Tests never reach the network for a number; the build and the dev
    // server ask GitHub once (see src/lib/version.ts).
    __ONOSENDAI_VERSION__: JSON.stringify(process.env.VITEST ? UNVERSIONED : await resolveVersion(process.env, commitMessage())),
    // The simple version people see (2.1, 2.2, ...), bumped once per UPGRADE
    // ANNOUNCEMENT: the menu's footer, TV's marquee and its WELCOME screen.
    __ONOSENDAI_APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  // cyberspace-core is a file: dependency, so it resolves through a symlink.
  // Excluding it from pre-bundling keeps edits to the core package live in dev
  // instead of being frozen into an optimized bundle.
  optimizeDeps: {
    exclude: ['cyberspace-core'],
  },
  build: {
    // The oldest browser the app runs on is Safari 15.4 (iOS and iPadOS 15.4),
    // the README's "Browsers" section says why. Naming it here makes esbuild
    // write what that Safari lacks in a form it has: a class static block as
    // plain assignments, a regex lookbehind as new RegExp (which then fails
    // only where it runs, never the whole file at parse time), and in the CSS
    // the -webkit- prefixes Safari still needs, -webkit-backdrop-filter above
    // all, which Safari before 18 reads instead of backdrop-filter. The
    // stylesheet follows this target too (build.cssTarget defaults to it).
    // index.html's preflight turns away anything older, in plain words.
    target: ['es2022', 'safari15.4', 'ios15.4'],
    // Add build hash to filenames for cache busting
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
  worker: {
    format: 'es',
    plugins: () => [v1HopListGuard()],
  },
  test: {
    // Tests never touch a live relay: a WebSocket opened in one fails it (src/test/noNetwork.ts).
    setupFiles: ['src/test/noNetwork.ts', 'src/test/fluidWalkOff.ts'],
    // HOSAKA, in tests, is one that cannot be reached (src/test/noNetwork.ts
    // answers it so, without a connection): every move is routed locally, as
    // the app does when HOSAKA is down, and nothing asks the real one.
    //
    // The browsers the layout tests start measure text as wide as a real phone does (.github/suite/fonts.conf); a bare Linux
    // server's own monospace is a sixth narrower, and hid cut text. Only Linux reads FONTCONFIG_FILE.
    env: { VITE_HOSAKA_URL: 'http://127.0.0.1:9', FONTCONFIG_FILE: fileURLToPath(new URL('./.github/suite/fonts.conf', import.meta.url)) },
  },
}))
