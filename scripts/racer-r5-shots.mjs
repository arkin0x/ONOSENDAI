/**
 * racer-r5-shots.mjs: the three racers (UNDERTOW, APSIS, NOCTURNE) after round 5 on THE TIDEWAY, the way
 * hover-entrants-shots.mjs drives them (a fresh `?ship=1&undertow=1`, GO, GRAVITY on, the craft's hotbar key pressed on
 * the start line). Checked and drawn:
 *   seated     the key that seats it (APSIS 7, NOCTURNE 8 on today's bar), the cluster: STEER's keys (Q A, D E; APSIS's
 *              SPACE and C), AUTO AIRBRAKE over LOOK: off on a desk, on on a phone
 *   grid       from behind on the start line, the whole HUD
 *   autobrake  AUTO AIRBRAKE switched (a click, a tap): kept on the device; switched back
 *   held       driven, the turn held at full lock: with AUTO AIRBRAKE off (a desk) no airbrake; E (a desk) opens it; with
 *              it on, nothing at first, then it eases in
 *   seat       the seat view parked (NOCTURNE's dash bars beside the speed)
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/racer-r5-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900);
 * CRAFT=undertow,apsis,nocturne (the default).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/racer-r5-shots'
mkdirSync(OUT, { recursive: true })
const CRAFTS = (process.env.CRAFT ?? 'undertow,apsis,nocturne').split(',').map((s) => s.trim()).filter(Boolean)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) for (const craft of CRAFTS) {
  const { name: screenName, ...opts } = screen
  const name = `${craft}-${screenName}`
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
  const entered = await page.evaluate(async (craft) => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/looks.ts')).SHIP_PARTS[craft].model.load()
    return t.useTerrain.getState().active && !!t.terrainSession
  }, craft)
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const isPhone = screenName.startsWith('412')
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${craft}-${what}-${screenName}.png`, timeout: 120000 }) }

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
      mode: r.mode, psi: Math.round(r.psi * 100) / 100, w: Math.round(r.w), v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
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
  const slotKey = await page.evaluate(async (craft) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(SHIP_KINDS.find((k) => k.id === craft).itemId)
  }, craft)
  const pressHornet = async () => {
    await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { await page.keyboard.press('KeyZ') }
  // Shift held past a moment drops DRIVE into its top detent (lib/ships/undertow/pad.ts hoverLock): let go, a tap of S
  // lets the detent go too (a coast only), so the craft is not left driving.
  const lockNow = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); return { locked: p.hoverPad.locked, drive: p.hoverDrive() } })
  // S held until the detent lets go (the ride's frames are slow on the runner's GPU), at most 3 s.
  const letDetent = async () => {
    await page.keyboard.down('KeyS')
    for (const t0 = Date.now(); Date.now() - t0 < 3000; ) { await page.waitForTimeout(60); if (!(await lockNow()).locked) break }
    await page.keyboard.up('KeyS')
  }
  const accel = async (on) => { if (on) await page.keyboard.down('ShiftLeft'); else { await page.keyboard.up('ShiftLeft'); await letDetent() } }


  const s0 = await state()
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  check(name, `${craft} on the bar at key ${slotKey + 1}`, slotKey >= 0, String(slotKey + 1))
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, `key ${slotKey + 1} seats ${craft} on the course`, s3.seated === craft && s3.riding, JSON.stringify(s3))
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }
  await view(true)
  await page.waitForTimeout(2000)
  const sw = page.locator('.autobrake').first()
  const swOn = async () => (await sw.getAttribute('aria-checked')) === 'true'
  check(name, 'AUTO AIRBRAKE in the cluster over LOOK', (await sw.count()) === 1 && (await sw.innerText()).replace(/\s+/g, ' ').includes('AUTO AIRBRAKE'))
  const defOn = await swOn()
  check(name, `AUTO AIRBRAKE starts ${isPhone ? 'on (a touch screen)' : 'off (a desk)'}`, defOn === isPhone, String(defOn))
  const caps = await page.evaluate(() => [...document.querySelectorAll('.hoversteer .terrain-key')].map((k) => { const b = k.getBoundingClientRect(); return { t: k.textContent, vis: b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight } }))
  if (!isPhone) {
    const want = craft === 'apsis' ? ['Q', 'A', 'D', 'E', 'SPACE', 'C'] : ['Q', 'A', 'D', 'E']
    check(name, `STEER shows its keys (${want.join(' ')})`, want.every((k) => caps.some((c) => c.t === k && c.vis)), JSON.stringify(caps))
  } else check(name, 'no key caps on a phone', caps.length === 0, JSON.stringify(caps))
  await shot('grid')
  const lookBox = await page.locator('.hoverpad.hoverlook').first().boundingBox(), swBox = await sw.boundingBox()
  check(name, 'AUTO AIRBRAKE stands over LOOK, clear of it', !!lookBox && !!swBox && swBox.y + swBox.height <= lookBox.y + 1 && Math.abs((swBox.x + swBox.width / 2) - (lookBox.x + lookBox.width / 2)) < 30, JSON.stringify({ lookBox, swBox }))
  // Switched: a tap on a phone, a click on a desk; kept on the device; back again.
  if (isPhone) await sw.tap(); else await sw.click()
  await page.waitForTimeout(400)
  const kept = await page.evaluate(() => localStorage.getItem('onosendai:autoAirbrake'))
  check(name, 'AUTO AIRBRAKE switched and kept on this device', (await swOn()) === !defOn && kept === (!defOn ? '1' : '0'), JSON.stringify({ on: await swOn(), kept }))
  await shot('autobrake')
  if (isPhone) await sw.tap(); else await sw.click()
  await page.waitForTimeout(300)
  check(name, 'switched back', (await swOn()) === defOn)
  const live = () => page.evaluate(async () => { const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; const f = (await import('/src/lib/ships/flight.ts')).shipFlight; const tr = (await import('/src/scene/trackRide.ts')).track; return { bl: u.brakeL, br: u.brakeR, steer: f.strafe, v: tr.rider.v, mode: tr.rider.mode } })
  // Driven, then the turn held at full lock on the main straight's long run.
  // Back on the main straight's start at 200, riding (never paused): each held turn starts the same.
  const place = () => page.evaluate(async () => {
    const tr = await import('/src/scene/trackRide.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 60; r.w = -30; r.psi = 0; r.v = 200
    t.paused = false
  })
  // Samples every 100 ms until `done` or `ms`: [seconds, steer, right airbrake].
  const watch = async (done, ms) => { const out = [], t0 = Date.now(); while (Date.now() - t0 < ms) { const x = await live(); out.push([(Date.now() - t0) / 1000, x.steer, x.br, x.mode]); if (done(x)) break; await page.waitForTimeout(100) } return out }
  const fmt = (seq) => JSON.stringify(seq.map(([t, st, br, m]) => [t.toFixed(1), st.toFixed(2), br.toFixed(2), m]))
  if (!isPhone) {
    await accel(true)
    await until((s) => s.v >= 150, 30000)
    await place()
    await page.keyboard.down('KeyD')
    const off = await watch(() => false, 2500)
    check(name, 'D held at full lock with AUTO AIRBRAKE off: no airbrake', off.every((x) => x[2] < 0.02) && off.at(-1)[1] > 0.99, fmt(off))
    await page.keyboard.down('KeyE')
    const e = await watch((x) => x.br > 0.6, 3000)
    check(name, 'E held opens the right airbrake by hand', e.at(-1)[2] > 0.6, fmt(e))
    await shot('held-e')
    await page.keyboard.up('KeyE')
    await page.keyboard.up('KeyD')
    await page.waitForTimeout(800)
    await sw.click()
    await page.waitForTimeout(200)
    check(name, 'the switch gave the focus back (Space and Enter stay the ride\'s)', await page.evaluate(() => !document.activeElement?.closest?.('.autobrake')))
    await place()
    await page.keyboard.down('KeyD')
    const seq = await watch((x) => x.br > 0.5, 8000)
    const sat = seq.findIndex((x) => x[1] >= 0.995), open = seq.findIndex((x) => x[2] > 0.05)
    check(name, 'AUTO AIRBRAKE on, D held: shut up to full lock and a moment past it, then eased in', sat >= 0 && open > sat && seq[sat][2] < 0.02 && seq.at(-1)[2] > 0.5, fmt(seq))
    await shot('held-auto')
    await page.keyboard.up('KeyD')
    await sw.click()
    await accel(false)
  }
  await view(false)
  await page.waitForTimeout(2000)
  await shot('seat')
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
