/**
 * hud-glow-shots.mjs: how much a ship's display glows, measured (owner, 2026-12-22: the bloom on the display down to
 * a tenth of what it was). Each ship's cockpit alone on black (scripts/skiff-look.entry.ts), in each state, at a
 * phone's and a desktop's shape, drawn three times: with the glow as it was (share 1), as it is (HUD_GLOW,
 * src/lib/ships/look/hudGlow.ts) and with none. The glow is the light a picture has over the one with none, summed
 * over every pixel outside the display's own strokes (the texels it marks for the bloom); as it is over as it was
 * must be about a tenth. The strokes' own brightness is printed too, and a before | after picture kept for each.
 *
 * Nothing is fetched but this machine's dev server, and no socket is opened.
 *
 * Usage: start the dev server, then node scripts/hud-glow-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.env.SHOTS ?? process.argv[3] ?? '/tmp/hud-glow-shots'
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><style>@font-face{font-family:"Monaspace Krypton";src:url("/fonts/MonaspaceKrypton-Regular.woff") format("woff")}html,body{margin:0;height:100%;background:#000;overflow:hidden}#view{position:fixed;inset:0;width:100%;height:100%;display:block}</style></head><body><canvas id="view"></canvas><script type="module" src="/scripts/skiff-look.entry.ts"></script></body></html>'
const SIZES = ['390x844', '1440x900']
const pit = 'view=pit&sky=black&still=1&frames=30'
const STATES = [
  ['skiff-cruise', `${pit}&speed=24&step=2&head=0.8&target=-12`],
  ['skiff-burn', `${pit}&burn=1&speed=64&step=3&head=2.2&target=50`],
  ['skiff-stopped', `${pit}&speed=0&step=0&head=1.75`],
  ['sailfin-cruise', `${pit}&ship=sailfin&speed=18&step=2&head=0.8&target=-12`],
  ['sailfin-burn', `${pit}&ship=sailfin&burn=1&speed=36&step=3&head=2.2&target=50`],
  ['sailfin-low', `${pit}&ship=sailfin&speed=18&step=2&head=0.8&fuel=0.12&low=1`],
].filter(([name]) => !process.env.ONLY || process.env.ONLY.split(',').some((o) => name.startsWith(o)))
const SHARES = [['before', 'hudglow=1'], ['after', ''], ['none', 'hudglow=0']]

let bad = 0
const fail = (what) => { bad++; console.log(`FAIL ${what}`) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const [name, query] of STATES) for (const size of SIZES) {
  const [w, h] = size.split('x').map(Number)
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__skiff-look**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  await ctx.route(`${BASE}__blank`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0;background:#000"></body></html>' }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => fail(`[${name} ${size}] page error: ${e.message}`))
  const said = new Set()
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /shader|WebGL|GLSL|program/i.test(m.text()))) { const t = m.text(); if (!/ReadPixels|favicon/.test(t) && !said.has(t)) { said.add(t); fail(`[${name} ${size}] ${t.slice(0, 300)}`) } } })
  try {
    const files = {}
    let mask = ''
    for (const [when, extra] of SHARES) {
      await page.goto(`${BASE}__skiff-look?${query}${extra ? `&${extra}` : ''}`)
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 150_000 })
      files[when] = `${OUT}/${name}-${size}-${when}.png`
      await page.screenshot({ path: files[when] })
      const stats = await page.evaluate(() => window.__stats)
      if (stats.font === false) fail(`[${name} ${size}] the display's font did not load`)
      if (when === 'after') mask = await page.evaluate(() => window.__hudMask())
    }
    // The three pictures, read back in a plain page and summed there.
    await page.goto(`${BASE}__blank`)
    const urls = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, `data:image/png;base64,${readFileSync(f).toString('base64')}`]))
    const sums = await page.evaluate(async ({ urls, mask, w, h }) => {
      const read = async (url) => {
        const img = new Image(); img.src = url; await img.decode()
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const g = c.getContext('2d', { colorSpace: 'srgb' }); g.drawImage(img, 0, 0)
        return g.getImageData(0, 0, w, h).data
      }
      const lin = new Float64Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; lin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      const light = (d, i) => lin[d[i]] + lin[d[i + 1]] + lin[d[i + 2]]
      const before = await read(urls.before), after = await read(urls.after), none = await read(urls.none)
      let strokes = 0, glowBefore = 0, glowAfter = 0, onBefore = 0, onAfter = 0, onNone = 0, lit = 0, clipped = 0
      for (let p = 0; p < w * h; p++) {
        const i = p * 4
        if (mask[p] === '1') { strokes++; onBefore += light(before, i); onAfter += light(after, i); onNone += light(none, i); continue }
        const b = light(before, i) - light(none, i), a = light(after, i) - light(none, i)
        glowBefore += Math.max(0, b); glowAfter += Math.max(0, a)
        if (b > 0.002) lit++
        if (before[i] === 255 || before[i + 1] === 255 || before[i + 2] === 255) clipped++
      }
      return { strokes, glowBefore, glowAfter, onBefore, onAfter, onNone, lit, clipped }
    }, { urls, mask, w, h })
    const ratio = sums.glowBefore > 0 ? sums.glowAfter / sums.glowBefore : NaN
    const r3 = (n) => Math.round(n * 1000) / 1000
    console.log(`[${name} ${size}] glow outside the strokes: before ${r3(sums.glowBefore)}, after ${r3(sums.glowAfter)}, after / before ${r3(ratio)} | pixels the old glow reached ${sums.lit}, of them at full white in a channel ${sums.clipped} | strokes ${sums.strokes} px, their light: before ${r3(sums.onBefore / sums.strokes)}, after ${r3(sums.onAfter / sums.strokes)}, with no glow ${r3(sums.onNone / sums.strokes)}`)
    if (!(sums.strokes > 200)) fail(`[${name} ${size}] the display's strokes were not found (${sums.strokes})`)
    if (!(ratio > 0.05 && ratio < 0.15)) fail(`[${name} ${size}] the glow is not about a tenth of what it was: ${r3(ratio)}`)
    // Before and after, side by side.
    await page.setViewportSize({ width: w * 2 + 12, height: h })
    await page.setContent(`<body style="margin:0;background:#202020;display:flex;gap:12px"><img src="${urls.before}"><img src="${urls.after}"></body>`)
    await page.waitForFunction(() => [...document.images].every((i) => i.complete))
    await page.screenshot({ path: `${OUT}/${name}-${size}-before-after.png` })
  } catch (e) { fail(`[${name} ${size}] ${String(e).slice(0, 300)}`) }
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
