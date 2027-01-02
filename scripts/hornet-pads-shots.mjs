/**
 * hornet-pads-shots.mjs: the Cyber Hornet's racer pads on the test course (?ship=1&track=1) through the real input path:
 * the boilerplate of scripts/hornet-morning-shots.mjs (fresh load, GO, GRAVITY, the Hornet's slot), then:
 *   pads       the racer cluster from behind and the seat (STEER, the lever, LOOK, JUMP over LOOK; no ACCEL, no key strip);
 *              a phone's thumbs on STEER and the lever (smooth under the first stage, then a detent a stage, both thumbs at
 *              once); a desk's keys moving them, their caps printed; a touch laptop's touch then mouse; LOOK in the seat
 *              turning the head only (the bike's cockpit against the camera)
 *   jump       JUMP after a long ride: the lever at about the second stage round the course a minute (RIDE_MS), then eight
 *              times set down on a long straight and JUMP pressed once, the ride traced frame by frame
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
  // A touch screen laptop: a fine main pointer (a trackpad) and a touch screen as well (owner, 2027-01-01).
  { name: '1280x800-hybrid', viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 },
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
  // A touch laptop is set up with its keyboard (its slots and GRAVITY are a mouse's); a phone with taps.
  const tapSetup = touch && !name.endsWith('hybrid')
  const pressHornet = async () => {
    if (tapSetup) await page.locator('.terrain-slot').nth(slotKey).tap()
    else await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { if (tapSetup) { const b = page.locator('button').filter({ hasText: /GRAVITY/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyZ') }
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

  const isPhone = name.startsWith('390')
  // Frames drawn, not time: a runner's page draws nothing for a while after a picture, so a wait in ms may pass with no
  // frame at all (round 3's lesson).
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)
  const hybrid = name.endsWith('hybrid')
  const padBox = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }
  const visible = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'), sel)
  const overlap = (a, b) => !!a && !!b && a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5
  const ship = () => page.evaluate(async () => {
    const s = (await import('/src/store/useShip.ts')).useShip.getState(); const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const side = (await import('/src/lib/ships/drive.ts')).shipDrive.side, held = (await import('/src/store/walkHold.ts')).heldLevel(() => 0)
    const open = (await import('/src/store/walkInput.ts')).walkInputOpen(), focus = document.activeElement?.className?.toString?.().slice(0, 40) ?? null
    return { step: s.step, ease: Math.round(s.ease * 100) / 100, burn: s.burn, strafe: Math.round(f.strafe * 100) / 100, speed: Math.round(f.speed), side: Math.round(side * 100) / 100, held: held.strafe, open, focus }
  })
  /** The racer cluster: STEER left; the lever on the right, LOOK inboard of it, their feet on one line; JUMP over LOOK; no ACCEL, no old ball. */
  const cluster = async (where) => {
    const steer = await padBox('.racerpad.racersteer'), lever = await padBox('.racer-speed .ship-throttle'), look = await padBox('.racerpad.racerlook'), jump = await padBox('.walkside--racer .touchpad__key--jump')
    const speed = await padBox('.ship-speed'), accelKey = await visible('.walkside .touchpad__key--down'), ball = await visible('.orbsquare.walklook'), strip = await visible('.terrain-shipkeys'), desk = await visible('.ship-throttle-desk')
    const all = [steer, lever, look, jump]
    const inside = all.every((b) => b && b.x >= 0 && b.x + b.width <= opts.viewport.width + 0.5 && b.y >= 0 && b.y + b.height <= opts.viewport.height + 0.5)
    const ok = all.every(Boolean) && inside && look.x + look.width <= lever.x + 0.5 && Math.abs(look.y + look.height - (lever.y + lever.height)) < 1.5 && jump.y + jump.height <= look.y + 0.5
      && !overlap(look, lever) && !overlap(look, steer) && !overlap(jump, lever) && !overlap(jump, steer) && !overlap(look, speed) && !overlap(lever, speed) && !overlap(jump, speed) && !accelKey && !ball && !strip && !desk
    check(name, `${where}: STEER, then LOOK and the lever as one cluster, JUMP over LOOK (feet aligned, no overlaps, no ACCEL, no old ball, no key strip)`, ok, JSON.stringify({ steer, lever, look, jump, speed, accelKey, ball, strip, desk }))
  }

  if (PART === '' || PART === 'pads') {
    await view(true)
    await page.waitForTimeout(1500)
    await shot('pads-behind')
    await cluster('behind')
    // LOOK and the lever take the seat's color from their slots (a painted Hornet's own), never the pads' default yellow.
    const tone = await page.evaluate(() => {
      const slot = document.querySelector('.racerlook-slot'), look = document.querySelector('.racerpad.racerlook'), lever = document.querySelector('.racer-speed .ship-throttle'), speed = document.querySelector('.racer-speed')
      if (!slot || !look || !lever || !speed) return null
      const was = [slot.getAttribute('style'), speed.getAttribute('style')]
      slot.setAttribute('style', '--racer-rgb: 1, 2, 3'); speed.setAttribute('style', '--racer-rgb: 1, 2, 3')
      const got = { look: getComputedStyle(look).getPropertyValue('--racer-rgb').trim(), lever: getComputedStyle(lever).getPropertyValue('--stick-rgb').trim() }
      was[0] === null ? slot.removeAttribute('style') : slot.setAttribute('style', was[0]); was[1] === null ? speed.removeAttribute('style') : speed.setAttribute('style', was[1])
      return got
    })
    check(name, "LOOK and the lever take the seat's color (a painted Hornet's), not the pads' default", tone?.look === '1, 2, 3' && tone?.lever === '1, 2, 3', JSON.stringify(tone))
    const caps = await visible('.racerpad__caps')
    if (!touch) check(name, 'the lever prints W, SHIFT (ACCEL) and S', await page.evaluate(() => /W.*SHIFT.*S/.test(document.querySelector('.racerpad__caps--speed')?.textContent ?? '')))
    check(name, touch && !hybrid ? 'a phone prints no keys on the pads' : hybrid ? 'a touch laptop before any press: the pads up' : 'a mouse and keys: the keys printed on the pads', touch && !hybrid ? !caps : hybrid ? true : caps, JSON.stringify({ caps }))
    const steer = await padBox('.racerpad.racersteer'), lever = await padBox('.racer-speed .ship-throttle')
    if (touch) {
      const cdp = await ctx.newCDPSession(page)
      const thumbs = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (type === 'touchEnd' ? [] : pts).map(([x, y, id]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) })
      // STEER: a slide right steers right.
      const sx = steer.x + steer.width / 2, sy = steer.y + steer.height / 2
      await thumbs('touchStart', [[sx, sy, 1]])
      for (let k = 1; k <= 6; k++) { await thumbs('touchMove', [[sx + 6 * k, sy, 1]]); await page.waitForTimeout(40) }
      await frames(30)
      const st = await ship()
      check(name, 'STEER slid right steers right (on the Hornet\'s own thumb curve)', st.strafe > 0.3, JSON.stringify(st))
      await shot('steer-thumb')
      await thumbs('touchEnd', [])
      await frames(25)
      if (hybrid) {
        check(name, 'a touch laptop: a touch on STEER takes the finger\'s pads (no key caps)', !(await visible('.racerpad__caps')))
        await page.mouse.click(640, 250)
        await page.waitForTimeout(600)
        check(name, 'a touch laptop: a mouse press brings the key caps back', await visible('.racerpad__caps'))
        await shot('hybrid-mouse')
        // The lever with the mouse: a drag up from its foot climbs the band, then the stages.
        const lx = lever.x + lever.width / 2, ly = lever.y + lever.height - 50
        await page.mouse.move(lx, ly); await page.mouse.down()
        for (let k = 1; k <= 10; k++) { await page.mouse.move(lx, ly - 12 * k); await page.waitForTimeout(40) }
        await frames(25)
        const md = await ship()
        await page.mouse.up()
        check(name, 'a touch laptop: the mouse drags the lever up the stages', md.step >= 2, JSON.stringify(md))
      } else {
        // The lever: a short slide up eases the band under the first stage; farther, a detent a stage.
        const lx = lever.x + lever.width / 2, ly = lever.y + lever.height - 50
        await thumbs('touchStart', [[lx, ly, 2]])
        for (let k = 1; k <= 3; k++) { await thumbs('touchMove', [[lx, ly - 8 * k, 2]]); await page.waitForTimeout(40) }
        await frames(25)
        const band = await ship()
        check(name, 'the lever slid a little: smooth under the first stage (the band eases, no stage yet)', band.step === 0 && band.ease > 0.05, JSON.stringify(band))
        await shot('throttle-band')
        for (let k = 4; k <= 14; k++) { await thumbs('touchMove', [[lx, ly - 8 * k, 2]]); await page.waitForTimeout(40) }
        await frames(25)
        const staged = await ship()
        check(name, 'the lever slid on up: a detent a stage', staged.step >= 2, JSON.stringify(staged))
        // Both thumbs at once: the lever held up, STEER slid left.
        await thumbs('touchMove', [[lx, ly - 112, 2], [sx, sy, 3]])
        for (let k = 1; k <= 5; k++) { await thumbs('touchMove', [[lx, ly - 112, 2], [sx - 7 * k, sy, 3]]); await page.waitForTimeout(40) }
        await frames(25)
        const both = await ship()
        check(name, 'both thumbs at once: the lever up the stages, STEER slid left', both.step >= 2 && both.strafe < -0.3, JSON.stringify(both))
        await shot('throttle-stages')
        await thumbs('touchMove', [[lx, ly - 112, 2]])
        await thumbs('touchEnd', [])
        await frames(30)
        const kept = await ship()
        check(name, 'let go up the stages: the lever stays on its stage (the Hornet\'s own), the steer back to the middle', kept.step >= 2 && Math.abs(kept.strafe) < 0.2, JSON.stringify(kept))
      }
    } else {
      // The keys move the pads: W eases the lever up, A holds STEER's handle left.
      await page.keyboard.down('KeyW')
      await frames(90)
      const w = await ship()
      await page.keyboard.up('KeyW')
      check(name, 'W held: the Hornet\'s own lever moves up (the band, then the stages)', w.step >= 1 || w.ease > 0.3, JSON.stringify(w))
      await shot('desk-throttle')
      await page.keyboard.down('KeyA')
      await frames(45)
      const a = await ship()
      const handle = await page.evaluate(() => Number(document.querySelector('.racerpad.racersteer')?.getAttribute('aria-valuenow') ?? 0))
      check(name, 'A held: STEER\'s handle goes left with the steer', a.strafe < -0.5 && handle < -50, JSON.stringify({ ...a, handle }))
      await shot('desk-steer')
      await page.keyboard.up('KeyA')
      await frames(30)
    }
    // The seat: the same cluster, and LOOK turns only the head (the bike stays pointed down the road).
    await view(false)
    await page.waitForTimeout(1500)
    await shot('pads-seat')
    await cluster('seat')
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop())
    await until((s) => s.v < 1, 15000)
    const aim = () => page.evaluate(() => {
      const sc = window.__scene, cam = window.__camera
      let part = null
      sc?.traverse((o) => { if (!part && o.isMesh && o.renderOrder >= 1e7 && o.renderOrder < 1e7 + 40 && o.visible && o.geometry?.attributes?.position?.count > 30) part = o })
      if (!part || !cam) return null
      const e = part.matrixWorld.elements, c = cam.matrixWorld.elements
      const n = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l] }
      return { part: n(e[8], e[9], e[10]), cam: n(c[8], c[9], c[10]) }
    })
    const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
    await frames(20)
    const a0 = await aim()
    // LOOK dragged to the side and held there: a thumb on a touch screen, the mouse with one.
    const lb = await padBox('.racerpad.racerlook')
    const gx = lb.x + lb.width / 2, gy = lb.y + lb.height / 2
    const lcdp = touch ? await ctx.newCDPSession(page) : null
    const lt = (type, x) => lcdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: gy, id: 5, radiusX: 8, radiusY: 8, force: 1 }] })
    if (touch) await lt('touchStart', gx); else { await page.mouse.move(gx, gy); await page.mouse.down() }
    for (let k = 1; k <= 12; k++) { if (touch) await lt('touchMove', gx - 6 * k); else await page.mouse.move(gx - 6 * k, gy); await page.waitForTimeout(50) }
    await frames(30)
    const a1 = await aim()
    const yaw = await page.evaluate(async () => (await import('/src/lib/ships/rideLook.ts')).rideLook.yaw)
    console.log(`[${name}]   seat LOOK yaw ${yaw}`)
    await shot('seat-look')
    if (touch) await lt('touchEnd', gx); else await page.mouse.up()
    const turned = a0 && a1 ? { camera: Math.round(ang(a0.cam, a1.cam) * 100) / 100, bike: Math.round(ang(a0.part, a1.part) * 100) / 100 } : null
    check(name, 'LOOK held in the seat turns the head only: the camera turns, the bike does not', !!turned && turned.camera > 0.3 && turned.bike < 0.05, JSON.stringify(turned))
    await page.waitForTimeout(1500)
  }

  // JUMP after a long ride (owner, 2027-01-01: "JUMP stops working after a while"): ACCEL held round the course, JUMP
  // pressed every few seconds; each press should take the bike off the deck within half a second.
  if (PART === '' || PART === 'jump') {
    await view(true)
    const cdp = touch ? await ctx.newCDPSession(page) : null
    const tapAt = async (box) => { const x = box.x + box.width / 2, y = box.y + box.height / 2; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 9, radiusX: 8, radiusY: 8, force: 1 }] }); await page.waitForTimeout(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
    if (touch) {
      // The lever up to about the second stage and let go: it stays there (the Hornet's own).
      const lever = await padBox('.racer-speed .ship-throttle')
      const lx = lever.x + lever.width / 2, ly = lever.y + lever.height - 50
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: lx, y: ly, id: 7, radiusX: 8, radiusY: 8, force: 1 }] })
      for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: lx, y: ly - 9 * k, id: 7, radiusX: 8, radiusY: 8, force: 1 }] }); await page.waitForTimeout(40) }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(2))
    let pressed = 0, leapt = 0, firstDead = null
    // A long ride first, round the course at the second stage, no JUMP: the walker left behind as it was when JUMP died.
    const RIDE_MS = Number(process.env.RIDE_MS ?? 60000)
    const t0 = Date.now()
    while (Date.now() - t0 < RIDE_MS) {
      await page.waitForTimeout(5000)
      const st = await state()
      if (!st.riding) { console.log(`[${name}]   the ride ended on its own at ${Math.round((Date.now() - t0) / 1000)} s`); break }
    }
    const w0 = await walker()
    console.log(`[${name}]   after the long ride: ${JSON.stringify({ ...(await state()), anchor: undefined })} walker ${JSON.stringify(w0)}`)
    // Then JUMP, again and again: each time the bike set down on a long straight far along (the walker left farther
    // behind each time), pointed down it, then JUMP pressed once.
    for (let round = 0; round < 8; round++) {
      const p = await page.evaluate(async (round) => {
        const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
        const t = tr.track, c = t.course, r = t.rider
        const all = c.placed.map((q, i) => [q, i]).filter(([q]) => q.def.id === 'ST-512')
        if (!all.length) return { error: 'no ST-512' }
        const [, idx] = all[round % all.length]
        f.placeRider(c, r, idx, 40)
        r.w = 0; r.psi = 0; r.v = 48; r.mode = 'road'
        return { piece: c.placed[r.piece].def.id, v: Math.round(r.v) }
      }, round)
      if (p.error) { console.log(`[${name}]   ${p.error}`); break }
      await frames(10)
      const before = await state()
      if (!before.riding || before.mode !== 'road') { console.log(`[${name}]   not on the road after the set down: ${JSON.stringify(before)}`); break }
      const wb = await walker()
      const leaps0 = await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).rideLeaps.n)
      if (touch) await tapAt(await padBox('.walkside .touchpad__key--jump'))
      else { await page.keyboard.down('Space'); await page.waitForTimeout(120); await page.keyboard.up('Space') }
      // The ride sampled every frame after the press: the bike's mode, the seat, the ride, the asks.
      const trace = await page.evaluate(async () => {
        const { track } = await import('/src/scene/trackRide.ts')
        const { jumpAsk } = await import('/src/lib/ships/ground/jumpAsk.ts')
        const ship = (await import('/src/store/useShip.ts')).useShip
        const out = []
        let last = ''
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => requestAnimationFrame(r))
          const r = track.rider
          const row = `${r.mode}|${track.riding ? 'ride' : 'noride'}|${ship.getState().seated?.id ?? 'out'}|ask${jumpAsk.n}`
          if (row !== last) { out.push(`f${i} ${row} airS${r.airS?.toFixed?.(2)}`); last = row }
          if (out.length >= 3) break
        }
        return out
      })
      pressed++
      // Counted by the ride itself (a slow runner's page may draw the whole leap between two frames).
      const leaps = (await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).rideLeaps.n)) - leaps0
      const ok = leaps >= 1
      if (ok) leapt++
      else if (firstDead === null) firstDead = round + 1
      console.log(`[${name}] jump ${pressed}: ${ok ? 'leapt' : 'DEAD'} on ${before.piece} v ${before.v} gap ${before.placeGap} walker ${JSON.stringify(wb)}; leaps ${leaps}; trace ${trace.join(' ; ')}`)
      if (!ok) await shot(`jump-dead-${pressed}`)
      if (round === 3) await shot('jump-in-air')
      await until((s) => s.mode === 'road' || !s.riding, 6000)
    }
    await shot('jump-long-ride')
    check(name, 'JUMP after a long ride: every press on the deck takes the bike off it, the walker left behind or not', pressed === 8 && leapt === pressed, JSON.stringify({ pressed, leapt, firstDead }))
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
