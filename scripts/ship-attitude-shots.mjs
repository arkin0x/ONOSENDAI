/**
 * ship-attitude-shots.mjs: a ship that flies as one whole attitude (store/shipAttitude.ts), parked round a gravity well
 * well-relative (store/shipOrbit.ts), RIGHT SHIP (hud/RightShipButton.tsx), with `?orbits=1`, at a desktop's 1440x900
 * and a phone's 412x915. For each size, in one flight, a Sailfin in the lowest gear:
 *
 *   01-docked-top-behind       a well set below the path: held on its upright ring, at the top, belly to the core
 *   02-docked-quarter-behind   a quarter round: nose down the ring, belly to the core, no world up
 *   03-docked-bottom-behind    the bottom of the ring: upside down to the world, still belly to the core
 *   04-docked-bottom-seat      the same from the seat
 *   05-docked-three-behind     three quarters round
 *   06-docked-bottom-after-left a drag left at the bottom: turns to the ship's left, on screen too, still held
 *   07-strafed-out-behind      the side thruster out across the tube: let go, outside it, the well pulling
 *   08-redocked-behind         pulled back in, held again by itself
 *   09-loop-nose-up            away from the well, the nose pitched up a quarter: straight up, no limit
 *   10-loop-upside-down        half a loop: upside down
 *   11-loop-nose-down          three quarters
 *   12-loop-home               the whole loop, home
 *   13-upside-down-after-left  half a loop again, then a drag left: to the ship's left, on screen too
 *   14-rightship-shown         RIGHT SHIP under the compass while tipped (clear of the compass and every chip)
 *   15-rightship-mid           pressed: part way round
 *   16-rightship-done          upright, the heading kept, the button LOCK UPRIGHT (unlocked)
 *
 * The page's clock is this script's. LOCAL only: a throwaway identity, every other host refused, every socket answered
 * here, nothing published. The well is this page's own, in no bag.
 *
 *   node scripts/ship-attitude-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=desktop,phone  CORES=8
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'orbit-shots'
const SIZES = (process.env.SIZES ?? 'desktop,phone').split(',')
const CORES = Number(process.env.CORES ?? 8)
// QUICK=1: docked at zero throttle, then RIGHT SHIP (its inline button, the Ctrl tap) only.
const QUICK = process.env.QUICK === '1'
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
  // Long legs round a held orbit: its path is worked exactly whatever the frame (lib/ships/orbit.ts advanceHold), so in bigger steps.
  const runLong = async (ms) => { for (let left = ms; left > 0; left -= 200) { await page.clock.fastForward(Math.min(200, left)); await rest(4) } }
  await run(2000)
  const ring = await page.evaluate(async (c) => (await import('/src/lib/ships/orbit.ts')).ringRadius(c), CORES)
  const showAt = await page.evaluate(async (c) => (await import('/src/lib/ships/orbit.ts')).tubeShowAt(c), CORES)
  // A well, `ahead` on and `right` of where the ship looks, this page's own (in the field, the HUD chip's list): the last
  // one placed takes the place of the one before.
  const place = (ahead, right, id, down = 0) => page.evaluate(async ([CORES, AHEAD, RIGHT, id, DOWN]) => {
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
    // Up, left-handed: nose x right.
    const u = { x: f.y * r.z - f.z * r.y, y: f.z * r.x - f.x * r.z, z: f.x * r.y - f.y * r.x }
    const c = (k) => BigInt(Math.round(f[k] * AHEAD + r[k] * RIGHT - u[k] * DOWN))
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
  }, [CORES, ahead, right, id, down])
  const state = () => page.evaluate(async () => {
    const o = await import('/src/store/shipOrbit.ts')
    const w = (await import('/src/store/walkFluid.ts')).fluidMotion(), a = window.__well
    const off = ['x', 'y', 'z'].map((k) => Number(w.anchor[k] - a[k]) + w.offset[k] * w.stepGibsons)
    const chip = document.querySelector('.statchip--aurora .orbitmark') !== null
    const f = (await import('/src/lib/walkEye.ts')).walkFacing.forward, vs = Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) || 1
    const crab = Math.acos(Math.max(-1, Math.min(1, (f.x * w.velocity.x + f.y * w.velocity.y + f.z * w.velocity.z) / vs))) * 180 / Math.PI
    const at = (await import('/src/store/shipAttitude.ts')).shipAtt
    const dn = Math.hypot(...off) || 1
    // The ship's top against the way out from the core (1: belly to the core), and against the world's up.
    const belly = (at.up[0] * off[0] + at.up[1] * off[1] + at.up[2] * off[2]) / dn
    return { att: at.on, up: [...at.up], nose: [...at.nose], belly, worldUp: at.up[1], eases: o.orbitEasesPull(), shows: document.querySelector('.rightship.is-on.is-right') !== null, held: o.orbitHeld(), fade: o.orbitTube.fade, edge: o.orbitTube.edge, R: o.orbitTube.R, d: Math.hypot(...off), speed: Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) * w.stepGibsons, chip, crab, mine: o.orbitTube.key === window.__wellKey, docked: o.useOrbitDocked.getState().docked }
  })
  const view = async (behind) => page.evaluate(async (behind) => {
    const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts')
    if (fv.following() !== behind) vt.pressView()
  }, behind)
  const shot = async (name, what) => {
    const s = await state()
    log(`${size} ${name}: ${what} (held ${s.held}, tube ${s.fade.toFixed(2)}, edge ${s.edge.toFixed(1)}, ${s.d.toFixed(1)} from the middle, ring ${s.R}, ${s.speed.toFixed(1)} g/s, chip orbit ${s.chip}, belly to core ${s.belly.toFixed(3)}, top up ${s.worldUp.toFixed(3)}, RIGHT SHIP ${s.shows})`)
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
  const turn = (yaw, pitch) => page.evaluate(async ([y, p]) => (await import('/src/store/shipAttitude.ts')).shipTurn(y, p), [yaw, pitch])
  const thr = (n) => page.evaluate(async (n) => (await import('/src/store/useShip.ts')).setThrottle(n), n)
  const side = (x) => page.evaluate(async (x) => (await import('/src/store/useShip.ts')).pushSide(x), x)
  await thr(1)
  await view(true)
  await run(600)
  // The menu's panels closed (a wide screen may open with them up), so the pictures are the flight's; the throttle set
  // again after (a menu over the walk lets everything go).
  await page.evaluate(() => { const m = document.querySelector('.hamburger-menu[aria-expanded="true"]'); if (m) m.click() })
  await run(500)
  await thr(1)
  await run(600)

  // A. A well set a ring's radius below the path, the path meeting its upright ring along its top: held, then round it.
  await place(showAt - 4, 0, 'shots-a', ring)
  let held = false
  for (let i = 0; i < 800 && !held; i++) { await run(50); held = (await state()).held }
  check(`${size}: held on an upright ring`, held)
  await run(2500)
  const top = await shot('01-docked-top-behind', 'docked at the top of an upright ring')
  // Any throttle: still held (owner, 2026-12-31), the engine silent.
  await thr(0)
  await run(4000)
  await shot('01b-docked-engine-off', 'docked, the engine off: still held, carried round')
  const zero = await page.evaluate(async () => ({ held: (await import('/src/store/shipOrbit.ts')).orbitHeld(), docked: (await import('/src/lib/ships/flight.ts')).shipFlight.docked }))
  await thr(3)
  await run(2000)
  const three = await page.evaluate(async () => (await import('/src/store/shipOrbit.ts')).orbitHeld())
  check(`${size}: docked at zero throttle and in the top gear, the engine silent`, zero.held && zero.docked && three, JSON.stringify({ zero, three }))
  await thr(1)
  if (!QUICK) {
  const pace = top.speed, quarter = ((Math.PI * ring) / 2 / Math.max(pace, 1e-6)) * 1000
  log(`${size}   pace ${pace.toFixed(2)} g/s, a quarter ${(quarter / 1000).toFixed(1)} s`)
  const docked = [top]
  await runLong(quarter)
  docked.push(await shot('02-docked-quarter-behind', 'docked, a quarter round'))
  await runLong(quarter)
  const bottom = await shot('03-docked-bottom-behind', 'docked at the bottom: upside down to the world, belly to the core')
  docked.push(bottom)
  await view(false)
  await run(300)
  await shot('04-docked-bottom-seat', 'docked at the bottom, from the seat')
  await view(true)
  await run(300)
  await steer('docked at the bottom of an upright ring', '06-docked-bottom-after-left')
  check(`${size}: still docked after the drag`, (await state()).held)
  await runLong(quarter - 2000)
  docked.push(await shot('05-docked-three-behind', 'docked, three quarters round (turned by the drag, still belly to the core)'))
  check(`${size}: belly to the core round the ring`, docked.slice(0, 3).every((s) => s.held && s.belly > 0.98) && docked[3].held, docked.map((s) => s.belly.toFixed(3)).join(' '))
  check(`${size}: at the bottom, upside down to the world`, bottom.worldUp < -0.9, bottom.worldUp.toFixed(3))

  // B. Strafed out across the tube on the side thruster: let go, outside it the well pulls (never left hanging), and it is
  //    held again by itself.
  await side(1)
  for (let i = 0; i < 200; i++) { await run(50); const s = await state(); if (!s.held && s.edge > 2) break }
  await side(0)
  let pulled = 0
  const out = await shot('07-strafed-out-behind', 'strafed out past the tube: let go, the well pulling')
  check(`${size}: out of the tube, let go`, !out.held && out.edge > 0, `edge ${out.edge.toFixed(1)}`)
  let again = -1
  for (let i = 0; i < 600 && again < 0; i++) { await run(50); const s = await state(); if (s.edge > 0 && !s.eases && !s.held) pulled++; if (s.held) again = i * 50 }
  check(`${size}: pulled while outside the tube`, pulled > 0, `${pulled} frames`)
  check(`${size}: held again by itself`, again >= 0, `after ${(again / 1000).toFixed(1)} s`)
  await run(2500)
  await shot('08-redocked-behind', 'held again')
  }

  // E. The engine off above a well's orbit, not docked: it drifts in past the orbit's layer and comes to rest on the
  //    surface (owner, 2026-12-31: "I should get pulled to the surface unless I put myself into orbit").
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).holdBurn(true))
  await run(800)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).holdBurn(false))
  await thr(0)
  await run(3000)
  // A fresh well, its centre this far below: above its ring by 12.
  await place(0, 0, 'shots-e', ring + 12)
  await run(1500)
  const fall = []
  fall.push(await shot('17-engine-off-above-orbit', 'the engine off, above the orbit\'s layer'))
  let past = null, atRest = null
  for (let i = 0; i < 600; i++) {
    await runLong(200)
    const s = await state()
    if (!past && s.d < ring - 4) past = await shot('18-engine-off-past-orbit', 'drifting in, past the orbit\'s layer')
    if (s.d < CORES + 2.6 && s.speed < 0.1) { atRest = s; break }
  }
  await run(1500)
  const surf = await shot('19-engine-off-on-surface', 'at rest on the surface, following the well')
  check(`${size}: engine off: past the orbit's layer, never held`, !!past && !past.held, past ? past.d.toFixed(1) : 'never')
  check(`${size}: engine off: at rest on the surface`, !!atRest && surf.d > CORES && surf.d < CORES + 2.6 && !surf.held, surf.d.toFixed(2))

  // C. Away from the well (it is taken away), a whole loop about the ship's own right.
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).holdBurn(true))
  await run(600)
  await page.evaluate(async () => (await import('/src/store/useShip.ts')).holdBurn(false))
  await thr(2)
  await run(1500)
  await page.evaluate(async () => {
    clearInterval(window.__keep)
    ;(await import('/src/store/wellHold.ts')).wellField.set([], performance.now())
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells
    G.setState((s) => ({ owners: [], version: s.version + 1 }))
  })
  await run(4000)
  // Upright first (the loop is read against where it starts).
  await page.evaluate(async () => (await import('/src/store/rightShip.ts')).rightShip({ axis: 'y', dir: 1 }))
  await run(1200)
  const start = await state()
  const loop = []
  const names = ['09-loop-nose-up', '10-loop-upside-down', '11-loop-nose-down', '12-loop-home']
  for (let q = 0; q < (QUICK ? 0 : 4); q++) {
    for (let i = 0; i < 30; i++) { await turn(0, -Math.PI / 60); await run(16) }
    await run(200)
    loop.push(await shot(names[q], `the loop, ${(q + 1) * 90} degrees`))
  }
  const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  if (!QUICK) check(`${size}: the loop: nose straight up at 90 (no limit)`, dotv(loop[0].nose, start.up) > 0.99, dotv(loop[0].nose, start.up).toFixed(3))
  if (!QUICK) check(`${size}: the loop: upside down at 180`, dotv(loop[1].up, start.up) < -0.99, dotv(loop[1].up, start.up).toFixed(3))
  if (!QUICK) check(`${size}: the loop: home at 360`, dotv(loop[3].up, start.up) > 0.99 && dotv(loop[3].nose, start.nose) > 0.99)

  // D. Half a loop again: upside down, a drag left; then RIGHT SHIP.
  for (let i = 0; i < 60; i++) { await turn(0, -Math.PI / 60); await run(16) }
  await run(300)
  await steer('upside down', '13-upside-down-after-left')
  await run(400)
  const tipped = await shot('14-rightship-shown', 'RIGHT SHIP showing, tipped')
  check(`${size}: RIGHT SHIP shows while tipped`, tipped.shows)
  const boxes = await page.evaluate(() => {
    const b = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? [r.left, r.top, r.right, r.bottom] : null }
    const me = b(document.querySelector('.rightship'))
    const others = [...document.querySelectorAll('.compass-3d:not(.compass-3d--bench), .planechip, .statchip, .instruments > *, .instruments__group > *, .hamburger-menu, .throttle, .walkside')]
      .filter((el) => getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity !== '0' && el.offsetParent !== null)
      .map((el) => ({ what: (el.className?.baseVal ?? el.className ?? '').toString().split(' ')[0], box: b(el) })).filter((o) => o.box)
    return { me, others }
  })
  const hit = boxes.others.filter((o) => boxes.me && o.box[0] < boxes.me[2] && o.box[2] > boxes.me[0] && o.box[1] < boxes.me[3] && o.box[3] > boxes.me[1])
  check(`${size}: RIGHT SHIP meets nothing (the compass, the chips, the well chip)`, !!boxes.me && hit.length === 0, `${JSON.stringify(boxes.me?.map(Math.round))} ${hit.map((h) => h.what).join(',')}`)
  // The zoomed button, for its size and row.
  const bb = boxes.me
  if (bb) await page.screenshot({ path: `${OUT}/${size}-14b-rightship-zoom.png`, clip: { x: Math.max(0, bb[0] - 60), y: Math.max(0, bb[1] - 150), width: Math.min(bb[2] - bb[0] + 80, 400), height: bb[3] - bb[1] + 170 } })
  check(`${size}: RIGHT SHIP is one row, smaller than the compass is wide`, !!bb && bb[3] - bb[1] <= 30 && bb[2] - bb[0] < 160, bb ? `${Math.round(bb[2] - bb[0])}x${Math.round(bb[3] - bb[1])}` : '')
  if (!phone) {
    // Ctrl with another key: nothing; Ctrl tapped alone: righted.
    await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.up('Shift'); await page.keyboard.up('Control')
    await run(1200)
    check(`${size}: Ctrl with another key does not right it`, (await state()).worldUp < -0.9)
    await page.keyboard.down('Control'); await page.keyboard.up('Control')
    await run(1200)
    const c = await state()
    check(`${size}: Ctrl tapped alone rights it`, c.worldUp > 0.999 && !c.shows, c.worldUp.toFixed(4))
    // Upside down again for the button.
    for (let i = 0; i < 60; i++) { await turn(0, -Math.PI / 60); await run(16) }
    await run(500)
  }
  const before = await state()
  // A real press: a finger on the phone, the mouse on the desktop.
  if (phone) await page.locator('.rightship.is-on').tap()
  else await page.locator('.rightship.is-on').click()
  const pressed = await page.evaluate(async () => (await import('/src/store/shipAttitude.ts')).shipRighting())
  check(`${size}: the press starts the righting`, pressed)
  await run(400)
  const mid = await shot('15-rightship-mid', 'RIGHT SHIP pressed: part way round')
  check(`${size}: part way round`, mid.worldUp > before.worldUp + 0.1 && mid.worldUp < 0.99, `${before.worldUp.toFixed(3)} -> ${mid.worldUp.toFixed(3)}`)
  await run(900)
  const done = await shot('16-rightship-done', 'upright, the button LOCK UPRIGHT')
  const flat = (v) => { const n = Math.hypot(v[0], v[2]) || 1; return [v[0] / n, 0, v[2] / n] }
  check(`${size}: upright, heading kept, RIGHT SHIP gone`, done.worldUp > 0.999 && !done.shows && dotv(flat(done.nose), flat(before.nose)) > 0.99, `top up ${done.worldUp.toFixed(4)}`)
  writeFileSync(`${OUT}/${size}-attitude.json`, JSON.stringify({ loop, before, mid, done, boxes }, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await fly(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
