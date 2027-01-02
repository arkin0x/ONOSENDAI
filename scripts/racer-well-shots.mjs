/**
 * racer-well-shots.mjs: a racer (SHIP=undertow, the default, or hornet) on a gravity well's core at its top speed
 * (owner, 2027-01-01: "hovercrafts just don't seem to work on wells at all, but I think they should"): ridden all the
 * way round, top, side and underside, and the camera (behind and in the seat) measured against the core every step of
 * the game's own time. In LOCAL with a throwaway key: every socket is answered here and every other host blocked, so
 * nothing reaches a relay; the well is set straight into this page's own stores (nothing placed, signed or published).
 *
 * The page's clock is Playwright's (page.clock), paused while pictures are taken and run on in steps.
 *
 * Scenes (SCENES=fast,well,turn by default; trackjump,wrapped on THE GAUNTLET with SHIP=hornet):
 *   fast   ACCEL held from the top for 3 s, behind then in the seat: the camera's least distance from the core's middle
 *          over its radius, every 16 ms (must stay over 1), the ride height and up against the normal
 *   well   stopped at 0, 90 and 180 degrees round after driving there at speed: behind (3p) and the seat (1p)
 *   turn   D held at speed: the path must curve off the great circle it was on
 *
 * Usage: start the dev server, then node scripts/racer-well-shots.mjs [url] [out dir]
 *   SHOT_SCREEN=1440x900 or 412x915: one screen. SHIP=undertow|hornet.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/racer-well-shots'
const SHIP = process.env.SHIP === 'hornet' ? 'hornet' : 'undertow'
const SCENES = (process.env.SCENES ?? 'fast,well,turn').split(',')
const TAG = `${SHIP}-`
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
]
const sheets = []

/** A fresh page at `query`, past the newcomer's screens, in GO with empty chunks all round, the Hornet's model loaded. */
async function open(screen, query) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.clock.install()
  // Once to let the dev server find every module, then the load the pictures come from.
  await page.goto(`${URL}${query}`)
  await page.waitForTimeout(15000)
  await page.goto(`${URL}${query}`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(8000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async (empty) => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    await (await import('/src/lib/ships/undertow/data.ts')).loadUndertow()
    if (empty) {
      const s = t.terrainSession, w = s.world
      for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
      s.version++; t.useTerrain.setState({})
      ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: -1 })
    }
    return t.useTerrain.getState().active && !!t.terrainSession
  }, !query.includes('track=1') && !query.includes('undertow=1'))
  check(name, `GO opened (${query})`, entered)
  await page.waitForTimeout(2500)
  await dismiss(page)
  return { ctx, page, name }
}
const dismiss = (page) => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

/** Into the Hornet (its slot pressed, else sat in), then VIEW behind. */
async function seat(page, name) {
  const sat = await page.evaluate(async (ship) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const defs = await import('/src/lib/ships/shipDef.ts')
    const K = ship === 'hornet' ? defs.HORNET : defs.UNDERTOW
    const sh = await import('/src/store/useShip.ts')
    const i = t.getState().inventory.hotbar.indexOf(K.itemId)
    if (i >= 0) { t.getState().selectSlot(i); await new Promise((r) => setTimeout(r, 600)); (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }
    await new Promise((r) => setTimeout(r, 1500))
    if (!sh.useShip.getState().seated) sh.enterShip(K)
    await new Promise((r) => setTimeout(r, 2500))
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} gravity:${(await import('/src/store/useWalk.ts')).useWalk.getState().gravity}`
  }, SHIP)
  check(name, `in ${SHIP}, GRAVITY on`, sat.startsWith(SHIP) && sat.includes('gravity:true'), sat)
  await dismiss(page)
  await behind(page)
}
const outside = (page) => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
async function behind(page) { if (!(await outside(page))) { await page.keyboard.press('KeyV'); await page.waitForTimeout(2500) } }
async function saddle(page) { if (await outside(page)) { await page.keyboard.press('KeyV'); await page.waitForTimeout(2500) } }

/** The numbers each picture is logged with (the walk's and the drawn bike's, measured from the feet along the normal). */
async function installLog(page) {
  await page.evaluate(async () => {
    const { wellField, wellWalker, wellHold } = await import('/src/store/wellHold.ts')
    const { shipFlight } = await import('/src/lib/ships/flight.ts')
    const { walkEye } = await import('/src/lib/walkEye.ts')
    const { renderDirection } = await import('/src/lib/space.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const { followCam } = await import('/src/scene/followCam.ts')
    window.__roomDbg = {}
    const { useFollowView } = await import('/src/store/followView.ts')
    const dot = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2]
    const deg = (x) => Math.round((Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI * 10) / 10
    window.__wsample = () => {
      const f = wellField, b = wellWalker
      if (!wellHold.active) return { active: false, speed: +(shipFlight.speed ?? 0).toFixed(1) }
      const i = b.core >= 0 ? b.core : Math.max(0, f.heldCore)
      const rel = [b.p[0] - f.cx[i], b.p[1] - f.cy[i], b.p[2] - f.cz[i]]
      const r = Math.hypot(...rel)
      const n = rel.map((x) => x / r)
      const axes = cs.getState().axes()
      const nr = [0, 0, 0]
      ;['x', 'y', 'z'].forEach((a, k) => { const d = renderDirection(axes, a); for (let j = 0; j < 3; j++) nr[j] += d[j] * n[k] })
      const out = { n: n.map((x) => Math.round(x * 1e4) / 1e4), onCore: b.onCore, lat: deg(n[1]), walkH: +(r - f.rc[i]).toFixed(3), walkUpOff: deg(dot(b.up, n)), speed: +(shipFlight.speed ?? 0).toFixed(1), pitch: +((shipFlight.pitch ?? 0) * 57.3).toFixed(1) }
      const ship = window.__scene?.getObjectByName('ship-outside')
      if (ship) {
        ship.updateWorldMatrix(true, false)
        const e = ship.matrixWorld.elements
        const E = [walkEye.x, walkEye.y, walkEye.z]
        const up = [e[4], e[5], e[6]]; const ul = Math.hypot(...up)
        out.drawnEyeOverFeet = +dot([e[12] - E[0], e[13] - E[1], e[14] - E[2]], nr).toFixed(3)
        out.drawnUpOff = deg(dot(up.map((x) => x / ul), nr))
      }
      const cam = window.__camera
      const co = [cam.position.x - walkEye.x, cam.position.y - walkEye.y, cam.position.z - walkEye.z]
      out.camOverFeet = +dot(co, nr).toFixed(3)
      // The camera against the core: its offset from the feet turned into cyberspace axes, added to the feet's.
      const cc = [0, 0, 0]
      ;['x', 'y', 'z'].forEach((a, k) => { cc[k] = rel[k] + dot(renderDirection(axes, a), co) })
      out.camShare = +(Math.hypot(...cc) / f.rc[i]).toFixed(3)
      out.camArm = +followCam.distance.toFixed(2)
      // Why the arm comes in: its way against the surface (degrees over the tangent plane), the camera's up against the
      // normal, and followCam's lags (read for the log only).
      const al = Math.hypot(...co) || 1
      out.armElev = +(Math.asin(Math.max(-1, Math.min(1, dot(co, nr) / al))) * 57.3).toFixed(1)
      out.fUpOff = deg(dot([followCam.up.x, followCam.up.y, followCam.up.z], nr))
      out.lagP = +(followCam.lagPitch * 57.3).toFixed(1); out.lagY = +(followCam.lagYaw * 57.3).toFixed(1); out.lag = +followCam.lag.length().toFixed(2)
      out.squeezed = followCam.squeezed; out.armGoal = +(followCam.arm ?? 0).toFixed(2)
      if (window.__roomDbg) out.room = Object.fromEntries(Object.entries(window.__roomDbg).map(([k, v]) => [k, +(+v).toFixed(3)]))
      out.outside = useFollowView.getState().outside
      return out
    }
  })
}
const sample = (page) => page.evaluate(() => window.__wsample())
/** A picture, the clock paused (a software-drawn frame can take a minute or two here); if none comes in 4 min, the clock is let run for it (logged). */
const shot = async (page, name, what) => {
  const path = `${OUT}/${TAG}${what}-${name}.png`
  try { await page.screenshot({ path, timeout: 240000 }) } catch {
    const t0 = Date.now()
    await page.clock.resume()
    await page.screenshot({ path, timeout: 120000 })
    console.log(`[${name}] ${what}: no frame with the clock paused; taken with it running in ${Date.now() - t0} ms`)
    await page.clock.pauseAt((await now(page)) + 200)
  }
  return path
}
const now = (page) => page.evaluate(() => Date.now())

/** A 32-core well of another owner, its core's top one gibson under you: into the store (drawn) and the field (pulls). */
async function setWell(page) {
  return page.evaluate(async () => {
    const cores = 32
    const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { useGravityWells } = await import('/src/store/useGravityWells.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    // With ?undertow=1 its course is laid at your feet: the well 300 gibsons to one side, clear of it, all round empty.
    if (new URLSearchParams(location.search).get('undertow') === '1') {
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const h0 = headNow(), far = { x: h0.x + 300n, y: h0.y, z: h0.z }
      C.setState({ position: { ...far }, cursor: { ...far } })
      await new Promise((r) => setTimeout(r, 2500))
      const t = await import('/src/store/useTerrain.ts')
      await t.syncTerrain()
      const ts = t.terrainSession, w = ts.world
      for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); ts.surveyedKeys.add(slot.key) }
      ts.version++; t.useTerrain.setState({})
    }
    const h = headNow()
    const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at: { x: h.x, y: h.y - BigInt(cores + 1), z: h.z }, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
    const set = () => {
      wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
      useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
    }
    set()
    window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
    const w = (await import('/src/store/useWalk.ts')).useWalk
    w.getState().setGravity(true)
    w.getState().enter?.()
    return cores
  })
}
const throttle = (page, step) => page.evaluate(async (step) => { (await import('/src/store/useShip.ts')).setThrottle(step) }, step)

/** ACCEL: the Hornet's top stage; UNDERTOW's W held (DRIVE all the way up, locked at its top detent past 1.5 s). */
const TOPSTAGE = 4
async function accel(page, on) {
  if (SHIP === 'hornet') return throttle(page, on ? TOPSTAGE : 0)
  if (on) return page.keyboard.down('KeyW')
  // Let go, then S: it lets the top detent go and brakes, held till it stands.
  await page.keyboard.up('KeyW')
  await page.keyboard.down('KeyS')
  await page.clock.runFor(3000)
  await page.keyboard.up('KeyS')
}
/** `ms` of game time in 16 ms steps: the least camera share, the most ride height off and up off, and the last sample. */
async function sweep(page, ms) {
  let least = Infinity, hi = -Infinity, lo = Infinity, upOff = 0, s = null, gone = 0, shortest = Infinity, behindAll = true
  for (let t = 0; t < ms; t += 16) {
    await page.clock.runFor(16)
    s = await sample(page)
    if (s.active === false) { gone++; continue }
    least = Math.min(least, s.camShare); hi = Math.max(hi, s.walkH); lo = Math.min(lo, s.walkH); upOff = Math.max(upOff, s.walkUpOff)
    shortest = Math.min(shortest, s.camArm); behindAll &&= s.outside
    if (process.env.ARMLOG && (t % 160 === 0 || s.squeezed)) console.log(`arm t=${t} ${JSON.stringify({ lat: s.lat, speed: s.speed, arm: s.camArm, goal: s.armGoal, sq: s.squeezed, elev: s.armElev, fUpOff: s.fUpOff, lagP: s.lagP, lagY: s.lagY, lag: s.lag, share: s.camShare, room: s.room })}`)
  }
  return { least: +least.toFixed(3), walkHlo: lo, walkHhi: hi, upOff, gone, shortestArm: shortest, behindAll, last: s }
}

/** A `cores` well of another owner `off` gibsons from the head, into the store (drawn) and the field (pulls), once. */
const wellBeside = (page, cores, off) => page.evaluate(async ([cores, off]) => {
  const { headNow } = await import('/src/store/useTerrain.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const { useGravityWells } = await import('/src/store/useGravityWells.ts')
  const { wellField } = await import('/src/store/wellHold.ts')
  const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
  const h = headNow()
  const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at: { x: h.x + BigInt(off[0]), y: h.y + BigInt(off[1]), z: h.z + BigInt(off[2]) }, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
  wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
  useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
  return true
}, [cores, off])
const rideNow = (page) => page.evaluate(async () => {
  const tr = await import('/src/scene/trackRide.ts')
  const { wellHold } = await import('/src/store/wellHold.ts')
  const r = tr.track.rider
  return { riding: tr.track.riding, mode: r.mode, face: r.face, v: +r.v.toFixed(1), camUp: r.camUp.map((x) => Math.round(x * 100) / 100), arm: +tr.trackCamArm().toFixed(3), wellHeld: wellHold.active, behind: +(await import('/src/scene/followCam.ts')).followCam.distance.toFixed(2) }
})

// The Cyber Hornet on THE GAUNTLET (SCENES=trackjump,wrapped, SHIP=hornet): JUMP with a wild well's pull reaching the
// course (owner, 2027-01-02: "a wild well approached the track I was on with the Hornet; I could no longer jump"), and
// the chase camera with the bike wrapped under a deck ("the camera goes WAY WAY close to the back end").
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  if (!SCENES.includes('trackjump') && !SCENES.includes('wrapped')) break
  const { ctx, page, name } = await open(screen, '?ship=1&track=1&course=gauntlet')
  const gravity = await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().gravity)
  if (!gravity) await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
  await page.waitForTimeout(2500)
  await seat(page, name)
  if (SCENES.includes('trackjump')) {
    await wellBeside(page, 4, [24, -8, -20])
    await page.waitForTimeout(2500)
    const r0 = await rideNow(page)
    check(name, 'on the course, a well\'s pull reaching it', r0.riding && r0.wellHeld, JSON.stringify(r0))
    await page.clock.pauseAt((await now(page)) + 500)
    await throttle(page, 1)
    await page.clock.runFor(1500)
    await page.keyboard.down('Space')
    await page.clock.runFor(100)
    await page.keyboard.up('Space')
    let most = null
    for (let k = 0; k < 6; k++) { await page.clock.runFor(60); const r = await rideNow(page); if (r.mode !== 'road') { most = r; break } }
    console.log(`[${name}] jump beside a well ${JSON.stringify(most)}`)
    check(name, 'JUMP leaves the course with the well reaching it', most !== null && most.wellHeld, JSON.stringify(most))
    await page.clock.runFor(120)
    console.log(`[${name}] jump frame ${JSON.stringify(await rideNow(page))}`)
    await shot(page, name, 'trackjump-well-3p')
    await page.clock.runFor(2500)
    await throttle(page, 0)
    await page.clock.runFor(1500)
    await page.clock.resume()
    await page.evaluate(async () => { (await import('/src/store/wellHold.ts')).wellField.set([], performance.now(), true); (await import('/src/store/useGravityWells.ts')).useGravityWells.setState((s) => ({ owners: [], version: s.version + 1 })) })
    await page.waitForTimeout(1500)
  }
  if (SCENES.includes('wrapped')) {
    const p = await page.evaluate(async () => {
      const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
      const t = tr.track, c = t.course, r = t.rider
      if (!c) return { error: 'no course' }
      const idx = c.placed.findIndex((q) => q.course === 'gauntlet' && /^ST/.test(q.def.id) && q.L > 40)
      if (idx < 0) return { error: 'no straight' }
      f.placeRider(c, r, idx, 6)
      r.face = 'under'
      r.v = 32
      t.shot = null
      return { piece: c.placed[idx].def.id }
    })
    check(name, 'wrapped under a straight', !p.error, JSON.stringify(p))
    await behind(page)
    await page.clock.pauseAt((await now(page)) + 500)
    await throttle(page, 1)
    let least = 1, n = 0, last = null
    for (let k = 0; k < 40; k++) { await page.clock.runFor(32); last = await rideNow(page); if (last.face === 'under' && last.mode === 'road') { least = Math.min(least, last.arm); n++ } }
    console.log(`[${name}] wrapped ${JSON.stringify(last)} least arm ${least} over ${n}`)
    check(name, 'wrapped under the deck, upside down, at speed', n > 10 && last.camUp[1] < -0.9, `${n} frames ${JSON.stringify(last)}`)
    check(name, 'the chase camera keeps its whole arm under the deck', least >= 0.999, String(least))
    await shot(page, name, 'wrapped-under-3p')
    await throttle(page, 0)
    await page.clock.resume()
  }
  await ctx.close()
}

for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  if (!['fast', 'well', 'turn'].some((x) => SCENES.includes(x))) break
  const { ctx, page, name } = await open(screen, SHIP === 'undertow' ? '?ship=1&undertow=1' : '?ship=1')
  await setWell(page)
  await page.waitForTimeout(5000)
  await seat(page, name)
  await installLog(page)
  const s0 = await sample(page)
  check(name, 'on the well\'s core', s0.onCore === true, JSON.stringify(s0))
  if (SCENES.includes('fast')) {
    for (const view of ['3p', '1p']) {
      if (view === '1p') await saddle(page); else await behind(page)
      await page.clock.pauseAt((await now(page)) + 500)
      await page.clock.runFor(1000)
      await accel(page, true)
      const w = await sweep(page, 2500)
      await accel(page, false)
      console.log(`[${name}] fast ${view} ${JSON.stringify(w)}`)
      check(name, `${view}: held by the well all the way`, w.gone === 0, `${w.gone} steps off it`)
      check(name, `${view}: the camera stays out of the core at speed`, w.least > 1, `least ${w.least} of the radius`)
      if (view === '3p') check(name, '3p: the camera stays behind at speed', w.behindAll, `shortest arm ${w.shortestArm}`)
      check(name, `${view}: ride height kept all the way round`, w.walkHhi - w.walkHlo < 0.1, `${w.walkHlo}..${w.walkHhi}`)
      check(name, `${view}: up is the surface's normal`, w.upOff < 3, `${w.upOff} deg`)
      await page.clock.runFor(3000)
      await page.clock.resume()
    }
    await behind(page)
  }
  if (SCENES.includes('well')) {
    // At rest on the top, then at speed round the core: each picture taken the moment it passes the top, the side and
    // the underside (the clock stands still for it), behind, then on round to the same latitude again in the seat.
    await behind(page)
    await page.clock.pauseAt((await now(page)) + 500)
    await page.clock.runFor(1200)
    console.log(`[${name}] at rest 3p ${JSON.stringify(await sample(page))}`)
    await shot(page, name, 'well-rest-3p')
    await accel(page, true)
    await page.clock.runFor(1500)
    const reach = async (L) => {
      let s = await sample(page), least = Infinity
      for (let t = 0; t < 20000; t += 16) {
        await page.clock.runFor(16); s = await sample(page)
        if (s.active === false) break
        least = Math.min(least, s.camShare)
        if (Math.abs(s.lat - L) < 6) break
      }
      return { s, least }
    }
    for (const [L, what] of [[20, 'top'], [90, 'side'], [170, 'under']]) {
      for (const view of ['3p', '1p']) {
        if (view === '1p') { await page.keyboard.press('KeyV'); await page.clock.runFor(700) }
        // Away from L first, so the next pass is a fresh one.
        for (let t = 0; t < 3000; t += 16) { await page.clock.runFor(16); const s = await sample(page); if (s.active === false || Math.abs(s.lat - L) > 30) break }
        const { s, least } = await reach(L)
        console.log(`[${name}] ${what} ${view} (least camera on the way ${least}) ${JSON.stringify(s)}`)
        check(name, `${what} ${view}: held, the camera out of the core`, s.active !== false && s.camShare > 1 && least > 1, `${s.camShare}, least ${least}`)
        if (view === '3p') check(name, `${what} 3p: the camera behind`, s.outside === true, `arm ${s.camArm}`)
        await shot(page, name, `well-${what}-${view}`)
        if (view === '1p') { await page.keyboard.press('KeyV'); await page.clock.runFor(700) }
      }
    }
    await accel(page, false)
    await page.clock.resume()
  }
  if (SCENES.includes('turn')) {
    await page.clock.pauseAt((await now(page)) + 500)
    await accel(page, true)
    let a, b
    for (let t = 0; t < 6; t++) { await page.clock.runFor(250); const s = await sample(page); a = b; b = s.n }
    check(name, 'held by the well while driving', !!(a && b))
    if (a && b) {
      const plane = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
      const pl = Math.hypot(...plane)
      await page.keyboard.down('KeyD')
      let most = 0
      for (let k = 0; k < 8; k++) {
        await page.clock.runFor(250)
        const s = await sample(page)
        const off = Math.abs(plane[0] * s.n[0] + plane[1] * s.n[1] + plane[2] * s.n[2]) / pl
        most = Math.max(most, off)
        console.log(`[${name}] turning ${(k + 1) * 250} ms off the great circle ${(Math.asin(Math.min(1, off)) * 180 / Math.PI).toFixed(1)} deg speed ${s.speed}`)
      }
      await page.keyboard.up('KeyD')
      check(name, 'a held turn curves the path off its great circle', Math.asin(Math.min(1, most)) * 180 / Math.PI > 5, `${(Math.asin(Math.min(1, most)) * 180 / Math.PI).toFixed(1)} deg`)
    }
    await accel(page, false)
    await page.clock.resume()
  }
  await ctx.close()
}
// Each strip on one sheet, five across, each picture labelled with its time and numbers.
const sheetCtx = await browser.newContext({ viewport: { width: 1500, height: 400 } })
for (const { label, files, seen, wide } of sheets) {
  const p = await sheetCtx.newPage()
  const { readFileSync } = await import('node:fs')
  const cells = files.map((f, i) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${i * 250} ms, ${seen[i].lat ?? '?'} deg round, ${seen[i].speed} g/s</figcaption></figure>`).join('')
  await p.setContent(`<html><body style="margin:0;background:#000;color:#fff;font:14px monospace"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${cells}</div><style>img{width:100%;display:block}figure{margin:0}figcaption{padding:2px 4px}</style></body></html>`)
  await p.setViewportSize({ width: wide ? 1500 : 1100, height: 400 })
  await p.screenshot({ path: `${OUT}/${label}-sheet.png`, fullPage: true })
  await p.close()
}
await browser.close()
console.log('events refused by the stub:', sent, 'failed checks:', bad)
process.exit(bad ? 1 : 0)
