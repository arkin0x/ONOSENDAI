/**
 * default-hammer-shots.mjs - pictures of the default hammer (a design study, src/lib/blueprint/defaultHammerModel.ts)
 * drawn by the app's own code, on a page of its own (scripts/default-hammer-lab.entry.tsx; the app is not loaded).
 * Run a dev server (npx vite --port 5397), then:
 *   node scripts/default-hammer-shots.mjs http://127.0.0.1:5397/ <out folder> [only,names]
 * Nothing off this machine is reached.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:5397/').replace(/\/$/, '')
const OUT = process.argv[3] ?? '/tmp/default-hammer'
const ONLY = process.argv[4]?.split(',')
/** A screenshot of TERRAIN at 412 by 915 for the lying-on-the-ground sketch (GROUND_BG=file.png); without one that shot is skipped. */
const GROUND_BG = process.env.GROUND_BG
mkdirSync(OUT, { recursive: true })
const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
const PAGE = `<!doctype html><html><head><style>html,body{margin:0;background:#14171c}canvas{display:block}</style></head><body><div id="root"></div>${PREAMBLE}<script type="module" src="/scripts/default-hammer-lab.entry.tsx"></script></body></html>`

/** name, query. The eye's direction is from the model's middle; the head's striking face is at -X, the hook at +X (the views below were chosen before it was turned half round its haft). */
const SHOTS = [
  ['hammer-three-quarter', 'job=scene&show=hammer&dir=0.55,0.28,0.8&k=0.92&px=900&py=1100'],
  ['hammer-three-quarter-back', 'job=scene&show=hammer&dir=-0.6,0.3,-0.75&k=0.92&px=900&py=1100'],
  ['hammer-side', 'job=scene&show=hammer&dir=0,0.02,1&k=0.9&px=900&py=1100'],
  ['hammer-head-close', 'job=scene&show=hammer&dir=0.45,0.32,0.83&k=0.42&at=-0.4,4.3,0&px=1100&py=800'],
  ['hammer-head-close-hook', 'job=scene&show=hammer&dir=-0.7,0.25,0.66&k=0.42&at=-0.4,4.2,0&px=1100&py=800'],
  ['hammer-grip-close', 'job=scene&show=hammer&dir=0.5,0.2,0.84&k=0.42&at=0,-2.6,0&px=1100&py=800'],
  ['hammer-and-compiler', 'job=scene&show=both&dir=0.25,0.12,0.96&k=0.9&px=1300&py=1100'],
  ['hammer-and-compiler-side', 'job=scene&show=both&dir=0,0.02,1&k=0.9&px=1300&py=1100'],
  ...(GROUND_BG ? [['hammer-on-the-ground-412x915', 'job=ground&show=hammer&px=412&py=915&rx=-90&ry=' + (process.env.GROUND_RY ?? '-52') + '&dir=0.05,0.62,0.78&k=1.05&gx=' + (process.env.GROUND_X ?? '200') + '&gy=' + (process.env.GROUND_Y ?? '610') + '&gs=' + (process.env.GROUND_S ?? '230')]] : []),
  ['icon-768', 'job=thumb&show=hammer&' + (process.env.ICON ?? 'dir=0.25,0.45,0.85&k=0.5&at=2.3,3.75,0&roll=-40&px=768&py=768&fov=30')],
].filter(([n]) => !ONLY || ONLY.includes(n))

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1200 }, deviceScaleFactor: 1 })
  await ctx.route('**/*', (r) => (['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()))
  await ctx.addInitScript(() => { window.WebSocket = class { constructor() { throw new Error('no sockets on this page') } } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  if (GROUND_BG) await page.route(`${BASE}/__bg.png`, (r) => r.fulfill({ contentType: 'image/png', body: readFileSync(GROUND_BG) }))
  await page.route(`${BASE}/__default-hammer?*`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  for (const [name, query] of SHOTS) {
    await page.goto(`${BASE}/__default-hammer?${query}`, { timeout: 150_000 })
    await page.waitForFunction(() => window.__ready || window.__err, null, { timeout: 120_000 })
    const err = await page.evaluate(() => window.__err)
    if (err) throw new Error(err)
    await page.waitForTimeout(300)
    if (query.includes('job=thumb')) {
      // The hotbar picture: drawn large, brought down by halves to 192 as the Compiler's head is.
      const urls = await page.evaluate(async () => {
        const img = new Image(); img.src = window.__png; await img.decode()
        let from = img; const out = { 768: window.__png }
        for (const s of [384, 192]) { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, s, s); from = c; out[s] = c.toDataURL('image/png') }
        return out
      })
      for (const [s, u] of Object.entries(urls)) writeFileSync(`${OUT}/default-hammer-head-${s}.png`, Buffer.from(u.slice(u.indexOf(',') + 1), 'base64'))
    } else {
      const size = (k, d) => Number(new URLSearchParams(query).get(k) ?? d)
      const w = size('px', 900)
      await page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: 0, width: w, height: size('py', w) }, timeout: 120_000 })
    }
    console.log('shot', name)
  }
} finally { await browser.close() }
