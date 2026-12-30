/**
 * track-course-shots.mjs: the test course (?track=1, lib/track/, scene/trackRide.ts) played the way the owner plays it,
 * through the real input path: a fresh load of `?ship=1&track=1` (preview grants only), GO, and from there only keys
 * (or, on a phone, taps and holds on the HUD). Nothing is put in place by hand: no floor is built, the rider is never
 * placed, the camera is never set. The page is read, never written, after GO opens.
 *
 *   stand      on foot, GRAVITY switched on (Z, or its button): standing on the start line, nothing under the course
 *   walk       on foot, walked forward along the deck (W held): still on it
 *   mount      the Hornet's slot pressed (its number, or a tap): on the course where you stood
 *   straight   ACCEL held (Shift, or its button) to the top: 128 g/s down the main straight, from behind
 *   hairpin    in the banked BOWL 64, from behind
 *   loop       in the LOOP 96, from behind
 *   lap        a whole lap ridden: the last and the best under the clock
 *   reseat     out of the seat (the slot again) and back in: on the course again where you got on
 *   land       on foot, a jump on the deck (Space): back down on it
 * SHOT_PART=lap (stand .. lap) or more (stand, mount, a short ride, reseat, land); both by default.
 *
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: start the dev server, then node scripts/track-course-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=390x844 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/track-shots'
const PART = process.env.SHOT_PART ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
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
  await page.goto(`${URL}?ship=1&track=1`)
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
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  const pressHornet = async () => {
    if (touch) await page.locator('.terrain-slot').nth(slotKey).tap()
    else await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { if (touch) await tapText(/GRAVITY/); else await page.keyboard.press('KeyZ') }
  const accel = async (on) => { if (touch) await hold(/ACCEL/, on); else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  const s0 = await state()
  check(name, 'the course is laid at the start, its walls given to WALK', s0.laid && s0.walls > 100, JSON.stringify(s0))
  // On foot: GRAVITY on, standing on the start line.
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  const s1 = await state()
  await shot('stand')
  check(name, 'GRAVITY on, standing on the deck (not falling through it)', s1.gravity && !s1.falling && s1.onDeck && JSON.stringify(s1.anchor) === JSON.stringify(s0.anchor), JSON.stringify(s1))

  if (!touch) {
    await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW')
    await page.waitForTimeout(1200)
    const s2 = await state()
    await shot('walk')
    check(name, 'walked along the deck on foot, still on it', s2.onDeck && !s2.falling && JSON.stringify(s2.anchor) !== JSON.stringify(s1.anchor), JSON.stringify(s2))
  }

  // Mount the Hornet where you stand.
  await pressHornet()
  const s3 = await until((s) => s.riding, 6000)
  check(name, 'the Hornet sat in on the deck: on the course where you stood', s3.seated === 'hornet' && s3.riding && s3.piece === 'GATE', JSON.stringify(s3))
  await dismiss()
  if (!touch) { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (!out) await page.keyboard.press('KeyV') }
  await page.waitForTimeout(1200)
  await shot('mount')

  await accel(true)
  const s4 = await until((s) => s.v >= 127, 30000)
  await shot('straight')
  check(name, 'ACCEL held: 128 g/s on the course, the HUD reading it', s4.v >= 127 && s4.speed >= 126 && s4.mode === 'road', JSON.stringify(s4))

  if (PART !== 'more') {
    const t0 = Date.now(), c0 = s4.clock
    const took = { hairpin: false, loop: false }
    let lost = false, s = s4
    while (Date.now() - t0 < 200000) {
      s = await state()
      if (!s.riding || !s.seated) { lost = true; break }
      if (!took.hairpin && s.piece === 'BK-64-180' && s.frac > 0.3) { await shot('hairpin'); took.hairpin = true }
      if (!took.loop && s.piece === 'LOOP-96' && s.frac > 0.3) { await shot('loop'); took.loop = true }
      if (s.last !== null) break
      await page.waitForTimeout(40)
    }
    console.log(`[${name}] lap: ${(Date.now() - t0) / 1000} s of the wall's clock, ${Math.round((s.clock - c0) * 100) / 100} s of the ride's`)
    await page.waitForTimeout(1500)
    await shot('lap')
    const hud = await page.evaluate(() => (document.querySelector('.track-lap')?.textContent ?? '').replace(/\s+/g, ' ').trim())
    check(name, 'a whole lap ridden from the start line, never off: its time at 128 g/s, on the HUD', !lost && s.last > 69 && s.last < 76 && /1:1\d\.\d\d/.test(hud) && took.hairpin && took.loop, `${JSON.stringify(s)} hud:"${hud}" took:${JSON.stringify(took)}`)
  } else {
    await page.waitForTimeout(3000)
  }
  await accel(false)

  if (PART !== 'lap') {
    // Out of the seat and back in.
    await pressHornet()
    await until((s) => !s.seated, 5000)
    await page.waitForTimeout(1500)
    const s5 = await state()
    check(name, 'out of the seat: on foot on the deck where you got on', !s5.seated && !s5.riding && s5.onDeck && !s5.falling, JSON.stringify(s5))
    await pressHornet()
    const s6 = await until((s) => s.riding, 6000)
    await page.waitForTimeout(800)
    await shot('reseat')
    check(name, 'back in the seat: on the course again', s6.seated === 'hornet' && s6.riding, JSON.stringify(s6))
    await pressHornet()
    await until((s) => !s.seated, 5000)
    await page.waitForTimeout(1500)
    // On foot, a jump on the deck: back down on it.
    if (touch) await tapText(/JUMP/); else await page.keyboard.press('Space')
    const up = await until((s) => s.falling, 3000)
    const down = await until((s) => !s.falling, 8000)
    await page.waitForTimeout(800)
    const s7 = await state()
    await shot('land')
    check(name, 'a jump on foot comes back down onto the deck', up.falling && !down.falling && s7.onDeck, JSON.stringify({ up: up.falling, s7 }))
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
