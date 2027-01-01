/**
 * orbit-shots.mjs: parking a Sailfin round a gravity well with `?orbits=1` (store/shipOrbit.ts, scene/OrbitTube.tsx),
 * at a desktop's 1440x900 and a phone's 412x915. For each size, in one flight:
 *
 * For each size, in one flight, in the lowest gear (the drag checks read the drawn camera and the walk's facing):
 *
 *   01-inside-behind-before     a steep pass through a tube on the left: inside it, not held (crossing at over 50 degrees)
 *   02-inside-behind-after-left a drag left there: the ship turns left, on screen and for itself
 *   03-far-seat                 straight down a fresh tube's line: the tube faded in, far out, from the seat
 *   04-near-behind              close on the tube, just before it holds
 *   05-docked-behind            held: the well chip's triangle has become the cyan orbit mark
 *   06-docked-seat              held, from the seat
 *   07-docked-seat-after-left   a drag left while held: turns left, still held
 *   08-left-seat                a gear up: away, the chip's triangle back
 *   09-near-behind-before       back in the lowest gear, near a fresh tube, outside it
 *   10-near-behind-after-left   a drag left there: turns left
 *
 * The page's clock is this script's. LOCAL only: a throwaway identity, every other host refused, every socket answered
 * here, nothing published. The well is this page's own (in the field and the drawing here), in no bag. It fails when the
 * ship is never held, drifts off its ring while held, or does not leave.
 *
 *   node scripts/orbit-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=desktop,phone  CORES=8
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'orbit-shots'
const SIZES = (process.env.SIZES ?? 'desktop,phone').split(',')
const CORES = Number(process.env.CORES ?? 8)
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
  const showAt = await page.evaluate(async (c) => (await import('/src/lib/ships/orbit.ts')).tubeShowAt(c), CORES)
  // A well, `ahead` on and `right` of where the ship looks, this page's own (in the field, the HUD chip's list): the last
  // one placed takes the place of the one before.
  const place = (ahead, right, id) => page.evaluate(async ([CORES, AHEAD, RIGHT, id]) => {
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    // Along the way the ship is going (its nose, from rest), and square to that.
    const d = walkLookDirection(), m = (await import('/src/store/walkFluid.ts')).fluidMotion(), sp = Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z)
    const f = sp > 1e-3 ? { x: m.velocity.x / sp, y: m.velocity.y / sp, z: m.velocity.z / sp } : d.forward
    const dot = d.right.x * f.x + d.right.y * f.y + d.right.z * f.z
    const r0 = { x: d.right.x - dot * f.x, y: d.right.y - dot * f.y, z: d.right.z - dot * f.z }, rn = Math.hypot(r0.x, r0.y, r0.z)
    const r = { x: r0.x / rn, y: r0.y / rn, z: r0.z / rn }
    const c = (k) => BigInt(Math.round(f[k] * AHEAD + r[k] * RIGHT))
    const at = { x: cs.cursor.x + c('x'), y: cs.cursor.y + c('y'), z: cs.cursor.z + c('z') }
    const w = { at, plane: cs.plane, cores: CORES, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'shots', id }
    const keep = () => {
      wellField.set([{ key: `${placementKey(w)}|1`, at, plane: cs.plane, cores: CORES, strength: 1, instant: true }], performance.now())
      if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'shots', wells: [w] }], version: s.version + 1 }))
    }
    clearInterval(window.__keep)
    keep(); window.__keep = setInterval(keep, 50)
    window.__well = at
    window.__wellKey = `${placementKey(w)}|1`
  }, [CORES, ahead, right, id])
  const state = () => page.evaluate(async () => {
    const o = await import('/src/store/shipOrbit.ts')
    const w = (await import('/src/store/walkFluid.ts')).fluidMotion(), a = window.__well
    const off = ['x', 'y', 'z'].map((k) => Number(w.anchor[k] - a[k]) + w.offset[k] * w.stepGibsons)
    const chip = document.querySelector('.statchip--aurora .orbitmark') !== null
    const f = (await import('/src/lib/walkEye.ts')).walkFacing.forward, vs = Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) || 1
    const crab = Math.acos(Math.max(-1, Math.min(1, (f.x * w.velocity.x + f.y * w.velocity.y + f.z * w.velocity.z) / vs))) * 180 / Math.PI
    return { held: o.orbitHeld(), fade: o.orbitTube.fade, edge: o.orbitTube.edge, R: o.orbitTube.R, d: Math.hypot(...off), speed: Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) * w.stepGibsons, chip, crab, mine: o.orbitTube.key === window.__wellKey, docked: o.useOrbitDocked.getState().docked }
  })
  const view = async (behind) => page.evaluate(async (behind) => {
    const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts')
    if (fv.following() !== behind) vt.pressView()
  }, behind)
  const shot = async (name, what) => {
    const s = await state()
    log(`${size} ${name}: ${what} (held ${s.held}, tube ${s.fade.toFixed(2)}, edge ${s.edge.toFixed(1)}, ${s.d.toFixed(1)} from the middle, ring ${s.R}, ${s.speed.toFixed(1)} g/s, chip orbit ${s.chip})`)
    await page.screenshot({ path: `${OUT}/${size}-${name}.png`, timeout: 180_000 })
    return s
  }
  // The drawn camera (the dev page's own handle on it) and the walk's facing: a turn's way on screen and for the ship.
  const pose = () => page.evaluate(async () => {
    const c = window.__camera, f = (await import('/src/lib/walkEye.ts')).walkFacing
    return { q: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w], fwd: [f.forward.x, f.forward.y, f.forward.z], right: [f.right.x, f.right.y, f.right.z] }
  })
  // The forward of camera `b` in camera `a`'s own frame: x below 0 is the screen's left.
  const onScreen = (a, b) => {
    const rot = ([x, y, z, w], v) => { const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x] }
    const inv = ([x, y, z, w]) => [-x, -y, -z, w]
    return rot(inv(a.q), rot(b.q, [0, 0, -1]))
  }
  const steer = async (label, name) => {
    const a = await pose()
    // A drag to the left (the mouse, or a finger on LOOK, feeds the same: lib/walkLook.ts).
    for (let i = 0; i < 6; i++) { await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).walkLookBy(-30, 0)); await run(50) }
    await run(100)
    const b = await pose()
    const x = onScreen(a, b)[0]
    const ship = b.fwd[0] * a.right[0] + b.fwd[1] * a.right[1] + b.fwd[2] * a.right[2]
    await shot(name, `${label}: after a drag left`)
    check(`${size}: ${label}: a drag left turns left on screen and for the ship`, x < -0.02 && ship < -0.02, `screen x ${x.toFixed(3)}, ship ${ship.toFixed(3)}`)
    // Back as it was.
    for (let i = 0; i < 6; i++) { await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).walkLookBy(30, 0)); await run(50) }
  }
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
  await view(true)
  await run(600)

  // A. A steep pass through a tube (aimed at 0.6 of its ring, on the left: it crosses the tube at over 50 degrees, so it is
  //    not held, and a drag left turns it further off the lane): inside the tube, not held, and a drag left there.
  await place(showAt + 20, -0.6 * ring, 'shots-a')
  let inside = false
  for (let i = 0; i < 400 && !inside; i++) { await run(50); const s = await state(); inside = s.mine && s.edge === 0 && !s.held && s.fade > 0.5 }
  check(`${size}: inside the tube before it holds`, inside)
  await shot('01-inside-behind-before', 'inside the tube, not held, before a drag left')
  await steer('inside the tube', '02-inside-behind-after-left')
  check(`${size}: a steep pass is not held`, !(await state()).held)
  await run(3000)

  // B. Straight down the line of a fresh well's tube from where it starts to show: seen far out, near, held (the
  //    chip's orbit mark), a drag left while held, then a gear up and away.
  await view(false)
  // A gear up and back, so the last tube has faded before the next well is set down.
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(2))
  await run(1800)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
  await run(1500)
  // From just inside where it shows: further out the well's own pull bends the line (as it always has) before its tube
  // is there to aim along.
  await place(showAt - 4, ring, 'shots-b')
  // Until it is this well's tube that shows (the last one's fades as it goes).
  for (let i = 0; i < 400; i++) { await run(50); const s = await state(); if (s.mine && s.fade >= 0.9) break }
  const far = await shot('03-far-seat', 'the tube faded in, far out, from the seat')
  check(`${size}: the tube shows far out (from ${showAt} from the middle)`, far.mine && far.fade >= 0.9 && !far.held && far.d > ring + 40 && far.d <= showAt + 1, `${far.d.toFixed(1)} from the middle`)
  await view(true)
  for (let i = 0; i < 400; i++) { await run(50); const s = await state(); if (s.held || (s.mine && s.edge < 6)) break }
  await shot('04-near-behind', 'close on the tube, just before it holds')
  let held = false
  for (let i = 0; i < 400 && !held; i++) {
    await run(50)
    const s = await state(); held = s.held
    if (i % 10 === 0) log(`${size}   d ${s.d.toFixed(1)} edge ${s.edge.toFixed(2)} tube ${s.fade.toFixed(2)} nose off the way ${s.crab.toFixed(1)} deg`)
  }
  check(`${size}: held`, held)
  await run(2500)
  const dock = await shot('05-docked-behind', 'docked: the chip\'s cyan orbit mark')
  check(`${size}: the chip shows the orbit mark while docked`, dock.held && dock.docked && dock.chip)
  await view(false)
  await run(1500)
  await shot('06-docked-seat', 'docked, from the seat')
  const rows = []
  for (let i = 0; i < 12; i++) { await run(250); rows.push(await state()) }
  const worst = Math.max(...rows.map((r) => Math.abs(r.d - r.R)))
  check(`${size}: on its ring while held`, rows.every((r) => r.held) && worst < 0.05, `worst ${worst.toFixed(4)}`)
  await steer('docked', '07-docked-seat-after-left')
  check(`${size}: still docked after the drag`, (await state()).held)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(2))
  await run(1200)
  const l = await shot('08-left-seat', 'a gear up: away, the chip\'s triangle back')
  check(`${size}: left, the orbit mark gone`, !l.held && !l.chip)

  // C. Back in the lowest gear, a fresh well ahead: near its tube (shown, not in it), a drag left.
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
  await view(true)
  await run(1500)
  await place(showAt - 20, ring + 30, 'shots-c')
  for (let i = 0; i < 200; i++) { await run(50); const s = await state(); if (s.mine && s.fade >= 0.9) break }
  const near = await shot('09-near-behind-before', 'near a tube, outside it, before a drag left')
  check(`${size}: near a shown tube, outside it`, near.mine && near.fade >= 0.9 && near.edge > 0 && !near.held, `edge ${near.edge.toFixed(1)}`)
  await steer('near the tube', '10-near-behind-after-left')
  writeFileSync(`${OUT}/${size}-orbit.json`, JSON.stringify(rows, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await fly(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
