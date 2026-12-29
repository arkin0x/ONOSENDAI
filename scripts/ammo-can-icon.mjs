/**
 * ammo-can-icon.mjs - draws the Ammo Can's picture in the bag (src/assets/ammo-can.png) from its own model
 * (src/lib/ships/ammoCanModel.ts), as scripts/aurora-icon.mjs draws the Aurora's.
 * Run a dev server (npm run dev), then: node scripts/ammo-can-icon.mjs http://127.0.0.1:5173/ [out.png] [query]
 * The drawing itself is scripts/ammo-can-icon.entry.tsx, served by the dev server; `query` passes it another view
 * (dir=x,y,z where the eye is, k= how close, up= the picture's middle moved up, size=) to try.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:5173/').replace(/\/$/, '')
// A folder (as scripts are run on GitHub, onosendai-shots: "shots") takes the picture as ammo-can.png inside it.
const OUT_ARG = process.argv[3] ?? 'src/assets/ammo-can.png'
const OUT = /\.png$/i.test(OUT_ARG) ? OUT_ARG : `${OUT_ARG.replace(/\/$/, '')}/ammo-can.png`
if (OUT !== OUT_ARG) mkdirSync(OUT_ARG, { recursive: true })
const QUERY = process.argv[4] ?? ''
// The React plugin's preamble, which the dev server writes into its own index.html and this page has to carry itself.
const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })).newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  // A page of its own with only the drawing on it (the app is not loaded).
  await page.route(`${BASE}/__ammo-can-icon?*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>${PREAMBLE}<script type="module" src="/scripts/ammo-can-icon.entry.tsx"></script></body></html>` }))
  await page.goto(`${BASE}/__ammo-can-icon?${QUERY}`)
  await page.waitForFunction(() => typeof window.__icon === 'string' || window.__err, null, { timeout: 120_000 })
  const err = await page.evaluate(() => window.__err)
  if (err) throw new Error(err)
  const url = await page.evaluate(() => window.__icon)
  writeFileSync(OUT, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  console.log(`wrote ${OUT}`)
} finally { await browser.close() }
