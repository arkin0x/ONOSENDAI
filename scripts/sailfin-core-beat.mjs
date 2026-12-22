/**
 * sailfin-core-beat.mjs: the Sailfin's Glowcore from outside (scripts/skiff-look.entry.ts, view=core and view=chase),
 * measured in the finished picture over three breaths: the light of the whole stone (a box about it) and of five
 * points on its facets, each frame. It prints, for each, the softest and brightest, the biggest change between two
 * frames as a share of the swing (a switch shows as a few big changes, a breath as many small ones), and how closely
 * each point follows the whole stone (1 is in step). MEASURE=1 the measurements, at rest, at 18 and from 0 to 22;
 * CLIP=1 two breaths as clips, close and from the VIEW's distance; FAR=1 the stone at a few pixels, for flicker.
 *
 * Nothing is fetched but this machine's dev server, and no socket is opened.
 * Usage: start the dev server, then node scripts/sailfin-core-beat.mjs [http://localhost:5311/] [out dir]
 *   ENTRY=/scripts/other.entry.ts for another copy of the look page (the code from before, in another worktree).
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/sailfin-core-beat'
mkdirSync(OUT, { recursive: true })
const ENTRY = process.env.ENTRY ?? '/scripts/skiff-look.entry.ts'
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#view{position:fixed;inset:0;width:100%;height:100%;display:block}</style></head><body><canvas id="view"></canvas><script type="module" src="${ENTRY}"></script></body></html>`
const POINTS = '250,165;265,185;240,200;222,228;236,240', BOX = '180,110,300,275'
// Sixteen frames a second for the measurements; the speed as a share of the top speed (36): 18 is a half, 22 is 0.61.
const M = `&dt=0.0625&clip=200&pics=0&at=${POINTS}&box=${BOX}`
const JOBS = [
  ...(process.env.MEASURE === '1' ? [['rest', 480, 400, `view=core&speed=0${M}`], ['at-18', 480, 400, `view=core&power=1&speed=0.5${M}`], ['0-to-22', 480, 400, `view=core&power=1&ramp=0,0.61,6${M}`]] : []),
  ...(process.env.FAR === '1' ? [['far-rest', 390, 844, 'view=chase&speed=0&dt=0.0625&clip=200&pics=0&box=150,330,240,440'], ['far-0-to-22', 390, 844, 'view=chase&power=1&ramp=0,0.61,6&dt=0.0625&clip=200&pics=0&box=150,330,240,440']] : []),
  ...(process.env.CLIP === '1' ? [['clip-close', 480, 400, 'view=core&speed=0&clip=240'], ['clip-view', 390, 844, 'view=chase&speed=0&clip=240']] : []),
]
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let bad = 0
const all = {}
const read = (xs) => { const lo = Math.min(...xs), hi = Math.max(...xs), swing = hi - lo || 1; let most = 0, big = 0; for (let i = 1; i < xs.length; i++) { const d = Math.abs(xs[i] - xs[i - 1]) / swing; if (d > most) most = d; if (d > 0.2) big++ } return { lo, hi, most: Math.round(most * 100), big } }
const together = (a, b) => { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2 } return aa && bb ? Math.round((ab / Math.sqrt(aa * bb)) * 100) / 100 : 0 }
for (const [name, w, h, query] of JOBS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__skiff-look**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000); page.setDefaultNavigationTimeout(240_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && !/ReadPixels|favicon/.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 300)}`) } })
  try {
    await page.goto(`${BASE}__skiff-look?ship=sailfin&${query}`)
    await page.waitForFunction(() => window.__clip !== undefined, null, { timeout: 240_000 })
    const clip = await page.evaluate(() => window.__clip)
    const span = clip.at[clip.at.length - 1] - clip.at[0]
    const whole = read(clip.light)
    all[name] = { frames: clip.at.length, ms: span, whole, light: clip.light, points: clip.points }
    console.log(`[${name}] ${clip.at.length} frames over ${(span / 1000).toFixed(1)} s`)
    console.log(`[${name}] whole stone: softest ${whole.lo}, brightest ${whole.hi} (${(whole.hi / Math.max(1, whole.lo)).toFixed(2)} times); biggest change between two frames ${whole.most}% of the swing; changes over 20%: ${whole.big}`)
    console.log(`[${name}] whole stone, every fourth frame, as a share of its brightest: ${clip.light.filter((_, i) => i % 4 === 0).map((v) => Math.round((v / whole.hi) * 100)).join(' ')}`)
    const n = clip.points[0]?.length ?? 0
    for (let k = 0; k < n; k++) {
      const xs = clip.points.map((p) => p[k]), r = read(xs)
      console.log(`[${name}] point ${k + 1}: softest ${r.lo}, brightest ${r.hi} of 765; biggest change ${r.most}% of its swing; changes over 20%: ${r.big}; with the whole stone ${together(xs, clip.light)}`)
    }
    if (clip.pictures.length) {
      clip.pictures.forEach((p, i) => writeFileSync(`${OUT}/${name}-${String(i).padStart(3, '0')}.jpg`, Buffer.from(p.split(',')[1], 'base64')))
      const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${OUT}/${name}-%03d.jpg`, '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', `${OUT}/${name}.mp4`])
      if (made.status !== 0) console.log(`[${name}] no clip made: ${String(made.stderr ?? made.error ?? '').slice(0, 200)}`)
    }
  } catch (e) { bad++; console.log(`[${name}] FAIL ${String(e).slice(0, 300)}`) }
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/core-beat-${process.env.TAG ?? 'now'}.json`, JSON.stringify(all))
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
