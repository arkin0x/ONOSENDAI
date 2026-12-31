/**
 * undertow-shots.mjs: UNDERTOW on THE TIDEWAY (?undertow=1: lib/ships/undertow/, lib/track/hoverKit.ts) played through
 * the real input path as far as it goes: a fresh load of `?ship=1&undertow=1` (preview grants only), GO, GRAVITY on,
 * UNDERTOW's slot pressed on the start line, ACCEL held. Then, for the frames only, the ride paused and put at a place
 * of the course (scene/trackRide.ts track.rider, track.paused), the way track-course-shots' put does:
 *   grid       on the start line, from behind
 *   straight   ACCEL held down the main straight, from behind
 *   sweeper    at 256 through SWEEPER 512, high on the outer wall
 *   airbrake   the right airbrake out in the CORNER 256
 *   cork       upside down in the CORKSCREW
 *   bank       on the BANK 512
 *   seat       the seat view on the straight at 224 (the HUD, THE KEEL)
 *   seatbrake  the seat view with the left airbrake out
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/undertow-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/undertow-shots'
const PART = process.env.SHOT_PART ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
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
  await page.goto(`${URL}?ship=1&undertow=1`)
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
    await (await import('/src/lib/ships/undertow/data.ts')).loadUndertow()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const r = track.rider, c = track.course
    return {
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      anchor: cs.anchor ? [String(cs.anchor.x % 100000n), String(cs.anchor.y % 100000n), String(cs.anchor.z % 100000n)] : null,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c ? c.placed[r.piece].def.id : null, frac: c ? Math.round((r.s / c.placed[r.piece].L) * 100) / 100 : 0,
      mode: r.mode, v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(60); s = await state() } return s }

  // The HUD's controls, found by what they say (a phone's) or the keys (a desk's).
  const tapText = async (re) => { await page.locator('button').filter({ hasText: re }).first().tap() }
  const hold = async (re, on) => {
    const b = page.locator('button').filter({ hasText: re }).first()
    const box = await b.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (on) await page.mouse.down(); else await page.mouse.up()
  }
  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { UNDERTOW } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(UNDERTOW.itemId)
  })
  const pressHornet = async () => {
    if (touch) await page.locator('.terrain-slot').nth(slotKey).tap()
    else await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { if (touch) await tapText(/GRAVITY/); else await page.keyboard.press('KeyZ') }
  const accel = async (on) => { if (touch) await hold(/ACCEL/, on); else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  const s0 = await state()
  check(name, 'THE TIDEWAY laid at the start, its walls given to WALK', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  const s1 = await state()
  check(name, 'GRAVITY on, standing on the deck', s1.gravity && !s1.falling && s1.onDeck, JSON.stringify(s1))
  check(name, 'UNDERTOW on the bar', slotKey >= 0, String(slotKey))
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, 'UNDERTOW sat in on the deck: on the course', s3.seated === 'undertow' && s3.riding && s3.piece === 'HV-GATE', JSON.stringify(s3))
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) { if (touch) await tapText(/^\s*VIEW\s*$/).catch(() => page.keyboard.press('KeyV')); else await page.keyboard.press('KeyV') } await page.waitForTimeout(1500) }
  await view(true)
  await page.waitForTimeout(2500)
  await shot('grid')
  await accel(true)
  const s4 = await until((s) => s.v >= 180 || s.piece !== 'HV-GATE' && s.piece !== 'HV-ST-1024', 40000)
  await shot('straight')
  check(name, 'ACCEL held: speed building on the main straight', s4.v > 100 && s4.mode === 'road', JSON.stringify(s4))
  await accel(false)
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts')
    const st = await import('/src/lib/ships/undertow/state.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === spec.id)
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w ?? 0; r.psi = spec.psi ?? 0; r.v = spec.v ?? 256
    st.undertowLive.brakeL = spec.bl ?? 0; st.undertowLive.brakeR = spec.br ?? 0
    t.paused = true
    // Posed where it was put (a step of no time only poses: lib/track/follow.ts stepRider).
    const f = await import('/src/lib/track/follow.ts')
    f.stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    return pl.index
  }, spec)
  const frames = [
    ['sweeper', { id: 'HV-SW-512-90', s: 400, w: -34, v: 256 }],
    ['airbrake', { id: 'HV-CN-256-90', s: 200, w: 10, v: 230, br: 1 }],
    ['cork', { id: 'HV-CORK-1024', s: 512, w: 0, v: 256 }],
    ['bank', { id: 'HV-BANK-512-90', s: 400, w: 0, v: 200 }],
  ]
  for (const [what, spec] of frames) { await put(spec); await page.waitForTimeout(2500); await shot(what) }
  await view(false)
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 224 })
  await page.waitForTimeout(2500)
  await shot('seat')
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 224, bl: 1 })
  await page.waitForTimeout(1500)
  await shot('seatbrake')
  await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
