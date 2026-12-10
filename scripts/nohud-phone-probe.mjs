/**
 * nohud-phone-probe.mjs: No HUD on a phone (hud/noHud.ts; owner, 2026-12-10, item #50: "the no hud toggle doesnt do
 * anything"; ruling B, "B, but you can still move and jump/down/gravity").
 *
 * One page per screen (a phone held upright with a finger, 390 by 844, by default; also a tablet with a finger and a
 * desktop with a mouse). In MAIN (WALK in TERRAIN) it:
 *   1. shoots the screen with No HUD off, then on;
 *   2. with No HUD on and nothing shown, drags a finger where the stick sits and reads the avatar's position before and
 *      after; taps where JUMP sits and reads the avatar's height through the jump; checks a tap on the scene keeps the
 *      unseen controls; taps where DOWN sits (GRAVITY while gravity is on) and reads that gravity went off (flight);
 *   3. shoots flight (gravity off) with No HUD off and on;
 *   4. taps where the menu button sits: the whole HUD is back (shot), a touch of the HUD 2 s in keeps it back past
 *      MENU_REVEAL_MS from the first tap, and it goes MENU_REVEAL_MS after that touch;
 *   5. opens VIEW and shoots it with No HUD off and on, then holds fly forward where it sits, unseen, and reads the camera.
 * It prints what it read at each step as JSON lines.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (EOSE only), LOCAL is
 * set before load, and nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5341), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/nohud-phone-probe.mjs [http://localhost:5341/] [out dir] [screens]
 * where screens is a comma list of phone, tablet, desktop (phone by default).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5341/'
const OUT = process.argv[3] ?? '/tmp/nohud-phone-probe'
const WANT = (process.argv[4] ?? 'phone').split(',')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const SCREENS = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: 'tablet', viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => WANT.includes(s.name))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const log = (name, step, data) => console.log(JSON.stringify({ screen: name, step, ...data }))

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  // Sockets answered here: a REQ ends at once; an EVENT is never answered and goes nowhere.
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active
  })
  if (!entered) { log(name, 'terrain', { error: 'TERRAIN did not open' }); await ctx.close(); continue }
  await page.waitForTimeout(3500)
  // WHAT CHANGED, the tutorial's chest offer and any other card put away first: a modal hides the controls' box.
  const clearCards = () => page.evaluate(async () => {
    const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
    if (wc.getState().open) wc.getState().dismiss()
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
  })
  await page.waitForTimeout(6000)
  await clearCards(); await page.waitForTimeout(1500); await clearCards()
  // Gravity on, as WALK starts: JUMP jumps and DOWN's face is GRAVITY.
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await page.waitForTimeout(2500)

  const noHud = (on) => page.evaluate(async (on) => { (await import('/src/store/hudSwitches.ts')).noHud.set(on) }, on)
  const state = () => page.evaluate(async () => {
    const cs = window.__store.getState()
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const pad = (await import('/src/store/usePad.ts')).usePad.getState()
    const rev = (await import('/src/hud/noHud.ts')).useMenuReveal.getState()
    const app = document.querySelector('.app')
    return {
      walking: cs.walking, gravity: w.gravity, padOpen: pad.open,
      pos: cs.position ? [String(cs.position.x), String(cs.position.y), String(cs.position.z)] : null,
      appNoHud: app?.classList.contains('app--nohud') ?? null, reveal: rev,
      chipsShown: (() => { const e = document.querySelector('.instruments'); return e ? getComputedStyle(e).display !== 'none' : null })(),
    }
  })
  /** The camera's eye height each frame for `ms` (the avatar's rise in a jump shows there first). */
  const eyeTrace = (ms) => page.evaluate((ms) => new Promise((done) => {
    const out = []; const t0 = performance.now()
    const tick = () => { const r = window.__rig?.(); if (r) out.push(r.position[1]); if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(out) }
    requestAnimationFrame(tick)
  }), ms)
  const centre = async (sel) => { if (!(await page.locator(sel).count())) return null; const b = await page.locator(sel).first().boundingBox({ timeout: 5000 }).catch(() => null); return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2, b } : null }
  const tap = async (p) => { if (opts.hasTouch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y) }
  const shot = (step) => page.screenshot({ path: `${OUT}/${name}-${step}.png`, timeout: 120000 })
  const hitAt = (p) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}` : null }, [p.x, p.y])

  // 1. MAIN, No HUD off and on.
  await clearCards()
  await noHud(false); await page.waitForTimeout(800)
  log(name, '1-off', await state()); await shot('1-terrain-walk-nohud-off')
  await noHud(true); await page.waitForTimeout(1200)
  log(name, '1-on', await state()); await shot('1-terrain-walk-nohud-on')

  if (opts.hasTouch) {
    // 2a. A drag where the stick sits: the zone is unseen but there.
    const stick = await centre('.walkstick')
    const cdp = await ctx.newCDPSession(page)
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7, radiusX: 4, radiusY: 4, force: 1 }] })
    // 2e. Turning by a drag on the scene, the LOOK ball hidden (it is not the only way to look): the camera turns.
    const dragLook = async (step) => {
      // The camera's own turn (WALK's rig turns the camera, not the orbit target): its quaternion, read as an angle to the start.
      const quat = () => page.evaluate(() => { const q = window.__camera?.quaternion; return q ? [q.x, q.y, q.z, q.w] : null })
      const q0 = await quat()
      const sx = screen.viewport.width * 0.5, sy = screen.viewport.height * 0.35
      await touch('touchStart', sx, sy)
      for (let i = 1; i <= 12; i++) { await touch('touchMove', sx + i * 10, sy); await sleep(20) }
      await touch('touchEnd', 0, 0)
      await sleep(600)
      const q1 = await quat()
      const dot = q0 && q1 ? Math.min(1, Math.abs(q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3])) : null
      log(name, step, { turnedDeg: dot === null ? null : +(2 * Math.acos(dot) * 180 / Math.PI).toFixed(2), appNoHud: (await state()).appNoHud })
    }
    await noHud(false); await sleep(800); await dragLook('2e-scene-drag-look-nohud-off'); await noHud(true); await sleep(1000)
    await dragLook('2e-scene-drag-look-nohud-on')
    if (stick) {
      const before = await state()
      const hit = await hitAt(stick)
      await touch('touchStart', stick.x, stick.y)
      for (let i = 1; i <= 10; i++) { await touch('touchMove', stick.x, stick.y - i * 6); await sleep(30) }
      await sleep(1800)
      await touch('touchEnd', 0, 0)
      await sleep(1500)
      const after = await state()
      log(name, '2a-stick-drag', { hit, stickOpacity: await page.evaluate(() => getComputedStyle(document.querySelector('.hudpad')).opacity), before: before.pos, after: after.pos, moved: JSON.stringify(before.pos) !== JSON.stringify(after.pos), appNoHud: after.appNoHud })
    } else log(name, '2a-stick-drag', { error: 'no .walkstick zone' })
    // WHAT CHANGED opens on the first step: put away (a modal hides the controls' box), No HUD still on.
    await sleep(1500); await clearCards(); await sleep(800)
    // 2b. A tap where JUMP sits: the eye rises and comes down.
    const jump = await centre('.walkside .touchpad__key--jump')
    if (jump) {
      const hit = await hitAt(jump)
      const trace = eyeTrace(1600)
      await sleep(100)
      await touch('touchStart', jump.x, jump.y); await sleep(90); await touch('touchEnd', 0, 0)
      const ys = await trace
      log(name, '2b-jump', { hit, eyeStart: ys[0], eyeMax: Math.max(...ys), eyeEnd: ys.at(-1), rose: Math.max(...ys) - ys[0] > 0.05, appNoHud: (await state()).appNoHud })
    } else log(name, '2b-jump', { error: 'no JUMP', dom: await page.evaluate(() => ({ walkside: document.querySelectorAll('.walkside').length, keys: [...document.querySelectorAll('.walkside button')].map((b) => b.className), hudpad: document.querySelector('.hudpad')?.hidden, modal: [...document.querySelectorAll('[aria-modal="true"]')].map((m) => m.className + ': ' + (m.textContent ?? '').slice(0, 160)) })) })
    await sleep(1200)
    // 2c. A tap on open scene keeps the unseen controls (the pad does not fold).
    await touch('touchStart', screen.viewport.width / 2, screen.viewport.height * 0.3); await sleep(60); await touch('touchEnd', 0, 0)
    await sleep(800)
    const s2c = await state()
    log(name, '2c-scene-tap', { padOpen: s2c.padOpen, stickThere: await page.locator('.walkstick').count() })
    // 2d. Where DOWN sits. Gravity off (over open space it stays off): one tap goes down a cell (the eye drops); a
    // quick double tap asks for gravity (store/downGravity.ts), heard as the walk's gravity switching, even if only
    // for a moment where there is no floor. With gravity on, DOWN's face is GRAVITY and one tap turns it off.
    const down = await centre('.walkside .touchpad__key--down')
    if (down) {
      const hit = await hitAt(down)
      const g0 = (await state()).gravity
      const trace = eyeTrace(1400)
      await sleep(100)
      await touch('touchStart', down.x, down.y); await sleep(90); await touch('touchEnd', 0, 0)
      const ys = await trace
      await sleep(600)
      await page.evaluate(async () => {
        const { useWalk } = await import('/src/store/useWalk.ts')
        window.__grav = []
        window.__gravOff?.()
        window.__gravOff = useWalk.subscribe((w, p) => { if (w.gravity !== p.gravity) window.__grav.push(w.gravity) })
      })
      await page.evaluate(() => { window.__downAt = []; document.querySelector('.walkside .touchpad__key--down')?.addEventListener('pointerdown', () => window.__downAt.push(Math.round(performance.now())), { capture: true }) })
      await Promise.all([touch('touchStart', down.x, down.y), touch('touchEnd', 0, 0), touch('touchStart', down.x, down.y), touch('touchEnd', 0, 0)])
      await sleep(1500)
      const switched = await page.evaluate(() => ({ switches: window.__grav, downPressesAt: window.__downAt }))
      log(name, '2d-down-and-gravity', { hit, gravityBefore: g0, eyeStart: ys[0], eyeMin: Math.min(...ys), dropped: ys[0] - Math.min(...ys) > 0.05, gravitySwitches: switched, gravityAfter: (await state()).gravity, appNoHud: (await state()).appNoHud })
    }
  } else {
    // A desktop: Z for gravity, as always.
    await page.keyboard.press('KeyZ'); await sleep(900)
    log(name, '2-gravity-key', await state())
  }
  // 3. Flight (gravity off), No HUD on and off.
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false) })
  await sleep(4000)
  log(name, '3-flight-on', await state()); await shot('3-flight-nohud-on')
  await noHud(false); await page.waitForTimeout(900)
  log(name, '3-flight-off', await state()); await shot('3-flight-nohud-off')
  await noHud(true); await page.waitForTimeout(3600)

  // 4. The tap where the menu button sits: the whole HUD back, kept up by a touch of the HUD, gone after.
  await clearCards(); await sleep(500)
  const menu = await centre('.hamburger-menu')
  log(name, '4-menu-at', { menu: menu?.b, hit: menu ? await hitAt(menu) : null })
  // 4a. Timed in the page: every change of the reveal, from the corner tap; a touch of the HUD (the star on the row)
  // 2 s in; the HUD should stay back past 3 s and go about 3 s after that touch.
  await page.evaluate(async () => {
    const { useMenuReveal } = await import('/src/hud/noHud.ts')
    const w = window
    w.__revealLog = []
    w.__revealOff?.()
    w.__revealOff = useMenuReveal.subscribe((st) => w.__revealLog.push({ t: performance.now(), all: st.all, shown: st.shown, appNoHud: document.querySelector('.app')?.classList.contains('app--nohud') }))
  })
  const tapAt = await page.evaluate(() => performance.now())
  await tap(menu)
  await page.evaluate(() => new Promise((done) => setTimeout(() => {
    const star = document.querySelector('.terraindock__btn--star')
    const b = star?.getBoundingClientRect()
    const at = b ? document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) : null
    window.__touchAt = performance.now()
    window.__touchHit = at ? String(at.className?.baseVal ?? at.className) : null
    // Down and up as events only, off the button's own act (a click would open the star's card): a touch of the HUD.
    at?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 41 }))
    at?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 41 }))
    done()
  }, 2000)))
  await sleep(4500)
  const timeline = await page.evaluate((t0) => ({ touchAtMs: Math.round(window.__touchAt - t0), touchHit: window.__touchHit, log: window.__revealLog.map((e) => ({ ms: Math.round(e.t - t0), all: e.all, shown: e.shown })) }), tapAt)
  const gone = timeline.log.find((e) => !e.all && e.ms > 0)
  log(name, '4a-reveal-timeline', { ...timeline, hudGoneAtMs: gone?.ms ?? null, keptPastFirst3s: !!gone && gone.ms > 3200, goneAboutTouchPlus3s: !!gone && Math.abs(gone.ms - (timeline.touchAtMs + 3000)) < 300 })
  log(name, '4a-after', await state())
  // 4b. The shot of the HUD back: the corner tapped again, the HUD touched each second while the slow shot is drawn.
  await tap(menu)
  await page.evaluate(() => { window.__keep = setInterval(() => { const st = document.querySelector('.terraindock__btn--star'); st?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 42 })); st?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 42 })) }, 1000) })
  await sleep(400)
  log(name, '4b-reveal', await state()); await shot('4-corner-tap-reveal')
  await page.evaluate(() => clearInterval(window.__keep))
  await sleep(3600)
  log(name, '4c-reveal-ended', await state()); await shot('4-reveal-ended')
  // 4d. A tap on the scene while the HUD is back folds nothing (review of #1220): the controls are still out after.
  if (opts.hasTouch) {
    await tap(menu); await sleep(400)
    await tap({ x: screen.viewport.width / 2, y: screen.viewport.height * 0.3 }); await sleep(3800)
    const s4d = await state()
    log(name, '4d-scene-tap-during-reveal', { padOpen: s4d.padOpen, stick: await page.locator('.walkstick').count(), jump: await page.locator('.walkside .touchpad__key--jump').count(), appNoHud: s4d.appNoHud })
  }

  // 5. VIEW: opened from MAIN's row (No HUD off), shot off and on.
  await noHud(false); await page.waitForTimeout(800)
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await sleep(1500)
  const view = await centre('.terraindock__btn--view')
  if (view) { await tap(view); await sleep(3500) }
  log(name, '5-view-off', { view: !!view, ...(await state()) }); await shot('5-view-nohud-off')
  await noHud(true); await page.waitForTimeout(1500)
  log(name, '5-view-on', await state()); await shot('5-view-nohud-on')
  // 5b. VIEW's fly forward held where it sits, unseen (owner: "you can still move"): the camera moves.
  const fwd = await centre('.flyorb--fwd')
  if (fwd) {
    const cdp = opts.hasTouch ? await ctx.newCDPSession(page) : null
    const rig = () => page.evaluate(() => window.__rig?.()?.position ?? null)
    const before = await rig()
    const hit = await hitAt(fwd)
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fwd.x, y: fwd.y, id: 9 }] })
    else { await page.mouse.move(fwd.x, fwd.y); await page.mouse.down() }
    await sleep(1200)
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    else await page.mouse.up()
    await sleep(400)
    const after = await rig()
    const moved = before && after ? Math.hypot(...[0, 1, 2].map((k) => after[k] - before[k])) : null
    log(name, '5b-view-fly-hidden', { hit, opacity: await page.evaluate(() => getComputedStyle(document.querySelector('.hudpad')).opacity), cameraMoved: moved, appNoHud: (await state()).appNoHud })
  } else log(name, '5b-view-fly-hidden', { fly: false, note: 'no fly buttons here (a touch screen flies by dragging the scene)' })
  await ctx.close()
}
await browser.close()
