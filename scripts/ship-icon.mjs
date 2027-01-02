/**
 * ship-icon.mjs: a ship's hotbar picture, taken in the ship bay (scripts/ship-icon.entry.ts has the bay's rules: one
 * camera that never moves, every ship on the same mark, zoom alone for size, the real black metal, clear behind).
 *
 * A NEW SHIP'S PICTURE IS ONE COMMAND:   node scripts/ship-icon.mjs <ship id>
 * It writes src/lib/ships/<ship id>/<ship id>.png (192 by 192, clear behind), which lib/ships/looks.ts imports as the
 * kind's `icon`. Several ids, or `all`, make several.
 *
 * It starts its own dev server and stops it again; nothing is fetched but this machine and no socket is opened.
 *   OUT=<dir>     also keep there: each picture large (768, the whole ship with its panel seams, no back light), and sheet.png, every ship at the sizes a slot is seen at
 *                 (38, 76 and 114 pixels) on the slot's plain, chosen and grayed-out grounds
 *   KEEP=1        write nothing into src/, only into OUT (for trying a change)
 *   TRY='rim=2;rim=3&wall=0.5'   with OUT: the sheet gets a row for each of these changes to the bay's lights, to compare
 *   BACK=1        with OUT: <id>-bay.png too, the bay's light drawn behind the ship, to see what the metal mirrors
 *   CAM='cx=40&cy=6&cz=-8'   added to every picture's address: the camera elsewhere (cx cy cz), for a look at one side (use with KEEP=1)
 *   INTO=<folder>  write each picture to <folder>/<id>.png instead: the Cyber Hornet's colorways (lib/ships/shipDef.ts HORNET_PAINTED),
 *                 INTO=src/lib/ships/hornet/paint node scripts/ship-icon.mjs hornetglow hornetvoid ... (lib/ships/looks.ts reads that folder)
 */
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = process.env.OUT ?? ''
if (OUT) mkdirSync(OUT, { recursive: true })
let ids = process.argv.slice(2)
if (!ids.length) { console.log('usage: node scripts/ship-icon.mjs <ship id> [<ship id> ...] | all'); process.exit(2) }

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5391, strictPort: false, host: '127.0.0.1', hmr: false } })
await server.listen()
const BASE = `http://127.0.0.1:${server.httpServer.address().port}/`
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}#view{display:block}</style></head><body><canvas id="view"></canvas><script type="module" src="/scripts/ship-icon.entry.ts"></script></body></html>'
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
/** The large picture's bay: its panels break the light up, so it takes more of it. */
const LARGE = 'strip=3&wall=0.45&floor=0.2'
/**
 * A ship's own setting of the bay's light, for the small picture: bright gold chrome takes less of the bay than the
 * black metal does, or it glows to a blur (TRIARCH: compared on the sheet with TRY, 2027-01-02).
 */
const OWN = { triarch: 'lit=0.2&glow=0.8' }
let bad = 0
const made = {}
async function take(id, query, size) {
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__ship-icon**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000); page.setDefaultNavigationTimeout(240_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${id}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ReadPixels|\[vite\]|WebSocket/.test(m.text())) { bad++; console.log(`[${id}] console: ${m.text().slice(0, 300)}`) } })
  try {
    // ?skiff=full: the full metal whatever this machine's pace (lib/ships/skiff/quality.ts).
    // &triarch=1: the bay holds the ship that is held back to previews too (lib/ships/triarch/flag.ts).
    await page.goto(`${BASE}__ship-icon?ship=${encodeURIComponent(id)}&triarch=1&skiff=full&size=${size}&${query}${process.env.CAM ? `&${process.env.CAM}` : ''}`)
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 240_000 })
    const got = await page.evaluate(() => ({ error: window.__error, stats: window.__stats, png: window.__png }))
    if (got.error) throw new Error(got.error)
    if (got.stats.parts.some((p) => p.includes(':SIMPLE:'))) throw new Error('the ship was drawn in the simple metal, not the full one')
    if (!/calm=0/.test(query) && got.stats.skyMetal > 0 && !got.stats.calmed) throw new Error('the hull panels were not left out: the metal shader no longer has the line the bay looks for (ship-icon.entry.ts PANELS)')
    return { png: Buffer.from(got.png.split(',')[1], 'base64'), stats: got.stats }
  } finally { await ctx.close() }
}
if (ids.length === 1 && ids[0] === 'all') {
  const kinds = [...readFileSync(join(ROOT, 'src/lib/ships/outside.ts'), 'utf8').matchAll(/\[(\w+)\.id\]:/g)].map((m) => m[1].toLowerCase())
  ids = kinds
}
for (const id of ids) {
  try {
    const { png, stats } = await take(id, `ss=4${OWN[id] ? `&${OWN[id]}` : ''}`, 192)
    const dir = process.env.INTO ? join(ROOT, process.env.INTO) : join(ROOT, 'src/lib/ships', id)
    if (process.env.INTO) mkdirSync(dir, { recursive: true })
    if (!existsSync(dir)) throw new Error(`no folder ${dir}`)
    if (!process.env.KEEP) writeFileSync(join(dir, `${id}.png`), png)
    made[id] = png
    console.log(`[${id}] ${png.length} bytes, lens ${stats.fov} degrees, ship ${stats.box.join(' x ')}, ${process.env.KEEP ? 'not written to src' : `written to ${dir.slice(ROOT.length + 1)}/${id}.png`}`)
    if (OUT) {
      writeFileSync(join(OUT, `${id}.png`), png)
      writeFileSync(join(OUT, `${id}-large.png`), (await take(id, `ss=2&calm=0&pool=0&glow=0&thin=0&${LARGE}`, 768)).png)
      if (process.env.BACK) writeFileSync(join(OUT, `${id}-bay.png`), (await take(id, `ss=2&back=1&calm=0&glow=0&thin=0&${LARGE}`, 768)).png)
    }
  } catch (e) { bad++; console.log(`[${id}] FAIL ${String(e).slice(0, 400)}`) }
}
for (const [n, extra] of (process.env.TRY ?? '').split(';').filter(Boolean).entries()) for (const id of Object.keys(made).filter((k) => !k.includes(' '))) {
  try { made[`${id} ${extra}`] = (await take(id, `ss=4&${extra}`, 192)).png; if (OUT) writeFileSync(join(OUT, `${id}-try${n}.png`), made[`${id} ${extra}`]) } catch (e) { bad++; console.log(`[${id} ${extra}] FAIL ${String(e).slice(0, 300)}`) }
}
// The sheet: each ship as a slot shows it. The grounds are the hotbar's own colours (src/styles.css .terrain-slot).
if (OUT && Object.keys(made).length) {
  const uri = (b) => `data:image/png;base64,${b.toString('base64')}`
  const cell = (b, px, how) => `<div class="slot ${how}" style="width:${px + 6}px;height:${px + 6}px"><img src="${uri(b)}" width="${px}" height="${px}">${how === 'out' ? '<i></i>' : ''}</div>`
  const rows = Object.entries(made).map(([id, b]) => `<tr><th>${id}</th>${[38, 76, 114].map((px) => `<td>${['', 'on', 'out'].map((how) => cell(b, px, how)).join('')}</td>`).join('')}</tr>`).join('')
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#05070b;color:#9ab;font:12px monospace;padding:16px}td,th{padding:8px 14px;vertical-align:middle;text-align:left}td{white-space:nowrap}
    .slot{display:inline-flex;align-items:center;justify-content:center;margin-right:10px;position:relative;background:rgba(6,12,10,0.92);box-shadow:inset 0 0 0 1px rgba(124,255,196,0.35)}
    .slot.on{background:linear-gradient(rgba(124,255,196,0.36),rgba(124,255,196,0.36)),rgba(6,12,10,0.92);box-shadow:inset 0 0 0 1px #b8ffe1}
    .slot.out img{opacity:0.3;filter:grayscale(1)} .slot.out i{position:absolute;inset:0;background:linear-gradient(to top right,transparent 47%,rgba(255,255,255,0.75) 47%,rgba(255,255,255,0.75) 53%,transparent 53%)}</style>
    <table><tr><th></th><th>38</th><th>76</th><th>114</th></tr>${rows}</table>`
  const ctx = await browser.newContext({ viewport: { width: 900, height: 120 + 150 * Object.keys(made).length }, deviceScaleFactor: 1 })
  const page = await ctx.newPage(); await page.setContent(html); await page.screenshot({ path: join(OUT, 'sheet.png'), fullPage: true }); await ctx.close()
}
await browser.close()
await server.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
