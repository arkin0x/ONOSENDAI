/**
 * hover-entrants-models.mjs: APSIS and NOCTURNE as the game builds them (lib/ships/apsis/body.ts, nocturne/body.ts), each
 * alone over a plain track (scripts/hover-entrants-models.entry.ts): no game, no account, no socket.
 *   hero side rear top   at rest, from four sides
 *   chase                from behind at 200 g/s in a right turn, the right airbrake out, scraping the left lip
 *   tail                 the tail light from close behind, both airbrakes out
 *   under                from below, the track taken away: the carved hollow and its light
 *   run land             at speed under ACCEL; a hard landing
 *   seat seatrun seatwide   from the pilot's eye: at 128, at 256 turning with both airbrakes out, a wide look
 *   lite                 the light build (other people's)
 *   topgame toplow topturn sidegame   at the game's own size: from above at rest, floating low and squeezed, turning; from the side
 *   seatfwd seatup seatleft seatback seatdash   from the seat with the head turned; the Cyber Hornet's saddle beside them
 *   phone                the seats again at 412x915
 * and UNDERTOW's hero, chase and seat beside them. Each build's triangles, draws and box are printed.
 * Then the hotbar pictures from the ship bay (scripts/ship-icon.mjs, nothing written into src): icons/sheet.png.
 * Usage: node scripts/hover-entrants-models.mjs [http://localhost:5311/] [out dir] [names,comma,separated]; ICONS=0 leaves the bay out.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hover-entrants-shots'
const only = process.argv[4] ? process.argv[4].split(',') : null
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000}</style></head><body><canvas id="view" width="1000" height="625"></canvas><script type="module" src="/scripts/hover-entrants-models.entry.ts"></script></body></html>'
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
let bad = 0
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__hover-entrants**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  const page = await ctx.newPage(); page.setDefaultTimeout(240_000); page.setDefaultNavigationTimeout(240_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}`) })
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ReadPixels|\[vite\]|WebSocket/.test(m.text())) { bad++; console.log(`console: ${m.text().slice(0, 400)}`) } })
  await page.goto(`${BASE}__hover-entrants`)
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 240_000 })
  const run = { speed: 200, accel: 1, squeeze: 0.2, turn: 0.8, brakeR: 1 }
  const SHOTS = {
    hero: ['full', [9, 5.2, -13], [0, 1.2, -0.6], 36, {}],
    side: ['full', [26, 2.2, -0.6], [0, 1.6, -0.6], 34, {}],
    rear: ['full', [4.5, 4.6, 15], [0, 1.2, 1], 40, {}],
    chase: ['full', [0, 6.5, 19], [0, 1.5, -2], 42, { ...run, lip: 0.8, lipSide: -1 }, 40],
    tail: ['full', [0, 2.2, 13], [0, 1.2, 4], 40, { brakeL: 1, brakeR: 1 }],
    under: ['full', [5, -3.2, 7], [0, 1.2, 0.5], 50, { floor: false }],
    top: ['full', [0.01, 30, 0], [0, 0, 0], 36, { speed: 256, turn: -0.7 }, 40],
    run: ['full', [11, 4, -9], [0, 0.8, 2], 44, run, 50],
    land: ['full', [10, 3.2, 8], [0, 0.6, 2], 44, { speed: 120, squeeze: 1, float: 0.25 }, 30],
    seat: ['seat', 0, 0, 74, { speed: 128 }],
    seatrun: ['seat', 0, 0, 74, { speed: 256, turn: 0.8, brakeL: 1, brakeR: 1, lip: 1, lipSide: 1 }, 30],
    seatwide: ['seat', 0, 0, 100, { speed: 60, brakeL: 1 }],
    lite: ['lite', [9, 5.2, -13], [0, 1.2, -0.6], 36, {}],
    // at the game's own size, from above: at rest, floating low and squeezed, and in a turn (the field must stay under the hull)
    topgame: ['full', [0.01, 13, 0.6], [0, 0, 0.5], 40, { scale: 'game' }],
    toplow: ['full', [0.01, 11, 5], [0, 0, 0.6], 40, { scale: 'game', float: 0.08, squeeze: 0.8 }],
    topturn: ['full', [3, 10, 6], [0, 0, 0.3], 42, { scale: 'game', float: 0.3, speed: 180, turn: 0.8 }, 30],
    sidegame: ['full', [12, 1.1, 2], [0, 0.5, 0.5], 34, { scale: 'game', turn: 0.6, speed: 120 }, 30],
    // from the seat, the head turned (LOOK): forward, up, left, back; and down at the dash in a turn with an airbrake out
    seatfwd: ['seat', 0, 0, 74, { sky: true, speed: 128 }],
    seatup: ['seat', 0, 0, 74, { sky: true, speed: 128, dir: [0, 0.9, -1] }],
    seatleft: ['seat', 0, 0, 74, { sky: true, speed: 128, dir: [-1, -0.12, -0.25] }],
    seatback: ['seat', 0, 0, 74, { sky: true, speed: 128, dir: [0.35, -0.1, 1] }],
    seatdash: ['seat', 0, 0, 50, { speed: 200, turn: -0.8, brakeL: 1, dir: [-0.45, -0.62, -1] }, 30],
  }
  const SEATS = ['seatfwd', 'seatup', 'seatleft', 'seatback']
  const take = async (id, name) => {
    const [mode, at, look, fov, state, frames] = SHOTS[name]
    const png = await page.evaluate((a) => window.shot(...a), [id, mode, at, look, fov, state, frames ?? 1])
    writeFileSync(join(OUT, `${id}-${name}.png`), Buffer.from(png.split(',')[1], 'base64'))
  }
  for (const id of ['apsis', 'nocturne', 'undertow']) for (const mode of ['full', 'seat', 'lite']) console.log(JSON.stringify(await page.evaluate(([a, b]) => window.stats(a, b), [id, mode])))
  for (const id of ['apsis', 'nocturne']) for (const name of Object.keys(SHOTS)) if (!only || only.includes(name)) await take(id, name)
  for (const name of ['hero', 'chase', 'seat', 'topgame', 'toplow', 'topturn']) if (!only || only.includes(name)) await take('undertow', name)
  // the Cyber Hornet's saddle beside them, and the seats again at the phone's shape (412x915, a taller view)
  for (const name of SEATS) if (!only || only.includes(name)) await take('hornet', name)
  if (!only || only.includes('phone')) {
    await page.evaluate(() => window.size(412, 915))
    for (const id of ['apsis', 'nocturne', 'hornet']) for (const name of SEATS) { SHOTS[`${name}-phone`] = [...SHOTS[name]]; SHOTS[`${name}-phone`][3] = 97; await take(id, `${name}-phone`) }
    await page.evaluate(() => window.size(1000, 625))
  }
} catch (e) { bad++; console.log(`FAIL ${String(e).slice(0, 600)}`) }
await browser.close()
// The hotbar pictures, from the ship bay: the same camera, spot and angle as every ship's. Nothing is written into src.
if (process.env.ICONS !== '0' && !only) {
  const here = dirname(fileURLToPath(import.meta.url))
  const r = spawnSync(process.execPath, [join(here, 'ship-icon.mjs'), 'apsis', 'nocturne', 'undertow', 'sailfin', 'skiff'], { env: { ...process.env, OUT: join(OUT, 'icons'), KEEP: '1' }, encoding: 'utf8', timeout: 900_000 })
  console.log((r.stdout ?? '') + (r.stderr ?? ''))
  if (r.status !== 0) bad++
}
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
