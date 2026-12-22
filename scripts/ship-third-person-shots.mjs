/**
 * ship-third-person-shots.mjs: the ship in VIEW (store/useShip.ts, store/followView.ts, scene/ships/ShipOutside.tsx), on
 * a phone held upright with a finger (390 by 844) and a desktop with a mouse (1440 by 900):
 *   s1-seat         in the seat, the cockpit
 *   s2-behind       VIEW pressed: the ship from behind, the throttle still up, the speed on its plate
 *   s3-cruise       a throttle step on, cruising with nothing held
 *   s4-turn         the throttle pushed sideways (a finger) or the mouse moved: it turns and leans
 *   s5-burn         the afterburner
 *   s6-parked       a drag: free, the throttle at zero, still seated
 *   s7-recalled     RECALL: behind it, the throttle still at zero
 *   s8-tight        no room behind: the camera is in the seat by itself
 *   s9-open-again   room again: behind it by itself
 *   s10-out         its slot tapped from behind: on foot, seen from behind
 *
 * Nothing reaches a relay (view-behind-shots.mjs says how), and nothing is signed: LOCAL.
 *
 * Usage: start the dev server, then node scripts/ship-third-person-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/ship-third-person-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
let bad = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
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
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(3000)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
    const c = await import('/src/terrain/surveyCard.ts')
    setTimeout(() => c.closeSurveyCard(), 1500)
  })
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(1100)
    if (i < 0) return 'no ship on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated', !/no/.test(seated), seated)
  const ship = (what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])
  const say = () => page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const f = await import('/src/store/followView.ts')
    const s = await import('/src/store/useShip.ts')
    const fl = (await import('/src/lib/ships/flight.ts')).shipFlight
    let out = false, cockpit = 0
    window.__scene?.traverse((o) => { if (o.name === 'ship-outside') { let v = true; for (let p = o; p; p = p.parent) v = v && p.visible; out = v } if (/cockpit/i.test(o.name)) cockpit++ })
    const button = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall')
    const lever = document.querySelector('.ship-throttle')
    return {
      behind: f.following(), outside: f.useFollowView.getState().outside, free: cs.viewing(), button: button?.textContent?.replace(/[VX]$/, '') ?? null,
      seated: s.useShip.getState().seated?.id ?? null, step: s.useShip.getState().step, parked: s.shipParked(), speed: Math.round(fl.speed * 10) / 10,
      plate: document.querySelector('.ship-speed__n')?.textContent ?? null, lever: !!lever, ship: out, steer: f.steerNow(), at: `${cs.cursor.x},${cs.cursor.y},${cs.cursor.z}`,
    }
  })
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${step}-${name}.png`, timeout: 90000 }); const s = await say(); console.log(`[${name}] ${step} ${JSON.stringify(s)}`); return s }
  const cdp = opts.hasTouch ? await ctx.newCDPSession(page) : null
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id = 1]) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) })
  const drag = async (x, y, dx, dy, steps = 8) => {
    if (cdp) {
      await touch('touchStart', [[x, y]])
      for (let i = 1; i <= steps; i++) { await touch('touchMove', [[x + (dx * i) / steps, y + (dy * i) / steps]]); await page.waitForTimeout(40) }
      await touch('touchEnd', [])
    } else {
      await page.mouse.move(x, y); await page.mouse.down()
      for (let i = 1; i <= steps; i++) { await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps); await page.waitForTimeout(40) }
      await page.mouse.up()
    }
  }
  const mode = async () => {
    const at = await page.evaluate(() => { const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit'); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })
    if (cdp) { await touch('touchStart', [at]); await page.waitForTimeout(60); await touch('touchEnd', []) } else { await page.keyboard.press('KeyV') }
    await page.waitForTimeout(1800)
  }
  const face = (x, y, z) => page.evaluate(async ([x, y, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y, z }), [x, y, z])
  // The mouse free, as Esc leaves it (a click in the scene captures it again).
  const freeTheMouse = async () => { if (!cdp) { await page.evaluate(() => document.exitPointerLock()); await page.waitForTimeout(600) } }
  const cx = opts.viewport.width / 2, cy = opts.viewport.height * 0.33

  // Open space round the ship: this page's own field, never saved or sent.
  const clear = (solid) => page.evaluate(async (solid) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession, h = t.offsetOf(s, t.headNow())
    // Every chunk round the ship, wherever it has flown to: open, and there to be written.
    for (const slot of s.world.slots) if (!solid || !slot.blocks) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
    let n = 0
    if (solid) for (let x = -6; x <= 6; x++) for (let y = -5; y <= 6; y++) for (let z = -6; z <= 6; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1 && s.world.setCs(h[0] + x, h[1] + y, h[2] + z, 1)) n++
    if (!solid) for (let x = -60; x <= 60; x++) for (let z = -60; z <= 60; z++) s.world.setCs(h[0] + x, h[1] - 6, h[2] + z, (Math.floor(x / 4) + Math.floor(z / 4)) % 2 ? 1 : 5)
    s.version++
    return n
  }, solid)
  await clear(false)
  await face(0.2, -0.1, 1); await page.waitForTimeout(3000)
  await shot('s1-seat')
  await mode()
  const behind = await shot('s2-behind')
  check(name, 'VIEW: behind the ship, seated, the ship drawn, its speed on the plate', behind.behind && behind.seated && behind.ship && behind.plate !== null && (!cdp || behind.lever))
  await ship('setThrottle', 2); await page.waitForTimeout(4000)
  const cruise = await shot('s3-cruise')
  check(name, 'it cruises, seen from behind', cruise.behind && cruise.step === 2 && cruise.speed > 1 && cruise.at !== behind.at)
  if (cdp) {
    const b = await page.evaluate(() => { const r = document.querySelector('.ship-throttle').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })
    await touch('touchStart', [b]); await touch('touchMove', [[b[0] + 30, b[1]]]); await touch('touchMove', [[b[0] + 55, b[1]]]); await page.waitForTimeout(900)
  } else { await page.evaluate(async () => { const l = await import('/src/lib/walkLook.ts'); window.__t = setInterval(() => l.walkLookBy(14, 0), 40) }); await page.waitForTimeout(900) }
  const turn = await shot('s4-turn')
  check(name, 'it turns, cruising on', turn.behind && turn.step === 2 && (!cdp || turn.steer > 0.5))
  if (cdp) await touch('touchEnd', []); else await page.evaluate(() => clearInterval(window.__t))
  await ship('holdBurn', true); await page.waitForTimeout(2500)
  await shot('s5-burn'); await ship('holdBurn', false)
  if (!cdp) { await page.evaluate(() => document.exitPointerLock()); await page.waitForTimeout(600) }
  await drag(cx, cy, 130, 30); await page.waitForTimeout(1500)
  const parked = await shot('s6-parked')
  check(name, 'a drag parks it: seated, the throttle at zero, RECALL', parked.free && parked.seated && parked.parked && parked.step === 0 && parked.ship && /RECALL/.test(parked.button))
  await mode()
  const back = await shot('s7-recalled')
  check(name, 'RECALL: behind it again, at zero, where it was', back.behind && back.seated && !back.parked && back.step === 0 && back.at === parked.at)
  const walls = await clear(true); await page.waitForTimeout(3000)
  const tight = await shot('s8-tight')
  check(name, 'no room: the camera is in the seat, VIEW still on', tight.behind && !tight.outside && !tight.ship && /VIEW/.test(tight.button), `cells ${walls}`)
  await clear(false); await page.waitForTimeout(3000)
  check(name, 'room again: behind it by itself', (await shot('s9-open-again')).outside)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; (await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(1100), true) })
  await page.waitForTimeout(1500)
  const out = await shot('s10-out')
  check(name, 'its slot from behind: out, on foot, still behind you', !out.seated && out.behind && !out.ship)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all ok')
process.exit(bad ? 1 : 0)
