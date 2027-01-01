/**
 * hornet-pads-shots.mjs: the Cyber Hornet's racer pads on the test course (?ship=1&track=1) through the real input path:
 * the boilerplate of scripts/hornet-morning-shots.mjs (fresh load, GO, GRAVITY, the Hornet's slot), then:
 *   jump       JUMP after a long ride: ACCEL held round the course, JUMP pressed every few seconds, the walker logged
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/hornet-pads-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=390x844 (or 1440x900),
 *   SHOT_PART=jump (one part only), RIDE_MS (the long ride's length).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-pads'
const PART = process.env.SHOT_PART ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // Only when asked by name (SHOT_SCREEN=412x915): a larger phone.
  ...(process.env.SHOT_SCREEN === '412x915' ? [{ name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }] : []),
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const touch = opts.hasTouch
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&track=1${process.env.EXTRA ?? ''}`)
  await page.waitForTimeout(3000)
  // Past the newcomer's first screens and into GO, as a returning player is (setup, not play).
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  // Where the horizon and the bike's top are on the screen, in pixels from the top (the camera and the bike read from
  // the scene; nothing is drawn): the horizon is the camera's way laid flat on the bike's up, far off.
  const measure = () => page.evaluate(() => {
    const cam = window.__camera, sc = window.__scene
    if (!cam || !sc) return null
    let tyre = null
    sc.traverse((o) => { if (!tyre && o.isMesh && o.name === 'tyre' && o.visible) tyre = o })
    if (!tyre) return null
    const body = tyre.parent?.parent ?? tyre.parent
    const V = cam.position.constructor, H = innerHeight
    const up = new V().setFromMatrixColumn(body.matrixWorld, 1).normalize()
    const fwd = new V(0, 0, -1).applyQuaternion(cam.quaternion)
    const flat = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize()
    const hz = cam.position.clone().addScaledVector(flat, 1e4).project(cam)
    let top = Infinity
    body.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return
      // Every vertex of the bike as drawn (not boxes round its parts).
      const pos = o.geometry.attributes.position
      if (!pos || o.material?.transparent && o.name !== 'tyre') return
      const p = new V()
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(cam)
        if (p.z < 1 && Math.abs(p.x) <= 1.2) top = Math.min(top, (0.5 - p.y / 2) * H)
      }
    })
    const horizon = (0.5 - hz.y / 2) * H
    return { horizon: Math.round(horizon), center: Math.round(H / 2), bikeTop: Math.round(top), gap: Math.round(top - horizon) }
  })
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const r = track.rider, c = track.course
    // How far your published place (the anchor) is from the bike, gibsons; and whether you are in WALK.
    // placeGap: where you are (the walker; in VIEW, your avatar) from the bike; chainGap: the last published hop's end.
    let gap = null, chain = null
    if (track.laid && cs.anchor) {
      const { toWorld } = await import('/src/lib/track/walls.ts')
      const o = toWorld(track.laid, r.at[0], r.at[1], r.at[2], [0, 0, 0]), l = track.laid.origin
      const d = (p) => Math.round(Math.hypot(Number(p.x - l.x) - o[0], Number(p.y - l.y) - o[1], Number(p.z - l.z) - o[2]))
      gap = d(cs.walking ? cs.cursor ?? cs.anchor : cs.anchor)
      chain = d(cs.anchor)
    }
    return {
      walking: cs.walking, placeGap: gap, chainGap: chain,
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      anchor: cs.anchor ? [String(cs.anchor.x % 100000n), String(cs.anchor.y % 100000n), String(cs.anchor.z % 100000n)] : null,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c ? c.placed[r.piece].def.id : null, frac: c ? Math.round((r.s / c.placed[r.piece].L) * 100) / 100 : 0,
      mode: r.mode, v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(60); s = await state() } return s }


  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  const pressHornet = async () => {
    if (touch) await page.locator('.terrain-slot').nth(slotKey).tap()
    else await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /GRAVITY/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyZ') }
  const s0 = await state()
  check(name, 'the course is laid at the start', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  await pressHornet()
  const s3 = await until((s) => s.riding, 6000)
  check(name, 'the Hornet sat in on the deck', s3.seated === 'hornet' && s3.riding, JSON.stringify(s3))
  await dismiss()
  const outside = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  const view = async (out) => { if ((await outside()) !== out) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }

  // The walker under the bike, read only: its fall, how far it stands from the bike, the settings taken and refused.
  const walker = () => page.evaluate(async () => {
    const tr = await import('/src/scene/trackRide.ts')
    const uw = await import('/src/store/useWalk.ts')
    const we = await import('/src/lib/walkEye.ts')
    const f = uw.fallState?.()
    return { fall: !!f, rose: !!f?.rose, walkFall: !!we.walkFall.active, set: { ...tr.walkerSet }, mode: tr.track.rider.mode }
  })

  // JUMP after a long ride (owner, 2027-01-01: "JUMP stops working after a while"): ACCEL held round the course, JUMP
  // pressed every few seconds; each press should take the bike off the deck within half a second.
  if (PART === '' || PART === 'jump') {
    await view(true)
    await page.keyboard.down('ShiftLeft')
    let pressed = 0, leapt = 0, firstDead = null
    const t0 = Date.now()
    const RIDE_MS = Number(process.env.RIDE_MS ?? 90000)
    while (Date.now() - t0 < RIDE_MS) {
      await page.waitForTimeout(2500)
      const before = await state()
      if (before.mode !== 'road') continue
      const w0 = await walker()
      await page.keyboard.down('Space'); await page.waitForTimeout(120); await page.keyboard.up('Space')
      const after = await until((s) => s.mode !== 'road', 900)
      const w1 = await walker()
      pressed++
      const ok = after.mode !== 'road'
      if (ok) leapt++
      else if (firstDead === null) firstDead = Math.round((Date.now() - t0) / 1000)
      console.log(`[${name}] jump ${pressed} at ${Math.round((Date.now() - t0) / 1000)} s: ${ok ? 'leapt' : 'DEAD'} piece ${before.piece} v ${before.v} gap ${before.placeGap} walker ${JSON.stringify(w0)} -> ${JSON.stringify(w1)}`)
      if (!ok && pressed % 3 === 0) await shot(`jump-dead-${pressed}`)
      await until((s) => s.mode === 'road', 4000)
    }
    await page.keyboard.up('ShiftLeft')
    await shot('jump-long-ride')
    check(name, 'JUMP after a long ride: every press on the deck takes the bike off it', pressed >= 10 && leapt === pressed, JSON.stringify({ pressed, leapt, firstDead }))
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
