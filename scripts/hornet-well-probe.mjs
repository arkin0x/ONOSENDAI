/**
 * hornet-well-probe.mjs: the Cyber Hornet driven round a gravity well's core (owner, 2027-01-01: "driving the hornet
 * on a well kinda works but when you leave the y+ orientation, the bike starts to sink into the well"). A 32-core well
 * of another owner is set straight into this page's store and field under your feet (nothing placed, signed or
 * published), GRAVITY on, the Hornet sat in, and driven forward at a throttle step. Every 100 ms it logs where the walk
 * has the bike (its point over the core's surface, its up against the surface's normal there) and where the bike is
 * drawn (its eye over the surface, its up and nose against the normal), with pictures along the way.
 * LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then node scripts/hornet-well-probe.mjs [url] [out dir]
 *   SHOT_SCREEN=1440x900 or 412x915: one screen. STEP=1..4 the throttle step (1 when left out). SECONDS=8.
 *   FIRST=1 also pictures from the saddle.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-well-probe'
const CORES = Number(process.env.CORES ?? 32)
const STEP = Number(process.env.STEP ?? 1)
const SECONDS = Number(process.env.SECONDS ?? 8)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] })
let bad = 0, sent = 0
const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    // Empty chunks all round: nothing but the well's core to ride.
    const s = t.terrainSession, w = s.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    s.version++; t.useTerrain.setState({})
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: -1 })
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  console.log(`[${name}] GO opened`, entered)
  await page.waitForTimeout(3000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  console.log(`[${name}] well`, JSON.stringify(await page.evaluate(async (cores) => {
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
    return { cores }
  }, CORES)))
  await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter?.() })
  await page.waitForTimeout(5000)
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
  console.log(`[${name}] seat`, sat)
  await dismiss()
  // VIEW behind.
  const outside = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  if (!(await outside())) { await page.keyboard.press('KeyV'); await page.waitForTimeout(2500) }

  // Every frame, in the page: where the walk has the bike and where it is drawn (cheap; read back at the end).
  await page.evaluate(async () => {
    const { wellField, wellWalker, wellHold } = await import('/src/store/wellHold.ts')
    const { shipFlight } = await import('/src/lib/ships/flight.ts')
    const { walkEye } = await import('/src/lib/walkEye.ts')
    const dot = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2]
    const deg = (x) => Math.round((Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI * 10) / 10
    window.__wlog = []
    window.__wsample = () => {
      const f = wellField, b = wellWalker
      const i = b.core >= 0 ? b.core : Math.max(0, f.heldCore)
      const c = [f.cx[i], f.cy[i], f.cz[i]], rc = f.rc[i]
      const rel = [b.p[0] - c[0], b.p[1] - c[1], b.p[2] - c[2]]
      const r = Math.hypot(...rel)
      const n = rel.map((x) => x / r)
      const out = { t: Math.round(performance.now()), active: wellHold.active, onCore: b.onCore, lat: deg(n[1]), walkH: +(r - rc).toFixed(3), walkUpOff: deg(dot(b.up, n)), speed: +Math.hypot(...b.v).toFixed(1), lean: +((shipFlight.lean ?? 0) * 57.3).toFixed(1) }
      // Render axes are cyberspace's in the default view, one cell a gibson: the feet (walkEye) are the walk's point,
      // on the surface, so everything drawn is measured from them along the surface's normal there.
      const ship = window.__scene?.getObjectByName('ship-outside')
      const E = [walkEye.x, walkEye.y, walkEye.z]
      const along = (p) => +dot([p[0] - E[0], p[1] - E[1], p[2] - E[2]], n).toFixed(3)
      const cam = window.__camera
      out.camUp = along([cam.position.x, cam.position.y, cam.position.z])
      if (ship) {
        ship.updateWorldMatrix(true, false)
        const e = ship.matrixWorld.elements
        const pos = [e[12], e[13], e[14]]
        const up = [e[4], e[5], e[6]]; const ul = Math.hypot(...up)
        const fw = [-e[8], -e[9], -e[10]]; const fl = Math.hypot(...fw)
        const gp = new ship.position.constructor(); ship.parent.parent.getWorldPosition(gp)
        out.groupUp = along([gp.x, gp.y, gp.z])
        out.shipUp = along(pos)
        const d = [pos[0] - E[0], pos[1] - E[1], pos[2] - E[2]]; const du = dot(d, n)
        out.shipTan = +Math.hypot(d[0] - du * n[0], d[1] - du * n[1], d[2] - du * n[2]).toFixed(3)
        out.shipUpOff = deg(dot(up.map((x) => x / ul), n))
        out.nosePitch = +(90 - deg(dot(fw.map((x) => x / fl), n))).toFixed(1)
        out.shown = ship.visible
      }
      return out
    }
    const tick = () => { try { window.__wlog.push(window.__wsample()) } catch (e) { window.__wlog.push({ err: String(e) }) } requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  const sample = () => page.evaluate(() => window.__wsample())
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }
  const station = async (what) => {
    console.log(`[${name}] ${what} 3P`, JSON.stringify(await sample()))
    await shot(`${what}-3p`)
    await page.keyboard.press('KeyV'); await page.waitForTimeout(2000)
    console.log(`[${name}] ${what} 1P`, JSON.stringify(await sample()))
    await shot(`${what}-1p`)
    await page.keyboard.press('KeyV'); await page.waitForTimeout(2000)
  }
  await station('lat0')
  // Drive on at the step asked, stopping to look at each latitude.
  for (const L of [45, 90, 135, 175]) {
    await page.evaluate(async (step) => { (await import('/src/store/useShip.ts')).setThrottle(step) }, STEP)
    const t0 = Date.now()
    let s = await sample()
    while (Date.now() - t0 < SECONDS * 1000 && !(s.lat >= L)) { await page.waitForTimeout(50); s = await sample() }
    console.log(`[${name}] moving at lat ${L}`, JSON.stringify(s))
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setThrottle(0) })
    await page.waitForTimeout(2500)
    await station(`lat${L}`)
  }
  const log = await page.evaluate(() => window.__wlog)
  console.log(`[${name}] frames`, log.length)
  for (let j = 0; j < log.length; j += 6) console.log(`[${name}] f`, JSON.stringify(log[j]))
  await ctx.close()
}
await browser.close()
console.log('events refused by the stub:', sent, 'page errors:', bad)
process.exit(bad ? 1 : 0)
