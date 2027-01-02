/**
 * vehicle-hud-shots.mjs: a vehicle's HUD (hud/VehicleHud.tsx; owner, 2027-01-02) on the test course (?ship=1&track=1),
 * through the real input path, at every size the owner tests: the boilerplate of scripts/hornet-pads-shots.mjs (fresh
 * load, GO, GRAVITY, the Hornet's slot), then
 *   ride     the lever up (a thumb on a touch screen, W on a desktop), round the course with the lap timer running; a
 *            picture from the seat and one from behind, each with the overlap check: every HUD element's box against
 *            every other, none may cross, none may leave the screen; the hotbar, the bottom row and the compass gone
 *   exit     (SHOT_EXIT sizes) EXIT gets you out and the hotbar comes back; the slot gets you in again; on a desktop the
 *            slot's number key gets you out and in with the hotbar hidden
 *   sun      (SHOT_SUN sizes) the black sun behind the deck from the seat: set down where the track stands between the
 *            eye and the sun, a picture with the seat's depth cleared the old way (before) and the new (after)
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/vehicle-hud-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915,1440x900 (some
 *   sizes only), SHOT_EXIT and SHOT_SUN (the sizes those parts run at), RIDE_S (seconds ridden before the pictures).
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/vehicle-hud'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const table = []

const phone = (w, h) => ({ name: `${w}x${h}`, viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
const desk = (w, h) => ({ name: `${w}x${h}`, viewport: { width: w, height: h }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 })
const SCREENS = [
  phone(412, 915), phone(360, 780), phone(915, 412), phone(780, 360),
  // A foldable opened (upright, then on its side) and a tablet on its side.
  phone(832, 1000), phone(1000, 832), phone(1280, 800),
  desk(1440, 900),
  // The owner's list (2027-01-02): upright phones, phones on their side, tablets both ways, desktops.
  phone(360, 640), phone(390, 844), phone(430, 932), phone(640, 360), phone(844, 390), phone(768, 1024), phone(1024, 768),
  desk(1280, 720), desk(1920, 1080),
]
const only = (env) => (process.env[env] ?? '').split(',').filter(Boolean)
const wanted = only('SHOT_SCREEN')
const EXIT_AT = only('SHOT_EXIT').length ? only('SHOT_EXIT') : ['412x915', '1440x900']
const SUN_AT = only('SHOT_SUN').length ? only('SHOT_SUN') : ['412x915', '1440x900']
const RIDE_S = Number(process.env.RIDE_S ?? 6)
/** How long the black sun's spot is looked for at each size, s. */
const SUN_S = Number(process.env.SUN_S ?? 150)

/** The HUD elements the check measures, by name: every box visible on the page for each selector. */
const PARTS = {
  // The pads by their plates: what shows (their boxes keep a clear margin round the plate, past the screen's edge).
  // A vehicle's generic slots (styles.css .app--vehicle), whichever vehicle's pads stand in them.
  steer: '.vslot-steer .vslot-plate, .vslot-steer:not(:has(.vslot-plate))',
  throttle: '.vslot-lever .vslot-plate, .vslot-lever:not(:has(.vslot-plate))',
  jump: '.vslot-under .vslot-plate, .vslot-under:not(:has(.vslot-plate))',
  look: '.vslot-look .vslot-plate, .vslot-look:not(:has(.vslot-plate))',
  middle: '.vslot-middle',
  exit: '.vehicle-exit',
  view: '.vehicle-view',
  // The seat's display as drawn, whichever craft's (terrain/ShipScreenHud.tsx).
  'speed (seat)': '.ship-screen-hud__box',
  'speed (behind)': '.ship-speed',
  lap: '.track-lap',
  // The chips at the top left: each outermost plate drawn (CHAIN, a notice, NEXT and back, a card).
  chip: '.instruments .chamfered:not(.vehicle-exit)',
  // Shown only outside a vehicle's HUD (the check says so below): measured too where they show.
  hotbar: '.terrain-hotbar', 'bottom row': '.terraindock', compass: '.compassdock .compass-3d',
  earth: '.target',
  // A racer's own HUD pieces where a branch has them (UNDERTOW's chevrons, APSIS's and NOCTURNE's).
  'racer hud': '.undertow-hud, .racer-hud, .apsis-hud, .nocturne-hud',
}
/** On foot, out of the vehicle: the chips at the top left and everything else the HUD draws there. */
const FOOT_PARTS = {
  chip: PARTS.chip, earth: PARTS.earth,
  hotbar: '.terrain-hotbar', 'bottom row': '.terraindock', compass: '.compassdock .compass-3d', menu: '.hamburger-menu',
  chat: '.chatdock__chip', stick: '.walkside', 'look pad': '.orbsquare.walklook', tools: '.terrain-tools',
}
/** What must be gone while riding. */
const GONE = { hotbar: '.terrain-hotbar', 'bottom row': '.terraindock', menu: '.hamburger-menu', chat: '.chatdock, .chatdock__chip', compass: '.compassdock .compass-3d', 'compass chips (RECENTER, LOCK UPRIGHT)': '.compasschip' }

for (const screen of SCREENS.filter((x) => !wanted.length || wanted.includes(x.name))) {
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
  await page.waitForTimeout(8000)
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
  await page.waitForTimeout(4000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)

  /** What the ride says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const c = track.course, r = track.rider
    return { seated: sh.seated?.id ?? null, riding: track.riding, gravity: w.gravity, laid: !!track.laid, walls: track.walls.length, piece: c ? c.placed[r.piece].def.id : null, mode: r.mode, speed: Math.round(f.speed), step: sh.step, lap: track.laps.startedAt === null ? null : Math.round((track.clock - track.laps.startedAt) * 10) / 10 }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(100); s = await state() } return s }
  const slot = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  // In as the owner gets in: a tap on the Hornet's slot (its number key with a mouse).
  const pressHornet = async () => { if (touch) await page.locator('.terrain-hotbar .terrain-slot').nth(slot).tap(); else await page.keyboard.press(`Digit${slot + 1}`) }
  const gravityOn = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /GRAVITY/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyZ') }
  const s0 = await state()
  check(name, 'the course is laid', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2000)
  await pressHornet()
  const s1 = await until((s) => s.riding, 8000)
  check(name, 'in the Hornet on the deck (its slot tapped)', s1.seated === 'hornet' && s1.riding, JSON.stringify(s1))
  await dismiss()
  const outside = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  // Seat or behind with VIEW (GO in the seat) at the bike's bottom right, tapped as a finger would; V with the keys.
  // What the button reads before and after is kept, and whether the view changed.
  const viewTaps = []
  const view = async (out) => {
    const was = await outside()
    if (was !== out) {
      const b = page.locator('.vehicle-view .terraindock__btn').first()
      // What it reads: its word, or its title where it is its icon alone (under 400 wide).
      const read = async () => ((await b.count()) ? ((await b.innerText()).trim() || (await b.getAttribute('title')) || '').split(/[\s.]+/)[0] || null : null)
      const word = await read()
      if (touch && word) await b.tap(); else await page.keyboard.press('KeyV')
      // The camera pulls out or in over a moment: up to 8 s for it to stand where the button says (a slow runner at
      // 1920x1080 took over 4).
      let now = await outside()
      for (let k = 0; k < 40 && now !== out; k++) { await page.waitForTimeout(200); now = await outside() }
      await page.waitForTimeout(600)
      const after = await read()
      viewTaps.push({ how: touch && word ? `tapped ${word}` : 'V', from: was ? 'behind' : 'seat', to: now ? 'behind' : 'seat', reads: after })
      check(name, `${touch && word ? `VIEW button (read ${word}) tapped` : 'V pressed'} riding: ${was ? 'behind' : 'seat'} to ${out ? 'behind' : 'seat'}, now reads ${after}`, now === out)
    } else await page.waitForTimeout(1200)
    await frames(20)
  }
  const box = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }

  // The lever up to the second or third stage: a thumb's slide on a touch screen, W held with the keys.
  const lever = await box('.racer-speed .ship-throttle')
  if (touch && lever) {
    const cdp = await ctx.newCDPSession(page)
    const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7, radiusX: 8, radiusY: 8, force: 1 }] })
    const lx = lever.x + lever.width / 2, ly = lever.y + lever.height - 40
    await t('touchStart', lx, ly)
    for (let k = 1; k <= 12; k++) { await t('touchMove', lx, ly - 10 * k); await page.waitForTimeout(40) }
    await t('touchEnd', lx, ly)
  } else { await page.keyboard.down('KeyW'); await frames(120); await page.keyboard.up('KeyW') }
  await page.waitForTimeout(500)
  let st = await state()
  if (st.step < 2) { await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(3)); console.log(`[${name}]   the lever stood at ${st.step}: set to 3 (setup)`) }
  // Round the course until a lap runs (the gate's line crossed), or RIDE_S at least.
  const t0 = Date.now()
  st = await until((s) => s.lap !== null && Date.now() - t0 > RIDE_S * 1000, RIDE_S * 1000 + 4000)
  if (st.lap === null) {
    // Set down just before the start gate at speed: the lap starts as it would (setup).
    await page.evaluate(async () => {
      const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
      const c = tr.track.course, r = tr.track.rider
      const last = c.placed.length - 1
      f.placeRider(c, r, last, Math.max(0, c.placed[last].L - 30)); r.v = 60
    })
    st = await until((s) => s.lap !== null, 15000)
    console.log(`[${name}]   no lap by riding: set down before the gate (setup); lap ${st.lap}`)
  }
  check(name, 'riding at speed with the lap timer running', st.riding && st.speed > 20 && st.lap !== null, JSON.stringify(st))

  /** Every part's boxes and the check: none crosses another, none leaves the screen, the gone parts gone. */
  const overlapCheck = async (where, foot = false) => {
    const measure = () => page.evaluate(([PARTS, GONE]) => {
      const seen = (e) => {
        const cs = getComputedStyle(e)
        if (cs.display === 'none' || cs.visibility === 'hidden') return false
        let o = 1
        for (let p = e; p && p instanceof Element; p = p.parentElement) o *= Number(getComputedStyle(p).opacity || 1)
        return o > 0.05
      }
      const boxes = []
      for (const [part, sel] of Object.entries(PARTS)) {
        for (const e of document.querySelectorAll(sel)) {
          if (!seen(e)) continue
          if (part === 'chip' && e.parentElement?.closest('.instruments .chamfered')) continue
          let r = e.getBoundingClientRect()
          // A target marker: the union of what it draws (its ring or arrow, its name and distance).
          if (part === 'earth') {
            const kids = [...e.querySelectorAll('.target__ring, .target__arrow, .target__label, .target__dist')].filter((k) => seen(k) && k.getBoundingClientRect().width > 0)
            if (!kids.length) continue
            const rs = kids.map((k) => k.getBoundingClientRect())
            r = { left: Math.min(...rs.map((q) => q.left)), top: Math.min(...rs.map((q) => q.top)), right: Math.max(...rs.map((q) => q.right)), bottom: Math.max(...rs.map((q) => q.bottom)) }
            r = { ...r, width: r.right - r.left, height: r.bottom - r.top }
          }
          if (!(r.width > 0 && r.height > 0)) continue
          const label = part === 'chip' ? `chip ${(e.className?.baseVal ?? e.className ?? '').toString().split(/\s+/).filter(Boolean).slice(0, 2).join('.') || e.tagName}` : part === 'earth' ? `marker ${(e.querySelector('.target__label')?.textContent ?? '').trim()}` : part
          // A marker in front of you (its ring on its place, or its chevron at its bearing: hud/Targets.tsx modes 'on' and
          // 'off') goes where the world puts it and passes under the HUD as you turn: a crossing of it is told, not
          // failed. One behind you stands on the screen's edge where the HUD leaves room ('back'): that one is checked.
          const onWorld = part === 'earth' && e.dataset.mode !== 'back'
          boxes.push({ part: label + (part !== 'earth' ? '' : onWorld ? ` (in front, ${e.dataset.mode})` : ' (behind, on the edge)'), onWorld, x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 })
        }
      }
      const gone = {}
      for (const [part, sel] of Object.entries(GONE)) gone[part] = [...document.querySelectorAll(sel)].some((e) => seen(e) && e.getBoundingClientRect().width > 0)
      // The chips of the top-left stack outside the status row (its own chips wrap beside the compass as ever), and where
      // each row of them starts: the stack runs across, side by side.
      const stackChips = [...document.querySelectorAll('.instruments .chamfered')].filter((e) => seen(e) && !e.parentElement?.closest('.instruments .chamfered') && !e.closest('.statusrow') && e.getBoundingClientRect().width > 0)
        .map((e) => { const r = e.getBoundingClientRect(); return { chip: (e.textContent ?? '').trim().slice(0, 24) || e.className.toString().split(/\s+/)[0], x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right) } })
      // The edge lines as drawn: each panel by its plate (what shows), for the one spacing system (styles.css .app--vehicle).
      const rect = (q) => { const e = [...document.querySelectorAll(q)].find((x) => seen(x) && x.getBoundingClientRect().width > 0); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
      const plates = {
        steer: rect(PARTS.steer), throttle: rect(PARTS.throttle), look: rect(PARTS.look), jump: rect(PARTS.jump), view: rect('.vehicle-view'), chain: rect('.instruments .explorer__toggle, .instruments .statusrow > *'),
        lap: rect('.track-lap'), speed: rect('.ship-speed--edge .ship-speed__digits, .ship-speed--edge'),
      }
      // A finger's 44 to tap on EXIT, NEXT and the fold arrow: each one's plate and its tap area past it (its ::after,
      // positioned absolute round it), and the middle of that area hits the chip.
      const taps = ['.vehicle-exit', '.instruments .nextchip', '.instruments .chipfold'].map((q) => {
        const e = [...document.querySelectorAll(q)].find((x) => seen(x) && x.getBoundingClientRect().width > 0)
        if (!e) return null
        const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after')
        const px = (v) => parseFloat(v) || 0
        const on = a.content !== 'none' && a.position === 'absolute'
        const w = on ? r.width - px(a.left) - px(a.right) : r.width, h = on ? r.height - px(a.top) - px(a.bottom) : r.height
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return { chip: q.replace(/^.* \./, '').replace(/^\./, ''), h: Math.round(r.height * 10) / 10, tap: `${Math.round(w)}x${Math.round(h)}`, ok: w >= 43.5 && h >= 43.5 && !!hit && (hit === e || e.contains(hit)) }
      }).filter(Boolean)
      // The chips' plates, for the timer's room on the top line.
      const chipRects = [...document.querySelectorAll('.instruments .chamfered')].filter((e) => seen(e) && e.getBoundingClientRect().width > 0)
        .map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } })
      // What the timer keeps clear of on the top line between the chips and LOOK (told when it is not pinned there).
      const lookL = plates.look ? plates.look.l : innerWidth, chipR = Math.max(0, ...chipRects.filter((c) => c.t < (plates.chain?.t ?? 0) + 32 && c.b > (plates.chain?.t ?? 0)).map((c) => c.r))
      const topLine = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const t = plates.chain?.t ?? 0; return r.width > 0 && r.height > 0 && r.height < innerHeight / 2 && r.top < t + 32 && r.bottom > t && r.right > chipR + 1 && r.left < lookL - 1 && !e.closest('.track-lap') && getComputedStyle(e).visibility !== 'hidden' })
        .map((e) => `${e.tagName.toLowerCase()}.${(e.className?.baseVal ?? e.className ?? '').toString().split(/\s+/).slice(0, 2).join('.')}@${Math.round(e.getBoundingClientRect().left)}-${Math.round(e.getBoundingClientRect().right)}`).slice(0, 12)
      return { boxes, gone, stackChips, plates, taps, chipRects, topLine, vw: innerWidth, vh: innerHeight }
    }, [foot ? FOOT_PARTS : PARTS, foot ? {} : GONE])
    const cross = (boxes) => {
      const hits = [], passing = []
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j]
        if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) (a.onWorld || b.onWorld ? passing : hits).push(`${a.part} x ${b.part}`)
      }
      return { hits, passing }
    }
    // A pan held on the view (RECENTER's cue, lib/viewCamera.ts) while riding: the compass chips stay gone, never over LOOK.
    if (!foot) await page.evaluate(async () => (await import('/src/lib/viewCamera.ts')).setViewPanned(true)).catch(() => undefined)
    await frames(4)
    let got = await measure()
    if (!foot) await page.evaluate(async () => (await import('/src/lib/viewCamera.ts')).setViewPanned(false)).catch(() => undefined)
    let { hits, passing } = cross(got.boxes)
    // A marker on the edge slides to its place clear of the HUD a moment after it arrives there (hud/Targets.tsx reads
    // the HUD's boxes only while one stands on the edge): a crossing with one is measured again, once, 0.8 s on.
    if (hits.some((h) => h.includes('marker '))) {
      console.log(`[${name}]   ${where}: a marker crossed on arriving, measured again: ${hits.join(', ')}`)
      await page.waitForTimeout(800)
      got = await measure()
      ;({ hits, passing } = cross(got.boxes))
    }
    const { boxes, gone, vw, vh } = got
    // On foot the walker's own HUD holds its buttons inside its rows (the bottom row round the menu and chat): only what
    // crosses the top-left chips (or a marker on the edge) counts there.
    if (foot) hits = hits.filter((h) => /chip |marker /.test(h))
    if (passing.length) console.log(`[${name}]   ${where}: a marker on its place passes under: ${passing.join(', ')}`)
    const off = boxes.filter((b) => b.x < -0.5 || b.y < -0.5 || b.x + b.w > vw + 0.5 || b.y + b.h > vh + 0.5).map((b) => b.part)
    const shown = Object.entries(gone).filter(([, v]) => v).map(([k]) => k)
    const need = (foot ? [] : ['steer', 'throttle', 'jump', 'look', 'exit', 'view', 'lap']).filter((p) => !boxes.some((b) => b.part === p))
    if (!foot && !got.stackChips.some((c) => /EXIT/.test(c.chip))) need.push('EXIT chip')
    check(name, `${where}: no HUD boxes cross (${boxes.length} boxes)`, hits.length === 0, hits.join(', '))
    check(name, `${where}: nothing off screen`, off.length === 0, off.join(', '))
    if (!foot) check(name, `${where}: hotbar, bottom row, menu, chat and compass gone`, shown.length === 0, shown.join(', '))
    if (!foot) check(name, `${where}: STEER, THROTTLE, JUMP, LOOK, EXIT, VIEW and the lap timer all shown`, need.length === 0, need.join(', '))
    // The one spacing system, from the plates as drawn: one edge inset on every side, one bottom line.
    const P = got.plates, r1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10)
    const inset = {
      steerL: r1(P.steer?.l), steerB: r1(P.steer && vh - P.steer.b), throttleR: r1(P.throttle && vw - P.throttle.r), throttleB: r1(P.throttle && vh - P.throttle.b),
      lookR: r1(P.look && vw - P.look.r), lookT: r1(P.look?.t), chainL: r1(P.chain?.l), chainT: r1(P.chain?.t), jumpB: r1(P.jump && vh - P.jump.b), viewB: r1(P.view && vh - P.view.b),
      gapLookLever: r1(P.look && P.throttle && P.throttle.t - P.look.b), gapLeverJump: r1(P.throttle && P.jump && P.jump.t - P.throttle.b), gapViewJump: r1(P.view && P.jump && P.jump.l - P.view.r),
      lapCenterOff: r1(P.lap && (P.lap.l + P.lap.r) / 2 - vw / 2), lapT: r1(P.lap?.t), speedCenterOff: r1(where === 'behind' && P.speed ? (P.speed.l + P.speed.r) / 2 - vw / 2 : null),
    }
    if (!foot) {
      const same = (xs) => { const v = xs.filter((x) => x !== null); return v.length < 2 || Math.max(...v) - Math.min(...v) <= 1.5 }
      check(name, `${where}: one side inset (STEER left, THROTTLE right, LOOK right, CHAIN left)`, same([inset.steerL, inset.throttleR, inset.lookR, inset.chainL]), JSON.stringify(inset))
      check(name, `${where}: one top line (LOOK, CHAIN)`, same([inset.lookT, inset.chainT]))
      check(name, `${where}: one bottom line (JUMP, VIEW/GO)`, same([inset.jumpB, inset.viewB]))
      check(name, `${where}: STEER and the lever on one line, a mirrored pair`, same([inset.steerB, inset.throttleB]))
      check(name, `${where}: VIEW/GO a gap from JUMP, the lever a gap over JUMP`, same([inset.gapViewJump, inset.gapLeverJump]))
      if (where === 'behind') {
        // The speed centered on the bottom line (design review, 2027-01-02: no stair step beside VIEW), a clear gap to VIEW.
        const sp = P.speed, vwR = P.view
        check(name, 'behind: the speed centered on the bottom line', !!sp && Math.abs(inset.speedCenterOff) <= 2 && Math.abs((vh - sp.b) - inset.jumpB) <= 2, JSON.stringify({ off: inset.speedCenterOff, bottom: sp && r1(vh - sp.b) }))
        check(name, 'behind: a clear gap from the speed to VIEW/GO', !!sp && !!vwR && (vwR.l - sp.r >= Math.max(4, inset.gapViewJump - 0.5) || sp.l - vwR.r >= Math.max(4, inset.gapViewJump - 0.5)), String(sp && vwR && r1(vwR.l - sp.r)))
      }
      // An upright phone: the compact timer on the top line, touching neither the chips nor LOOK.
      if (vw < 600 && vh > vw && P.lap) {
        const L = P.lap, band = got.chipRects.filter((c) => c.t < L.b && c.b > L.t)
        const room = Math.min(...band.map((c) => L.l >= c.r ? L.l - c.r : c.l >= L.r ? c.l - L.r : -1), P.look ? P.look.l - L.r : Infinity)
        const pinned = Math.abs(L.t - inset.chainT) <= 1 && room > 0
        if (!pinned) console.log(`[${name}]   ${where}: on the top line between the chips and LOOK: ${got.topLine.join(', ') || 'nothing'}`)
        check(name, `${where}: the timer on the top line, clear of the chips and LOOK`, pinned, JSON.stringify({ top: r1(L.t), h: r1(L.b - L.t), w: r1(L.r - L.l), room: r1(room), left: r1(band.length ? L.l - Math.max(...band.filter((c) => c.r <= L.l).map((c) => c.r)) : null), right: r1(P.look && P.look.l - L.r) }))
      }
      for (const t of got.taps) check(name, `${where}: ${t.chip} a finger's 44 to tap (drawn ${t.h}, tap area ${t.tap})`, t.ok)
    }
    // The stack across: its rows as drawn, and each chip clear of the middle of the screen.
    const rows = [...new Set(got.stackChips.map((c) => c.y))].sort((a, b) => a - b).map((y) => got.stackChips.filter((c) => c.y === y).sort((a, b) => a.x - b.x).map((c) => c.chip).join(' | '))
    console.log(`[${name}]   ${where}: top-left rows: ${rows.map((r, i) => `${i + 1}) ${r}`).join('  ')}`)
    const middle = got.stackChips.filter((c) => c.r > vw / 2 + 0.5).map((c) => c.chip)
    check(name, `${where}: the top-left chips clear of the middle of the screen`, middle.length === 0, middle.join(', '))
    if (middle.length) need.push(...middle.map((c) => `${c} past the middle`))
    table.push({ size: name, view: where, boxes: boxes.length, crossings: hits, markerPassing: passing, offScreen: off, stillShown: foot ? [] : shown, missing: need, rows, inset })
    writeFileSync(`${OUT}/boxes-${where}-${name}.json`, JSON.stringify(got, null, 1))
  }

  await view(false)
  // Measured, then pictured: the picture shows what was measured last.
  await overlapCheck('seat')
  await shot('seat')
  await view(true)
  await overlapCheck('behind')
  await shot('behind')
  await view(false)
  // On foot: out by the EXIT chip, the stack and the HUD as a walker has them; then in again.
  {
    const ex = page.locator('.vehicle-exit').first()
    if (touch) await ex.tap(); else await ex.click()
    const out = await until((s) => s.seated === null, 5000)
    await page.waitForTimeout(1500)
    check(name, 'out by the EXIT chip, on foot', out.seated === null, JSON.stringify(out))
    await overlapCheck('foot', true)
    await shot('foot')
    await pressHornet()
    const back = await until((s) => s.seated === 'hornet', 6000)
    check(name, 'in again for what follows', back.seated === 'hornet', JSON.stringify(back))
    await page.waitForTimeout(1500)
  }

  if (EXIT_AT.includes(name)) {
    const hotbarShown = () => page.evaluate(() => { const e = document.querySelector('.terrain-hotbar'); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0 })
    const compassShown = () => page.evaluate(() => { const e = document.querySelector('.compassdock .compass-3d'); return !!e && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0 })
    check(name, 'riding: the hotbar is gone', !(await hotbarShown()))
    const ex = page.locator('.vehicle-exit').first()
    if (touch) await ex.tap(); else await ex.click()
    const out = await until((s) => s.seated === null, 5000)
    await page.waitForTimeout(1200)
    check(name, 'EXIT pressed: out of the Hornet', out.seated === null, JSON.stringify(out))
    check(name, 'out: the hotbar and the compass are back', (await hotbarShown()) && (await compassShown()))
    await shot('after-exit')
    await pressHornet()
    const back = await until((s) => s.seated === 'hornet', 6000)
    check(name, 'its slot pressed: in again', back.seated === 'hornet', JSON.stringify(back))
    if (!touch) {
      await page.waitForTimeout(800)
      await page.keyboard.press(`Digit${slot + 1}`)
      const k1 = await until((s) => s.seated === null, 5000)
      check(name, `the hotbar hidden, its number key (${slot + 1}) still gets you out`, k1.seated === null, JSON.stringify(k1))
      await page.waitForTimeout(800)
      await page.keyboard.press(`Digit${slot + 1}`)
      const k2 = await until((s) => s.seated === 'hornet', 6000)
      check(name, `and in again (${slot + 1})`, k2.seated === 'hornet', JSON.stringify(k2))
    }
    await page.waitForTimeout(1500)
  }

  if (SUN_AT.includes(name)) {
    // Where the track stands between the eye and the black sun, from the seat: each piece tried, the rider stopped on it,
    // the sun's bearing from the camera cast against the scene.
    await view(false)
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop())
    const THREE = await page.evaluate(async () => !!(await import('/node_modules/.vite/deps/three.js').catch(() => null)))
    const spots = []
    if (THREE) {
      const n = await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.course.placed.length)
      // Round the whole course in big steps first (every 7th piece, then the ones between), within SUN_S seconds.
      const order = []
      for (let k = 0; k < 7; k++) for (let i = k; i < n; i += 7) order.push(i)
      const until = Date.now() + SUN_S * 1000
      let tried = 0, why = {}
      for (const i of order) {
        if (spots.length >= 3 || Date.now() > until) break
        await page.evaluate(async (i) => {
          const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
          const c = tr.track.course, r = tr.track.rider
          f.placeRider(c, r, i, c.placed[i].L * 0.5); r.v = 0
        }, i)
        await frames(12)
        tried++
        const at = await page.evaluate(async () => {
          const T = await import('/node_modules/.vite/deps/three.js')
          const sc = window.__scene, cam = window.__camera
          let ring = null
          sc.traverse((o) => { if (!ring && o.isMesh && o.geometry?.type === 'RingGeometry' && o.material?.transparent && Math.abs(o.material.opacity - 0.9) < 1e-3) ring = o })
          if (!ring) return { no: 'no sun ring' }
          const p = new T.Vector3().setFromMatrixPosition(ring.matrixWorld)
          const dir = p.clone().sub(cam.position).normalize()
          const fwd = new T.Vector3(); cam.getWorldDirection(fwd)
          if (dir.dot(fwd) <= 0) return { no: 'behind the eye' }
          // Projected through the view's turn and lens alone: the sun stands past the far plane, drawn at its bearing.
          const ndc = cam.position.clone().add(dir.clone().multiplyScalar(10)).project(cam)
          if (!(Math.abs(ndc.x) < 0.7 && Math.abs(ndc.y) < 0.75)) return { no: 'off the picture' }
          // Past the bike itself (the nearest few cells), the first thing of the world on the way to the sun.
          const ray = new T.Raycaster(cam.position.clone(), dir, 3, 3000)
          const hit = ray.intersectObjects(sc.children, true).find((h) => h.object.visible && h.object.renderOrder < 1e7 && h.object !== ring)
          return { x: Math.round(ndc.x * 100) / 100, y: Math.round(ndc.y * 100) / 100, d: hit ? Math.round(hit.distance * 10) / 10 : null, what: hit ? (hit.object.name || hit.object.type) : null }
        })
        if (at.no) { why[at.no] = (why[at.no] ?? 0) + 1; continue }
        // A spot with something between the eye and the sun first; else one with the sun in the picture, to look at.
        if (at.d !== null || spots.length === 0) spots.push({ piece: i, ...at })
        if (at.d !== null) break
      }
      console.log(`[${name}]   the sun looked for at ${tried} pieces; passed over: ${JSON.stringify(why)}`)
    }
    const found = spots.find((s) => s.d !== null) ?? spots[0] ?? null
    console.log(`[${name}]   black sun spot: ${JSON.stringify(found)}`)
    check(name, 'found a spot where the track stands between the seat and the black sun', !!found && found.d !== null, found ? '' : '(none with the sun in the picture)')
    if (found) {
      await page.evaluate(async (i) => {
        const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
        const c = tr.track.course, r = tr.track.rider
        f.placeRider(c, r, i, c.placed[i].L * 0.5); r.v = 0
      }, found.piece)
      await frames(30)
      await shot('sun-after')
      // The old order, for the same frame: the clear and the parts back in the solid list (as before look/seatDepth.ts).
      const undone = await page.evaluate(() => {
        let n = 0
        window.__scene.traverse((o) => {
          if (!o.isMesh || o.renderOrder < 1e7 - 1 || o.renderOrder >= 1e7 + 10000 || !o.material || Array.isArray(o.material)) return
          if (o.material.transparent) { o.material.transparent = false; o.material.needsUpdate = true; n++ }
        })
        return n
      })
      await frames(30)
      await shot('sun-before')
      console.log(`[${name}]   before: ${undone} seat materials put back in the solid list`)
      await view(true)
      await frames(30)
      await shot('sun-behind')
    }
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/overlap-table.json`, JSON.stringify(table, null, 1))
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
