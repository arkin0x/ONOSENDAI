/**
 * orbit-shots.mjs: parking a Sailfin round a gravity well with `?orbits=1` (store/shipOrbit.ts, scene/OrbitTube.tsx),
 * at a desktop's 1440x900 and a phone's 412x915. For each size, in one flight:
 *
 * The ship flies straight, in its lowest gear, down the line the tube shows: the well's centre RIGHT (its ring's radius,
 * by default) to the right of the line ahead, AHEAD on (three ring radii), so the line meets the ring along its lane.
 *
 *   01-approach-seat     lowest gear toward a well: the tube of blue triangles, from the seat
 *   02-approach-behind   the same moment from behind the ship
 *   03-caught-behind     just held: belly rolling to the core, the nearest triangles flashing
 *   04-orbit-behind      held and circling, from behind
 *   05-orbit-seat        held and circling, from the seat: the triangles point down at the core
 *   06-leave-seat        a gear up: away along the nose, rolling level
 *   07-leave-behind      the same a moment later, from behind
 *
 * The page's clock is this script's. LOCAL only: a throwaway identity, every other host refused, every socket answered
 * here, nothing published. The well is this page's own (in the field and the drawing here), in no bag. It fails when the
 * ship is never held, drifts off its ring while held, or does not leave.
 *
 *   node scripts/orbit-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=desktop,phone  CORES=1  AHEAD=<3 rings>  RIGHT=<1 ring>
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'orbit-shots'
const SIZES = (process.env.SIZES ?? 'desktop,phone').split(',')
const CORES = Number(process.env.CORES ?? 1)
// The ring's radius for the size (lib/ships/orbit.ts ringRadius), asked of the page below when not given.
let RIGHT = process.env.RIGHT ? Number(process.env.RIGHT) : null, AHEAD = process.env.AHEAD ? Number(process.env.AHEAD) : null
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`)

async function fly(size) {
  const phone = size === 'phone'
  const ctx = await browser.newContext(phone ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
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
  await page.clock.install({ time: new Date('2026-12-31T12:00:00Z') })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&orbits=1`)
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
    // Long flights here: the proofs are worked in this page as ever, but the shots' own clock outruns them.
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkLimits: false })
  })
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const seat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SAILFIN.itemId))
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  })
  check(`${size}: seated`, seat === 'sailfin', String(seat))
  check(`${size}: orbits switched on`, await page.evaluate(async () => (await import('/src/lib/ships/orbitSwitch.ts')).orbitsOn()))
  // Out in the open: this page's own ground cleared, never saved or sent; facing +Z.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (s) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  })
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const run = async (ms) => { for (let left = ms; left > 0; left -= 50) { await page.clock.fastForward(Math.min(50, left)); await rest(4) } }
  await run(2000)
  const ring = await page.evaluate(async (c) => (await import('/src/lib/ships/orbit.ts')).ringRadius(c), CORES)
  RIGHT ??= ring; AHEAD ??= 3 * ring
  // The well, ahead and to the right of where the ship looks, this page's own.
  await page.evaluate(async ([CORES, AHEAD, RIGHT]) => {
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const d = walkLookDirection(), f = d.forward, r = d.right
    const c = (k) => BigInt(Math.round(f[k] * AHEAD + r[k] * RIGHT))
    const at = { x: cs.cursor.x + c('x'), y: cs.cursor.y + c('y'), z: cs.cursor.z + c('z') }
    const w = { at, plane: cs.plane, cores: CORES, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'shots', id: 'shots' }
    const keep = () => {
      wellField.set([{ key: `${placementKey(w)}|1`, at, plane: cs.plane, cores: CORES, strength: 1, instant: true }], performance.now())
      if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'shots', wells: [w] }], version: s.version + 1 }))
    }
    keep(); window.__keep = setInterval(keep, 50)
    window.__well = at
  }, [CORES, AHEAD, RIGHT])
  log(`${size}: a ${CORES}-core well, ring ${ring}, ${RIGHT} right of the line, ${AHEAD} ahead`)
  const state = () => page.evaluate(async () => {
    const o = await import('/src/store/shipOrbit.ts')
    const w = (await import('/src/store/walkFluid.ts')).fluidMotion(), a = window.__well
    const off = ['x', 'y', 'z'].map((k) => Number(w.anchor[k] - a[k]) + w.offset[k] * w.stepGibsons)
    return { held: o.orbitHeld(), fade: o.orbitTube.fade, R: o.orbitTube.R, d: Math.hypot(...off), speed: Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) * w.stepGibsons }
  })
  const view = async (behind) => page.evaluate(async (behind) => {
    const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts')
    if (fv.following() !== behind) vt.pressView()
  }, behind)
  const shot = async (name, what) => {
    const s = await state()
    log(`${size} ${name}: ${what} (held ${s.held}, tube ${s.fade.toFixed(2)}, ${s.d.toFixed(2)} from the middle, ring ${s.R}, ${s.speed.toFixed(2)} g/s)`)
    await page.screenshot({ path: `${OUT}/${size}-${name}.png`, timeout: 180_000 })
    return s
  }
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
  // Until the tube has faded in (a small well's shows only once you are inside its reach), the page's clock held while it draws.
  for (let i = 0; i < 300 && (await state()).fade < 0.9; i++) await run(50)
  const a = await shot('01-approach-seat', 'lowest gear toward the well, from the seat')
  check(`${size}: the tube shows in the lowest gear before it is held`, a.fade >= 0.9 && !a.held)
  await view(true)
  await run(400)
  await shot('02-approach-behind', 'the same from behind')
  let held = (await state()).held
  for (let i = 0; i < 300 && !held; i++) { await run(50); held = (await state()).held }
  check(`${size}: held`, held)
  await run(250)
  await shot('03-caught-behind', 'just held')
  await run(6000)
  const o = await shot('04-orbit-behind', 'circling, from behind')
  const rows = []
  for (let i = 0; i < 20; i++) { await run(250); rows.push(await state()) }
  const worst = Math.max(...rows.map((r) => Math.abs(r.d - r.R)))
  check(`${size}: on its ring while held`, held && rows.every((r) => r.held) && worst < 0.05, `worst ${worst.toFixed(4)}`)
  void o
  await view(false)
  await run(1500)
  await shot('05-orbit-seat', 'circling, from the seat')
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(2))
  await run(450)
  const l = await shot('06-leave-seat', 'a gear up, rolling level')
  check(`${size}: left`, !l.held)
  await view(true)
  await run(1200)
  await shot('07-leave-behind', 'away, from behind')
  writeFileSync(`${OUT}/${size}-orbit.json`, JSON.stringify(rows, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await fly(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
