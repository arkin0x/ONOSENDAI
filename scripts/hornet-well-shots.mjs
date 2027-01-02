/**
 * hornet-well-shots.mjs: the Cyber Hornet on a gravity well's core (owner, 2027-01-01: "driving the hornet on a well
 * kinda works but when you leave the y+ orientation, the bike starts to sink into the well"; store/groundWell.ts), and,
 * to show nothing else moved, on a shard and on a course's corkscrew. In LOCAL with a throwaway key: every socket is
 * answered here and every other host blocked, so nothing reaches a relay; the well and the shard are set straight into
 * this page's own stores (nothing placed, signed or published).
 *
 * The page's clock is Playwright's (page.clock), paused while pictures are taken and run on in steps, so every picture
 * is of the game's own time whatever this machine's speed.
 *
 * Scenes (SCENES=well,strip,turn,shard,track, all when left out):
 *   well   a 32-core well under you, the Hornet driven from its top at 32 g/s and stopped at 0, 90 and 180 degrees
 *          round: third person (3p) and the saddle (1p) at each
 *   strip  from the top over the side at 32 g/s, a picture every 250 ms of game time (3p, eight), and one sheet of them
 *   turn   D held at 32 g/s on the well: the path must curve off the great circle it was on (logged, checked)
 *   stages the ride at each throttle stage (1 to 4: 32 to 128 g/s), 2 s each, its numbers read every 50 ms of game time
 *          with the drawing skipped (the frame loop, the rig and the bike's pose still run): the walker on the surface
 *          within 0.05 and its up within 1 degree of the normal, checked, one picture at the end
 *   pole   full lock at 128 g/s (POLE_STAGE) on the well (CORES=8 for Well 8): D held on a desktop, the throttle's side
 *          push all the way (as the thumb gives it) on a phone; eight pictures POLE_MS (20) apart as it goes over the
 *          pole of the great circle it rode (logged, checked: past 80 degrees off it), and one sheet
 *   shard  a round shard 20 across under you, ridden off its top round onto its side and under (3p)
 *   track  THE GAUNTLET's corkscrew, halfway round it (?track=1&course=gauntlet), 3p and 1p
 * Every frame the walk's numbers are logged: the point over the core's surface (walkH), its up against the surface's
 * normal (walkUpOff, degrees), and the drawn bike's height over the feet and its up against the normal.
 *
 * Usage: start the dev server, then node scripts/hornet-well-shots.mjs [url] [out dir]
 *   SHOT_SCREEN=1440x900 or 412x915: one screen. TAG=before: a prefix for every file.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-well-shots'
const SCENES = (process.env.SCENES ?? 'well,strip,turn,shard,track').split(',')
const TAG = process.env.TAG ? `${process.env.TAG}-` : ''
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
    if (empty) {
      const s = t.terrainSession, w = s.world
      for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
      s.version++; t.useTerrain.setState({})
      ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: -1 })
    }
    return t.useTerrain.getState().active && !!t.terrainSession
  }, !query.includes('track=1'))
  check(name, `GO opened (${query})`, entered)
  await page.waitForTimeout(2500)
  await dismiss(page)
  return { ctx, page, name }
}
const dismiss = (page) => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

/** Into the Hornet (its slot pressed, else sat in), then VIEW behind. */
async function seat(page, name) {
  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const sh = await import('/src/store/useShip.ts')
    const i = t.getState().inventory.hotbar.indexOf(HORNET.itemId)
    if (i >= 0) { t.getState().selectSlot(i); await new Promise((r) => setTimeout(r, 600)); (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }
    await new Promise((r) => setTimeout(r, 1500))
    if (!sh.useShip.getState().seated) sh.enterShip(HORNET)
    await new Promise((r) => setTimeout(r, 2500))
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} gravity:${(await import('/src/store/useWalk.ts')).useWalk.getState().gravity}`
  })
  check(name, 'in the Hornet, GRAVITY on', sat.startsWith('hornet') && sat.includes('gravity:true'), sat)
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
      out.camOverFeet = +dot([cam.position.x - walkEye.x, cam.position.y - walkEye.y, cam.position.z - walkEye.z], nr).toFixed(3)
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

/** A well of another owner (CORES, 32 when left out), its core's top one gibson under you: into the store (drawn) and the field (pulls). */
async function setWell(page, cores = Number(process.env.CORES ?? 32)) {
  return page.evaluate(async (cores) => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { useGravityWells } = await import('/src/store/useGravityWells.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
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
  }, cores)
}
const throttle = (page, step) => page.evaluate(async (step) => { (await import('/src/store/useShip.ts')).setThrottle(step) }, step)

for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  if (SCENES.includes('well') || SCENES.includes('strip') || SCENES.includes('turn') || SCENES.includes('pole') || SCENES.includes('stages')) {
    const { ctx, page, name } = await open(screen, '?ship=1')
    await setWell(page)
    await page.waitForTimeout(5000)
    await seat(page, name)
    await installLog(page)
    const s0 = await sample(page)
    check(name, 'on the well\'s core', s0.onCore === true, JSON.stringify(s0))
    if (SCENES.includes('strip')) {
      // From the top over the side, at 32 g/s: a picture every 250 ms of game time. STRIP_STAGE=4 STRIP_MS=120: at full
      // speed (up to it for 4 s first), a picture every 120 ms.
      const stage = Number(process.env.STRIP_STAGE ?? 1), every = Number(process.env.STRIP_MS ?? 250)
      await page.clock.pauseAt((await now(page)) + 500)
      await throttle(page, stage)
      await page.clock.runFor(stage > 1 ? 4000 : 1200)
      const files = [], seen = []
      for (let k = 0; k < 8; k++) {
        const s = await sample(page)
        seen.push(s)
        console.log(`[${name}] strip ${k * every} ms ${JSON.stringify(s)}`)
        files.push(await shot(page, name, `strip-${String(k).padStart(2, '0')}`))
        await page.clock.runFor(every)
      }
      await throttle(page, 0)
      await page.clock.runFor(2500)
      sheets.push({ label: `${TAG}strip-${name}`, files, seen, wide: screen.viewport.width > screen.viewport.height, captions: seen.map((s, i) => `${i * every} ms, ${s.lat ?? '?'} deg round, ${s.speed} g/s`) })
      await page.clock.resume()
    }
    if (SCENES.includes('well')) {
      // From the top, or on round from where the strip left off (past the side): the underside, the far side, the top.
      for (const L of SCENES.includes('strip') ? [180, 90, 0] : [0, 90, 180]) {
        await page.clock.pauseAt((await now(page)) + 500)
        let s = await sample(page)
        if (Math.abs(s.lat - L) >= 7) {
          await throttle(page, 1)
          // On round to L degrees from the top, whichever way round it is now.
          for (let t = 0; t < 20000 && !(Math.abs(s.lat - L) < 7); t += 200) { await page.clock.runFor(200); s = await sample(page) }
          await throttle(page, 0)
        }
        await page.clock.runFor(2500)
        console.log(`[${name}] at ${L} 3p ${JSON.stringify(await sample(page))}`)
        await shot(page, name, `well-${String(L).padStart(3, '0')}-3p`)
        await page.keyboard.press('KeyV')
        await page.clock.runFor(2500)
        console.log(`[${name}] at ${L} 1p ${JSON.stringify(await sample(page))}`)
        await shot(page, name, `well-${String(L).padStart(3, '0')}-1p`)
        await page.keyboard.press('KeyV')
        await page.clock.runFor(2500)
        await page.clock.resume()
      }
    }
    if (SCENES.includes('stages')) {
      await page.clock.pauseAt((await now(page)) + 500)
      await page.evaluate(() => { const g = window.__gl; window.__draw = g.render.bind(g); g.render = () => {} })
      for (const stage of [1, 2, 3, 4]) {
        await throttle(page, stage)
        let h = 0, u = 0, drawn = 0, n = 0, speed = 0
        for (let t = 0; t < 2000; t += 50) {
          await page.clock.runFor(50)
          const s = await sample(page)
          if (!s.onCore) continue
          n++; speed = s.speed
          h = Math.max(h, Math.abs(s.walkH)); u = Math.max(u, s.walkUpOff); drawn = Math.max(drawn, s.drawnUpOff ?? 0)
        }
        console.log(`[${name}] stage ${stage}: ${speed} g/s, ${n} samples on the core, most off the surface ${h.toFixed(3)}, up off ${u.toFixed(1)} deg, drawn up off ${drawn.toFixed(1)} deg`)
        check(name, `stage ${stage}: on the surface, square to it`, n > 30 && h < 0.05 && u < 1 && drawn < 1, `${h.toFixed(3)} / ${u.toFixed(1)} / ${drawn.toFixed(1)}`)
      }
      await page.evaluate(() => { window.__gl.render = window.__draw })
      await shot(page, name, 'stages-128')
      await throttle(page, 0)
      await page.clock.runFor(2500)
      await page.clock.resume()
    }
    if (SCENES.includes('pole')) {
      // Full lock at speed: over the pole of the great circle it rode (coordinator for the owner, 2027-01-01, option A).
      const stage = Number(process.env.POLE_STAGE ?? 4), every = Number(process.env.POLE_MS ?? 20)
      const touch = screen.hasTouch
      await page.clock.pauseAt((await now(page)) + 500)
      await throttle(page, stage)
      await page.clock.runFor(4000)
      const a = (await sample(page)).n
      await page.clock.runFor(17)
      const b = (await sample(page)).n
      const plane = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
      const pl = Math.hypot(...plane)
      const offOf = (s) => Math.asin(Math.min(1, Math.abs(plane[0] * s.n[0] + plane[1] * s.n[1] + plane[2] * s.n[2]) / pl)) * 180 / Math.PI
      const lock = (x) => page.evaluate(async (x) => { (await import('/src/store/useShip.ts')).pushSide(x) }, x)
      if (touch) await lock(1); else await page.keyboard.down('KeyD')
      const files = [], seen = [], caps = []
      let most = 0
      for (let k = 0; k < 8; k++) {
        await page.clock.runFor(every)
        const s = await sample(page)
        const off = offOf(s)
        most = Math.max(most, off)
        seen.push(s)
        caps.push(`${(k + 1) * every} ms of full lock, ${off.toFixed(0)} deg off its circle, ${s.speed} g/s`)
        console.log(`[${name}] pole ${(k + 1) * every} ms off the great circle ${off.toFixed(1)} deg ${JSON.stringify(s)}`)
        files.push(await shot(page, name, `pole-${String(k).padStart(2, '0')}`))
      }
      // On round the rest of the circle, for the log: past 80 degrees off the one it rode.
      for (let t = 0; t < 600; t += 20) { await page.clock.runFor(20); most = Math.max(most, offOf(await sample(page))) }
      if (touch) await lock(0); else await page.keyboard.up('KeyD')
      await throttle(page, 0)
      check(name, 'full lock at speed goes over the pole of the circle it rode', most > 80, `${most.toFixed(1)} deg`)
      sheets.push({ label: `${TAG}pole-${name}`, files, seen, wide: screen.viewport.width > screen.viewport.height, captions: caps })
      await page.clock.runFor(2500)
      await page.clock.resume()
    }
    if (SCENES.includes('turn')) {
      // A held turn (D) on the well: the path must curve off the great circle it was on (the racers' probe, 2027-01-01).
      await page.clock.pauseAt((await now(page)) + 500)
      await throttle(page, 1)
      let a, b
      for (let t = 0; t < 6; t++) { await page.clock.runFor(250); const s = await sample(page); console.log(`[${name}] driving ${(t + 1) * 250} ms ${JSON.stringify(s)}`); a = b; b = s.n }
      check(name, 'held by the well while driving', !!(a && b))
      if (!a || !b) { await page.clock.resume(); await ctx.close(); continue }
      const plane = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
      const pl = Math.hypot(...plane)
      await page.keyboard.down('KeyD')
      let most = 0
      for (let k = 0; k < 8; k++) {
        await page.clock.runFor(250)
        const s = await sample(page)
        const off = Math.abs(plane[0] * s.n[0] + plane[1] * s.n[1] + plane[2] * s.n[2]) / pl
        most = Math.max(most, off)
        console.log(`[${name}] turning ${(k + 1) * 250} ms off the great circle ${(Math.asin(Math.min(1, off)) * 180 / Math.PI).toFixed(1)} deg ${JSON.stringify(s)}`)
        if (k === 3) await shot(page, name, 'well-turn-3p')
      }
      await page.keyboard.up('KeyD')
      await throttle(page, 0)
      check(name, 'a held turn curves the path off its great circle', Math.asin(Math.min(1, most)) * 180 / Math.PI > 5, `${(Math.asin(Math.min(1, most)) * 180 / Math.PI).toFixed(1)} deg`)
      await page.clock.resume()
    }
    await ctx.close()
  }
  if (SCENES.includes('shard')) {
    const { ctx, page, name } = await open(screen, '?ship=1')
    const put = await page.evaluate(async () => {
      const { roundBall } = await import('/src/store/fixtures/roundBall.ts')
      const { useShards } = await import('/src/store/useShards.ts')
      const { headNow } = await import('/src/store/useTerrain.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const h = headNow()
      const items = [{ key: 'ball', type: 'shard', at: { x: h.x, y: h.y - 11n, z: h.z - 6n }, plane: cs.plane, height: 84, mine: false, shard: roundBall(10) }]
      useShards.setState({ worldItems: () => items })
      window.__keepShard = setInterval(() => { if (useShards.getState().worldItems().length !== 1) useShards.setState({ worldItems: () => items }) }, 500)
      const w = (await import('/src/store/useWalk.ts')).useWalk
      w.getState().setGravity(true)
      w.getState().enter?.()
      return true
    })
    check(name, 'a round shard under you', put)
    await page.waitForTimeout(5000)
    await seat(page, name)
    await page.clock.pauseAt((await now(page)) + 500)
    await page.clock.runFor(1500)
    await shot(page, name, 'shard-top-3p')
    await throttle(page, 1)
    for (const [ms, what] of [[450, 'shard-round-3p'], [500, 'shard-under-3p']]) {
      await page.clock.runFor(ms)
      const d = await page.evaluate(async () => { const d = (await import('/src/store/useWalk.ts')).walkDown(); return `${d.axis}${d.dir}` })
      console.log(`[${name}] ${what} down ${d}`)
      await shot(page, name, what)
    }
    await page.clock.resume()
    await ctx.close()
  }
  if (SCENES.includes('track')) {
    const { ctx, page, name } = await open(screen, '?ship=1&track=1&course=gauntlet')
    const gravity = await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().gravity)
    if (!gravity) await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
    await page.waitForTimeout(2500)
    await seat(page, name)
    const p = await page.evaluate(async () => {
      const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
      const t = tr.track, c = t.course, r = t.rider
      if (!c) return { error: 'no course' }
      const idx = c.placed.findIndex((q) => q.course === 'gauntlet' && q.def.id === 'CORK')
      if (idx < 0) return { error: 'no corkscrew' }
      t.paused = true
      f.placeRider(c, r, idx, c.placed[idx].L / 2)
      r.w = 0; r.psi = 0; r.v = 0
      t.shot = null
      return { piece: c.placed[r.piece].def.id, up: r.up.map((x) => Math.round(x * 100) / 100), riding: t.riding }
    })
    check(name, 'halfway round the corkscrew', !p.error, JSON.stringify(p))
    await page.waitForTimeout(4000)
    await shot(page, name, 'cork-3p')
    await saddle(page)
    await page.waitForTimeout(2500)
    await shot(page, name, 'cork-1p')
    await ctx.close()
  }
}
// Each strip on one sheet, five across, each picture labelled with its time and numbers.
const sheetCtx = await browser.newContext({ viewport: { width: 1500, height: 400 } })
for (const { label, files, seen, wide, captions } of sheets) {
  const p = await sheetCtx.newPage()
  const { readFileSync } = await import('node:fs')
  const cells = files.map((f, i) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${captions?.[i] ?? `${i * 250} ms, ${seen[i].lat ?? '?'} deg round, ${seen[i].speed} g/s`}</figcaption></figure>`).join('')
  await p.setContent(`<html><body style="margin:0;background:#000;color:#fff;font:14px monospace"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${cells}</div><style>img{width:100%;display:block}figure{margin:0}figcaption{padding:2px 4px}</style></body></html>`)
  await p.setViewportSize({ width: wide ? 1500 : 1100, height: 400 })
  await p.screenshot({ path: `${OUT}/${label}-sheet.png`, fullPage: true })
  await p.close()
}
await browser.close()
console.log('events refused by the stub:', sent, 'failed checks:', bad)
process.exit(bad ? 1 : 0)
