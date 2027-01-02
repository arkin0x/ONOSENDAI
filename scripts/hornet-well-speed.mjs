/**
 * hornet-well-speed.mjs: REAL TIME (the page's own clock, never paused), a small screen so the software renderer keeps a
 * game's frame rate: the Hornet on Well 8 and Well 32 at each throttle stage, then a held turn at each, every sample
 * logged (the owner, 2027-01-01, on the preview: above stage 1 it sinks to the core's centre; at speed a turn cannot
 * leave the circle it rides). Based on hornet-well-shots.mjs:
 *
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
    const { fluidState } = await import('/src/store/walkFluid.ts')
    window.__wsample = () => {
      const f = wellField, b = wellWalker
      if (!wellHold.active) return { active: false, speed: +(shipFlight.speed ?? 0).toFixed(1) }
      // From the well's centre in whole gibsons plus the walk's fraction (as the tests measure): never the field's
      // anchored numbers, which a crossing re-bases between frames.
      const c = cs.getState().cursor, fr = fluidState().frac, W = window.__wellAt
      const rel = [Number(c.x - BigInt(W.x)) + fr.x, Number(c.y - BigInt(W.y)) + fr.y, Number(c.z - BigInt(W.z)) + fr.z]
      const r = Math.hypot(...rel)
      const n = rel.map((x) => x / r)
      const i = { rc: W.rc }
      const axes = cs.getState().axes()
      const nr = [0, 0, 0]
      ;['x', 'y', 'z'].forEach((a, k) => { const d = renderDirection(axes, a); for (let j = 0; j < 3; j++) nr[j] += d[j] * n[k] })
      const out = { n: n.map((x) => Math.round(x * 1e4) / 1e4), onCore: b.onCore, lat: deg(n[1]), walkH: +(r - i.rc).toFixed(3), walkUpOff: deg(dot(b.up, n)), speed: +(shipFlight.speed ?? 0).toFixed(1), pitch: +((shipFlight.pitch ?? 0) * 57.3).toFixed(1) }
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
const shot = async (page, name, what) => { const path = `${OUT}/${TAG}${what}-${name}.png`; await page.screenshot({ path, timeout: 240000 }).catch(() => undefined); return path }
const now = (page) => page.evaluate(() => Date.now())

/** A 32-core well of another owner, its core's top one gibson under you: into the store (drawn) and the field (pulls). */
async function setWell(page, cores = 32) {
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
    window.__wellAt = { x: String(well.at.x), y: String(well.at.y), z: String(well.at.z), rc: cores }
    set()
    window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
    const w = (await import('/src/store/useWalk.ts')).useWalk
    w.getState().setGravity(true)
    w.getState().enter?.()
    return cores
  }, cores)
}
const throttle = (page, step) => page.evaluate(async (step) => { (await import('/src/store/useShip.ts')).setThrottle(step) }, step)


const SMALL = { name: 'small', viewport: { width: 360, height: 240 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 }
for (const cores of (process.env.CORES ?? '8,32').split(',').map(Number)) {
  const { ctx, page, name } = await open(SMALL, '?ship=1')
  await setWell(page, cores)
  await page.waitForTimeout(4000)
  await seat(page, name)
  await installLog(page)
  // Nothing drawn while measuring (the game's frame runs whole, only the picture is skipped), so this runner keeps a
  // real frame rate; drawn again for each picture.
  await page.evaluate(() => { const g = window.__gl; window.__draw = g.render.bind(g); g.render = () => {} })
  // Frames a second, the page's own count.
  await page.evaluate(() => { window.__frames = 0; const f = () => { window.__frames++; requestAnimationFrame(f) }; requestAnimationFrame(f) })
  const fps = async (ms) => { const a = await page.evaluate(() => window.__frames); await page.waitForTimeout(ms); return ((await page.evaluate(() => window.__frames)) - a) * 1000 / ms }
  console.log(`[${cores}] fps ${(await fps(1000)).toFixed(1)} start ${JSON.stringify(await sample(page))}`)
  for (const stage of [1, 2, 3, 4]) {
    await throttle(page, stage)
    let lo = 0, hi = 0, off = 0
    const t0 = Date.now()
    while (Date.now() - t0 < 4000) {
      await page.waitForTimeout(100)
      const s = await sample(page)
      if (!s.n) { off++; continue }
      lo = Math.min(lo, s.walkH); hi = Math.max(hi, s.walkH)
      console.log(`[${cores}] stage ${stage} drive ${Date.now() - t0} ms ${JSON.stringify(s)}`)
    }
    // A held turn: how far the path leaves the great circle it was on.
    const a = (await sample(page)).n
    await page.waitForTimeout(100)
    const b = (await sample(page)).n
    let most = 0
    if (a && b) {
      const pl = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
      const L = Math.hypot(...pl)
      await page.keyboard.down('KeyD')
      const t1 = Date.now()
      while (Date.now() - t1 < 2000) {
        await page.waitForTimeout(100)
        const s = await sample(page)
        if (!s.n) continue
        lo = Math.min(lo, s.walkH); hi = Math.max(hi, s.walkH)
        const o = Math.asin(Math.min(1, Math.abs(pl[0] * s.n[0] + pl[1] * s.n[1] + pl[2] * s.n[2]) / L)) * 180 / Math.PI
        most = Math.max(most, o)
        console.log(`[${cores}] stage ${stage} turn ${Date.now() - t1} ms off ${o.toFixed(1)} deg ${JSON.stringify(s)}`)
      }
      await page.keyboard.up('KeyD')
    }
    console.log(`[${cores}] SUMMARY stage ${stage}: height ${lo.toFixed(3)}..${hi.toFixed(3)} off the core ${off} turn off its circle ${most.toFixed(1)} deg, fps ${(await fps(500)).toFixed(1)}`)
    await page.evaluate(() => { window.__gl.render = window.__draw })
    await shot(page, name, `speed-${cores}-stage-${stage}`)
    await page.evaluate(() => { window.__gl.render = () => {} })
  }
  await throttle(page, 0)
  await ctx.close()
}
await browser.close()
console.log('events refused by the stub:', sent, 'failed checks:', bad)
process.exit(0)
