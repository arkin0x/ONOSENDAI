/**
 * skiff-look-shots.mjs: the black-metal Skiff alone (scripts/skiff-look.entry.ts), no app round it: every side of the
 * ship, its fire at rest, cruising and on the afterburner, the simple look for a weak phone, the light ship for other
 * people's, the cockpit and its display at a phone's and a desktop's shape, and the hotbar picture (icon.png, 192 by
 * 192, clear behind: the file kept at src/lib/ships/skiff/skiff.png).
 *
 * Nothing is fetched but this machine's dev server, and no socket is opened.
 *
 * Usage: start the dev server, then node scripts/skiff-look-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/skiff-look-shots'
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#view{position:fixed;inset:0;width:100%;height:100%;display:block}</style></head><body><canvas id="view"></canvas><script type="module" src="/scripts/skiff-look.entry.ts"></script></body></html>'
const W = '1440x900', P = '390x844'
const JOBS = [
  ['front', W, 'view=front'], ['rear', W, 'view=rear'], ['side', W, 'view=side'], ['close', W, 'view=close'],
  ['back-rest', W, 'view=back&power=0'], ['back-cruise', W, 'view=back&power=0.75'], ['back-burn', W, 'view=back&power=1&burn=1'], ['back-flash', W, 'view=back&power=1&flash=1'],
  ['backlow-burn', W, 'view=backlow&power=1&burn=1'], ['back-empty', W, 'view=back&off=1'],
  ['chase-phone', P, 'view=chase&power=0.75'],
  ['front-simple', W, 'view=front&simple=1'], ['rear-simple', W, 'view=rear&simple=1'],
  ['front-lite', W, 'view=front&lite=1'], ['rear-lite', W, 'view=rear&lite=1'],
  ['pit-desktop', W, 'view=pit&target=18&head=0.8'], ['pit-phone', P, 'view=pit&target=-12&head=0.8'], ['pit-burn-phone', P, 'view=pit&burn=1&speed=64&head=2.2&target=50'], ['pit-burn-same', P, 'view=pit&burn=1&speed=64&head=0.8&target=-12'],
  ['pit-phone-simple', P, 'view=pit&simple=1&head=0.8'], ['pit-side', '844x390', 'view=pit&head=0.8&target=5'],
  ['icon', '192x192', 'view=icon'], ['icon-48', '48x48', 'view=icon'],
].filter(([name]) => !process.env.ONLY || process.env.ONLY.split(',').includes(name))
let bad = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const [name, size, query] of JOBS) {
  const [w, h] = size.split('x').map(Number)
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__skiff-look**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const said = new Set()
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /shader|WebGL|GLSL|program/i.test(m.text()))) { const t = m.text(); if (!/ReadPixels|favicon/.test(t) && !said.has(t)) { said.add(t); bad++; console.log(`[${name}] console: ${t.slice(0, 1500)}`) } } })
  try {
    await page.goto(`${BASE}__skiff-look?${query}`)
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 150_000 })
    await page.screenshot({ path: `${OUT}/${name}.png`, omitBackground: name.startsWith('icon') })
    console.log(`[${name}] ${size} ${JSON.stringify(await page.evaluate(() => window.__stats))}`)
  } catch (e) { bad++; console.log(`[${name}] FAIL ${String(e).slice(0, 300)}`) }
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
