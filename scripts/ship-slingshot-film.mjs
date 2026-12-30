/**
 * ship-slingshot-film.mjs: a Sailfin flying past a gravity well with `?shipwells=1` (store/shipWells.ts), slung past its
 * top speed and easing back, as a frame sequence at a phone's 390 and a desktop's 1440.
 *
 * The page's clock is this script's: each frame is 1000 / FPS ms of flight however long it takes to draw. LOCAL only: a
 * throwaway identity, every other host refused, every socket answered here, nothing published. The well is this page's
 * own (put in the field and the drawing here), in no bag.
 *
 *   node scripts/ship-slingshot-film.mjs http://localhost:5300/ <out dir>
 *   SIZES=phone,desktop  FPS=6  SECONDS=12  SHIP=sailfin  VIEW=behind|seat  CORES=8  AHEAD=120  RIGHT=22
 *
 * It fails when the ship never tops its own speed, is never back at it by the end, or goes into the core.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'ship-slingshot-film'
const SIZES = (process.env.SIZES ?? 'phone,desktop').split(','), FPS = Number(process.env.FPS ?? 6), SECONDS = Number(process.env.SECONDS ?? 12)
const SHIP = process.env.SHIP ?? 'sailfin', VIEW = process.env.VIEW ?? 'behind'
const CORES = Number(process.env.CORES ?? 8), AHEAD = Number(process.env.AHEAD ?? 120), RIGHT = Number(process.env.RIGHT ?? 22)
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`)

async function film(size) {
  const phone = size === 'phone'
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`console: ${m.text().slice(0, 400)}`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.clock.install({ time: new Date('2026-12-30T12:00:00Z') })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&shipwells=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  })
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const seat = await page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(shipKind(id).itemId))
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  }, SHIP)
  check(`${size}: seated`, seat === SHIP, String(seat))
  const on = await page.evaluate(async () => (await import('/src/lib/ships/wellsSwitch.ts')).shipWellsOn())
  check(`${size}: wells on ships switched on`, on === true)
  // Out in the open: this page's own ground cleared, never saved or sent; facing +Z.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (s) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  })
  if (VIEW === 'behind') await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const run = async (ms) => { for (let left = ms; left > 0; left -= 50) { await page.clock.fastForward(Math.min(50, left)); await rest(4) } }
  await run(3000)
  // The well, ahead and to the right of where the ship looks, this page's own.
  const placed = await page.evaluate(async ([CORES, AHEAD, RIGHT]) => {
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const d = walkLookDirection(), f = d.forward, r = d.right
    const c = (k) => BigInt(Math.round(f[k] * AHEAD + r[k] * RIGHT))
    const at = { x: cs.cursor.x + c('x'), y: cs.cursor.y + c('y'), z: cs.cursor.z + c('z') }
    const w = { at, plane: cs.plane, cores: CORES, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'film', id: 'film' }
    const keep = () => {
      wellField.set([{ key: `${placementKey(w)}|1`, at, plane: cs.plane, cores: CORES, strength: 1, instant: true }], performance.now())
      if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'film', wells: [w] }], version: s.version + 1 }))
    }
    keep(); window.__keep = setInterval(keep, 50)
    window.__well = at
    return { forward: f, right: r }
  }, [CORES, AHEAD, RIGHT])
  log(`${size}: well placed, facing ${JSON.stringify(placed.forward)}`)
  await run(1500)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(9))
  const asked = await page.evaluate(async () => (await import('/src/store/useShip.ts')).useShip.getState().seated?.steps.at(-1) ?? 0)
  const rows = []
  let top = 0, near = Infinity
  const n = Math.round(SECONDS * FPS)
  for (let i = 0; i < n; i++) {
    await run(1000 / FPS)
    const s = await page.evaluate(async () => {
      const w = (await import('/src/store/walkFluid.ts')).fluidMotion(), a = window.__well
      const fl = (await import('/src/lib/ships/flight.ts')).shipFlight
      const off = ['x', 'y', 'z'].map((k) => Number(w.anchor[k] - a[k]) + w.offset[k] * w.stepGibsons)
      return { d: Math.hypot(...off), speed: fl.speed, asked: fl.asked, lent: (await import('/src/store/shipWells.ts')).lentNow(), pulled: (await import('/src/store/wellHold.ts')).wellHold.ship }
    })
    rows.push({ t: +(i / FPS).toFixed(2), ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v])) })
    top = Math.max(top, s.speed); near = Math.min(near, s.d)
    if (i % FPS === 0) log(`${size} ${(i / FPS).toFixed(1)} s: ${s.d.toFixed(1)} from the middle, ${s.speed.toFixed(1)} g/s, lent ${s.lent.toFixed(1)}, pulled ${s.pulled}`)
    await page.screenshot({ path: `${OUT}/${size}-${VIEW}-${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 85, timeout: 180_000 })
  }
  writeFileSync(`${OUT}/${size}-${VIEW}-flight.json`, JSON.stringify({ asked, rows }, null, 1))
  const end = rows.at(-1)
  check(`${size}: slung past its top speed`, top > asked + 4, `${top.toFixed(1)} over ${asked}`)
  check(`${size}: back at its own speed by the end`, end.speed < asked + 0.5, `${end.speed} g/s`)
  check(`${size}: never into the core`, near >= CORES + 1.5, `closest ${near.toFixed(1)}`)
  await ctx.close()
}

try { for (const s of SIZES) await film(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
