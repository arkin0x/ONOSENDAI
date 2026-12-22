/**
 * view-behind-shots.mjs: VIEW behind you and its free face (store/followView.ts; owner, 2026-12-21), on a phone held
 * upright with a finger (390 by 844) and a desktop with a mouse (1440 by 900):
 *   1-go            GO, first person
 *   2-behind        VIEW pressed: behind you, the walk's controls up, the button VIEW
 *   3-turned        turned behind you (the stick pushed sideways with a finger; the LOOK's own turn with a mouse)
 *   4-brush         a short brush on the scene: still behind you
 *   5-free          a clear drag: free, NUDGE and SCAN up, the button RECALL
 *   6-recalled      RECALL pressed: behind you again
 *   7-hill          with a slope at your back
 *   8-tunnel        in a tunnel one block wide, looking along it
 *   9-tunnel-wall   the same, looking at its wall, a block at your back
 *   10-thin-wall    a wall one block thick at your back, open ground behind it
 *   11-link         a place opened from behind you: free, RECALL up
 *   12-go-again     VIEW pressed behind you: GO. Every frame of the way back: F, G, E, Q and a tap do nothing till it is home
 *   13-jump-look    a drag in the middle of a jump: still behind you, the camera turned about you
 *   14-landed       landed: free
 *   15-look-round   a drag on a ride: the same, held for its picture
 *   16-ride-over    the finger lifted on the ride, and the ride over: behind you still, your controls up
 * It prints what the stores say at each step, and that neither the chain nor the cursor moved by any of it.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load, and nothing is signed: the blocks of 7 to 10 are drawn into this page's own field only.
 *
 * Usage: start the dev server, then node scripts/view-behind-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/view-behind-shots'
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
  await page.goto(URL)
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

  const say = () => page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const f = await import('/src/store/followView.ts')
    const r = window.__camera
    const shown = (q) => { const e = document.querySelector(q); if (!e) return false; const s = getComputedStyle(e), b = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && b.width > 0 }
    const box = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
    const button = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = button?.getBoundingClientRect()
    return {
      behind: f.following(), outside: f.useFollowView.getState().outside, free: cs.viewing(), walking: cs.walking, button: button?.textContent?.replace(/[VX]$/, '') ?? null,
      buttonBox: b ? [b.x, b.y, b.width, b.height].map(Math.round) : null, hotbar: box('.terrain-hotbar'),
      nudge: shown('.nudgebtn'), scan: shown('.scanvisor'), jump: shown('.walkside .touchpad__key--jump'), tools: shown('.terrain-act--place'), cross: shown('.terrain-crosshair'),
      at: `${cs.cursor.x},${cs.cursor.y},${cs.cursor.z}`, events: cs.events.length, near: r ? Math.round(r.near * 100) / 100 : null,
      cam: r ? [r.position.x, r.position.y, r.position.z].map((v) => Math.round(v * 100) / 100) : null,
    }
  })
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${step}-${name}.png`, timeout: 90000 }).catch(async (e) => { bad++; console.log(`[${name}] ${step}: no picture (${String(e).split('\n')[0]}); frames in 5 s: ${await page.evaluate(() => new Promise((r) => { let n = 0; const go = () => { n++; requestAnimationFrame(go) }; requestAnimationFrame(go); setTimeout(() => r(n), 5000) }))}`) }); const s = await say(); console.log(`[${name}] ${step} ${JSON.stringify(s)}`); return s }
  const cdp = opts.hasTouch ? await ctx.newCDPSession(page) : null
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id = 1]) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) })
  const drag = async (x, y, dx, dy, steps = 8, lift = true) => {
    if (cdp) {
      await touch('touchStart', [[x, y]])
      for (let i = 1; i <= steps; i++) { await touch('touchMove', [[x + (dx * i) / steps, y + (dy * i) / steps]]); await page.waitForTimeout(40) }
      if (lift) await touch('touchEnd', [])
    } else {
      await page.mouse.move(x, y); await page.mouse.down()
      for (let i = 1; i <= steps; i++) { await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps); await page.waitForTimeout(40) }
      if (lift) await page.mouse.up()
    }
  }
  const lift = async () => { if (cdp) await touch('touchEnd', []); else await page.mouse.up() }
  const mode = async () => {
    const at = await page.evaluate(() => { const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit'); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })
    if (cdp) { await touch('touchStart', [at]); await page.waitForTimeout(60); await touch('touchEnd', []) } else { await page.keyboard.press('KeyV') }
    await page.waitForTimeout(1800)
  }
  const face = (x, y, z) => page.evaluate(async ([x, y, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y, z }), [x, y, z])
  // The mouse free, as Esc leaves it (a click in the scene captures it again).
  const freeTheMouse = async () => { if (!cdp) { await page.evaluate(() => document.exitPointerLock()); await page.waitForTimeout(600) } }
  const cx = opts.viewport.width / 2, cy = opts.viewport.height * 0.33

  await face(0.3, -0.12, 1); await page.waitForTimeout(700)
  const go = await shot('1-go')
  await mode()
  const behind = await shot('2-behind')
  check(name, 'VIEW opens behind you, at the controls', behind.behind && behind.walking && behind.outside && !behind.free)
  check(name, 'the button is VIEW in GO\'s place and size', /VIEW/.test(behind.button) && JSON.stringify(behind.buttonBox) === JSON.stringify(go.buttonBox), JSON.stringify([go.buttonBox, behind.buttonBox]))
  check(name, 'no NUDGE, no SCAN, no tools, no cross', !behind.nudge && !behind.scan && !behind.tools && !behind.cross)
  if (cdp) {
    const box = await page.evaluate(() => { const b = document.querySelector('.walkstick-home').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })
    await touch('touchStart', [box]); await touch('touchMove', [[box[0] + 20, box[1]]]); await touch('touchMove', [[box[0] + 44, box[1]]])
    await page.waitForTimeout(700); await touch('touchEnd', [])
  } else await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).walkLookBy(300, 0))
  await page.waitForTimeout(900)
  const turned = await shot('3-turned')
  check(name, 'turning stays behind you, and moves nobody', turned.behind && turned.at === behind.at && turned.events === behind.events)
  await drag(cx, cy, opts.hasTouch ? 24 : 12, 0, 4); await page.waitForTimeout(500)
  check(name, 'a brush does not let go of you', (await shot('4-brush')).behind)
  await freeTheMouse()
  await drag(cx, cy, 130, 40); await page.waitForTimeout(1200)
  const free = await shot('5-free')
  check(name, 'a clear drag lets go of you', !free.behind && free.free && !free.walking && free.nudge && free.scan && !free.jump)
  check(name, 'the button is RECALL in the same place and size', /RECALL/.test(free.button) && JSON.stringify(free.buttonBox) === JSON.stringify(go.buttonBox), JSON.stringify(free.buttonBox))
  check(name, 'the hotbar did not move', JSON.stringify(free.hotbar) === JSON.stringify(go.hotbar), JSON.stringify([go.hotbar, free.hotbar]))
  await mode()
  const back = await shot('6-recalled')
  check(name, 'RECALL is behind you again, nobody moved, nothing signed', back.behind && back.at === go.at && back.events === go.events)
  // RECALL, and VIEW again before it is home: into your eye from where the camera was then, only ever nearer.
  await freeTheMouse()
  await drag(cx, cy, 130, 40); await page.waitForTimeout(600); await drag(cx, cy, 120, 0); await page.waitForTimeout(600)
  const quick = await page.evaluate(async () => {
    const [f, v, p] = await Promise.all(['/src/store/followView.ts', '/src/store/viewToggle.ts', '/src/store/padMode.ts'].map((m) => import(/* @vite-ignore */ m)))
    const frame = () => new Promise((r) => requestAnimationFrame(r)), at = () => { const c = window.__camera.position; return [c.x, c.y, c.z] }
    const free = !f.following()
    p.recall(); await frame(); await frame()
    const behind = f.following(), start = at()
    v.pressView()
    const way = [start]
    for (let n = 0; n < 200 && (n < 3 || f.useFollowView.getState().away); n++) { await frame(); way.push(at()) }
    await frame()
    const eye = at(), far = way.map((c) => Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]))
    return { free, behind, frames: way.length, start: far[0], back: Math.max(0, ...far.slice(1).map((d, i) => d - far[i])), inGo: !f.following() && !f.toolsRest() }
  })
  check(name, 'RECALL then VIEW at once: straight into your eye, never back out', quick.free && quick.behind && quick.start > 0.5 && quick.back < 0.05 && quick.inGo, JSON.stringify(quick))
  await mode()
  if (!cdp) {
    // Captured, as a mouse in the hand says it (a headless one's moves carry none): moved, it turns you; dragged with a button held, it lets go.
    const mouse = (type, buttons, movementX) => page.evaluate(([type, buttons, movementX]) => {
      const c = document.querySelector('canvas[data-scene]')
      if (!document.pointerLockElement) Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => c })
      c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, movementX, clientX: 700, clientY: 300 }))
    }, [type, buttons, movementX])
    await page.mouse.move(700, 300)
    const before = await say()
    for (let i = 0; i < 12; i++) { await mouse('pointermove', 0, 20); await page.waitForTimeout(30) }
    // A slow machine may take a while over its next frame.
    let moved = await say()
    for (let i = 0; i < 20 && JSON.stringify(moved.cam) === JSON.stringify(before.cam); i++) { await page.waitForTimeout(400); moved = await say() }
    await page.waitForTimeout(700)
    check(name, 'the captured mouse turns you, and never lets go by itself', (await say()).behind && JSON.stringify(moved.cam) !== JSON.stringify(before.cam), JSON.stringify([before.cam, moved.cam]))
    // DRAGS=20 repeats it, saying what the browser's own mouse did meanwhile.
    const drags = Number(process.env.DRAGS ?? 1)
    let freed = 0
    for (let n = 0; n < drags; n++) {
      if (!(await say()).behind) { await mode() }
      const start = await say()
      await page.evaluate(() => {
        window.__seen = []
        const see = (e) => { if (e.type === 'pointerlockchange' || e.isTrusted) window.__seen.push(`${e.type}:${e.buttons ?? '-'}:${e.movementX ?? '-'}:${document.pointerLockElement?.tagName ?? 'free'}`) }
        window.__see = see
        for (const t of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerlockchange']) document.addEventListener(t, see, true)
      })
      // The button really held: the browser's own moves in between say so too, as they do in a hand.
      await page.mouse.down()
      for (let i = 0; i < 6; i++) { await mouse('pointermove', 1, 8); await page.waitForTimeout(30) }
      const atEnd = await say()
      await page.mouse.up()
      await page.evaluate(() => { delete document.pointerLockElement })
      await page.waitForTimeout(1200)
      const free = (await say()).free
      if (free) freed++
      const seen = await page.evaluate(() => { for (const t of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerlockchange']) document.removeEventListener(t, window.__see, true); return window.__seen })
      if (drags > 1 || !free) console.log(`[${name}] drag ${n}: behind ${start.behind}, free before the lift ${atEnd.free}, after ${free}, the browser's own: ${seen.join(' ') || 'nothing'}`)
    }
    check(name, 'dragged with a button held, it does', freed === drags, `${freed} of ${drags}`)
    if ((await say()).free) await mode()
  }

  // This page's own field, never saved or sent: solid ground round you, carved.
  const carve = (what) => page.evaluate(async (what) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession, h = t.offsetOf(s, t.headNow())
    const STONE = 1
    // Every chunk round you held, open: the scene needs ground on all sides, whichever part of its own chunk you spawned in.
    for (const slot of s.world.slots) if (!slot.blocks && Math.max(...slot.off.map((o, i) => Math.abs(o - Math.floor(h[i] / 32)))) <= 1) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
    const inside = { tunnel: (x, y, z) => x === 0 && y >= 0 && y <= 1, thin: (x, y, z) => !(y < 0) && z !== -1, hill: (x, y, z) => y >= Math.max(0, -z - 1) }[what]
    let n = 0
    for (let x = -9; x <= 9; x++) for (let y = -4; y <= 9; y++) for (let z = -9; z <= 9; z++) { if (s.world.setCs(h[0] + x, h[1] + y, h[2] + z, inside(x, y, z) ? 0 : STONE)) n++ }
    s.version++
    return n
  }, what)
  for (const [step, what, dir] of [['7-hill', 'hill', [0, -0.05, 1]], ['8-tunnel', 'tunnel', [0, -0.05, 1]], ['9-tunnel-wall', 'tunnel', [1, -0.05, 0]], ['10-thin-wall', 'thin', [0, -0.05, 1]]]) {
    const n = await carve(what)
    await face(...dir); await page.waitForTimeout(3500)
    const s = await shot(step)
    check(name, `${step}: still third person, outside you`, s.behind && s.outside, `cells ${n} near ${s.near}`)
  }
  await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); (await import('/src/store/viewToggle.ts')).openViewAt({ ...cs.position, x: cs.position.x + 40n }, cs.plane, 'A PLACE') })
  await page.waitForTimeout(1500)
  const link = await shot('11-link')
  check(name, 'a place opens free, there, with RECALL', link.free && !link.behind && /RECALL/.test(link.button))
  await mode(); check(name, 'RECALL from it is behind you', (await say()).behind)
  await page.waitForTimeout(800)
  const way = await page.evaluate(async () => {
    const [f, v, t, sm, su] = await Promise.all(['/src/store/followView.ts', '/src/store/viewToggle.ts', '/src/terrain/terrainInput.ts', '/src/terrain/smashHold.ts', '/src/terrain/surveyHold.ts'].map((p) => import(/* @vite-ignore */ p)))
    const cam = (await import('/src/scene/followCam.ts')).followCam
    const canvas = document.querySelector('canvas[data-scene]')
    // Made-up pointers cannot be captured or let go of: the browser throws at whoever asks.
    Element.prototype.setPointerCapture = () => {}; Element.prototype.releasePointerCapture = () => {}
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true }))
    const tap = () => { for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 77, isPrimary: true, button: 0, clientX: 150, clientY: 300 })) }
    const acts = () => {
      const did = []
      for (const [what, on, off] of [['F', () => key('keydown', 'KeyF'), () => key('keyup', 'KeyF')], ['G', () => key('keydown', 'KeyG'), () => key('keyup', 'KeyG')], ['E', () => key('keydown', 'KeyE'), () => key('keyup', 'KeyE')], ['Q', () => key('keydown', 'KeyQ'), () => key('keyup', 'KeyQ')], ['tap', tap, () => {}]]) {
        t.terrainInput.action = null
        on()
        if (t.terrainInput.action || sm.useSmashHold.getState().since !== null || su.useSurveyHold.getState().since !== null) did.push(what)
        off(); t.terrainInput.action = null
      }
      return did
    }
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const out = { started: f.following(), frames: 0, off: 0, wrong: [], home: null }
    v.pressView()
    for (let n = 0; n < 400; n++) {
      const away = window.__camera.position.distanceTo(cam.applied ? cam.eye : window.__camera.position)
      const rests = f.toolsRest()
      if (cam.applied && !rests) out.wrong.push(`the tools are back ${away.toFixed(2)} cells from the eye`)
      if (!rests) { await frame(); out.home = [cam.applied, ...acts()]; break }
      if (away > 0.01) out.off++
      out.frames++
      const did = acts(); if (did.length) out.wrong.push(did.join())
      await frame()
    }
    // G, home again, opened this chunk's card.
    await frame(); (await import('/src/terrain/surveyCard.ts')).closeSurveyCard()
    return out
  })
  check(name, 'on the way back every tool rests until the camera is home, then Q and a tap mine', way.started && way.off > 0 && way.wrong.length === 0 && way.home?.[0] === false && way.home.includes('Q') && way.home.includes('tap'), JSON.stringify(way))
  await page.waitForTimeout(1200)
  const end = await shot('12-go-again')
  check(name, 'VIEW again is GO', !end.behind && end.walking && end.at === go.at && end.events === go.events && end.near === 0.05)
  // A real jump on this page's own ground, and a drag in the middle of it.
  await carve('hill')
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
  await page.waitForTimeout(2500)
  await mode()
  const jump = await page.evaluate(async () => {
    const [f, look, w] = await Promise.all(['/src/store/followView.ts', '/src/lib/followLook.ts', '/src/store/useWalk.ts'].map((p) => import(/* @vite-ignore */ p)))
    const canvas = document.querySelector('canvas[data-scene]')
    // Made-up pointers cannot be captured or let go of: the browser throws at whoever asks.
    Element.prototype.setPointerCapture = () => {}; Element.prototype.releasePointerCapture = () => {}
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true, cancelable: true }))
    const ptr = (type, x) => (type === 'pointermove' ? document : canvas).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 78, isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: 280 }))
    const out = { behind: f.following(), grounded: !f.aloft(), up: false, during: null, landed: null }
    key('keydown')
    for (let n = 0; n < 40 && !f.aloft(); n++) await frame()
    key('keyup')
    out.up = f.aloft()
    ptr('pointerdown', 120)
    for (let i = 1; i <= 3; i++) ptr('pointermove', 120 + i * 40)
    await frame()
    ptr('pointermove', 330)
    await frame(); await frame()
    out.during = { behind: f.following(), aloft: f.aloft(), asked: look.followLook.asked, yaw: Math.round(look.followLook.yaw * 100) / 100 }
    return out
  })
  await shot('13-jump-look')
  await page.waitForTimeout(4000)
  const landed = await shot('14-landed')
  check(name, 'a drag in a jump looks round you, drops nothing, and lets go once landed, still held', jump.behind && jump.grounded && jump.up && jump.during.behind && jump.during.aloft && jump.during.asked && jump.during.yaw > 0.3 && landed.free && landed.at === go.at, JSON.stringify([jump, landed.free, landed.at === go.at]))
  // The same, kept in the air for its picture: this page only says it rides.
  await mode()
  await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.setState({ riding: true }); window.__ride = setInterval(() => w.setState({ riding: true }), 5) })
  await freeTheMouse()
  const waits = () => page.evaluate(async () => { const l = (await import('/src/lib/followLook.ts')).followLook; return { asked: l.asked, yaw: Math.round(l.yaw * 100) / 100 } })
  await drag(cx, cy, 90, 60, 8, false); await page.waitForTimeout(1500)
  const round = await shot('15-look-round'), held = await waits()
  check(name, 'on a ride a drag looks round you, and the ride goes on', round.behind && round.walking && round.outside && /VIEW/.test(round.button) && held.asked && held.yaw !== 0, JSON.stringify(held))
  await lift(); await page.waitForTimeout(1500)
  const lifted = await waits()
  await page.evaluate(async () => { clearInterval(window.__ride); (await import('/src/store/useWalk.ts')).useWalk.setState({ riding: false }) })
  await page.waitForTimeout(1500)
  const over = await shot('16-ride-over')
  check(name, 'the finger lifted on the ride: forgotten, and once it is over you are still behind you with your controls', !lifted.asked && lifted.yaw === 0 && over.behind && !over.free && over.walking && /VIEW/.test(over.button), JSON.stringify([lifted, over.behind, over.free]))
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all ok')
process.exit(bad ? 1 : 0)
