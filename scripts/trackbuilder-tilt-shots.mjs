/**
 * trackbuilder-tilt-shots.mjs: the track builder's camera turned and tilted round the piece about to be laid
 * (scene/trackBuilderCam.ts, lib/track/builder/orbit.ts; owner, 2027-01-02: "right-click-drag (two-finger drag) and tilt
 * (not just pan) so I can see track pieces I'm about to add at different angles"), through real input: a right-button
 * drag on a desk, two touch points dragged together on a phone (CDP touch events, so the page gets real pointer events).
 *
 *   a-home      a new CYBER HORNET track, STRAIGHT 256 laid, JUMP 10 picked: its ghost on the open end, the default view
 *   b-turned    dragged sideways: the camera turned round the ghost
 *   c-low       dragged up: tilted down to just under the deck's level (never under the ground)
 *   d-top       dragged down: from nearly straight above
 *   e-home      RECENTER (a tap on a phone, C on a desk): back to the default view
 *   f-glass-ghost  WALLS, BARREL: the glass tube's ghost before it is placed (f-glass-ghost-before: its road alone, as drawn until now)
 *   g-glass-ghost-turned  the same ghost turned and tilted by the drag; h-glass-placed once placed
 *   i-glass-thumbs  the WALLS palette: THE BARREL, BARREL BEND and THE BORE's pictures, glass drawn
 * Also checked: the angle stays after the drag ends, a pinch (phone) or the wheel (desk) still zooms, a one-finger or
 * left-button drag still turns and tilts, a right-click over the scene opens no menu and picks nothing.
 * PROBE=1 only logs what each gesture did to the camera (for a build from before this).
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/trackbuilder-tilt-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/trackbuilder-tilt-shots'
const PROBE = !!process.env.PROBE
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (PROBE) return; if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track|undefined|null|TypeError/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // Every context menu the page let open (read after the page's own handlers have had it).
  await page.addInitScript(() => { window.__menus = []; addEventListener('contextmenu', (e) => setTimeout(() => window.__menus.push({ opened: !e.defaultPrevented, on: e.target?.tagName ?? '' }), 0), true) })
  await page.goto(`${URL}?ship=1&trackbuilder=1`)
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
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** The builder and its camera now: read only. */
  const state = () => page.evaluate(async () => {
    const cam = await import('/src/scene/trackBuilderCam.ts')
    const b = (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState()
    const c = b.laid?.course
    const floor = c ? c.placed[c.gate ?? 0].p[1] : null
    const o = cam.builderOrbit
    const plate = document.querySelector('.tb-recenter')
    return {
      open: b.open, kit: b.build?.kit ?? null, steps: b.build?.steps.length ?? 0, item: b.item, cursor: b.cursor, view: b.view,
      thumbs: Object.keys((await import('/src/scene/trackBuilderThumbs.ts')).useBuilderThumbs.getState()).length,
      yaw: +o.yaw.toFixed(3), pitch: +o.pitch.toFixed(3), zoom: +o.zoom.toFixed(3),
      eyeY: cam.builderCamAt.valid ? +cam.builderCamAt.p.y.toFixed(2) : null, floor: floor === null ? null : +floor.toFixed(2),
      recenter: !!plate && getComputedStyle(plate).visibility !== 'hidden' && plate.getBoundingClientRect().width > 0,
      menus: window.__menus,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  /** The camera's own turn in the scene (render space), to see it hold still. */
  const camQ = () => page.evaluate(async () => { const c = window.__camera; return c ? c.quaternion.toArray().map((v) => +v.toFixed(4)) : null })
  const find = (f) => page.evaluate(([cls, text, label]) => {
    for (const e of document.querySelectorAll(cls === 'button' ? 'button' : `.${cls}`)) {
      if (label && e.getAttribute('aria-label') !== label) continue
      if (text && !(e.textContent ?? '').replace(/\s+/g, ' ').includes(text)) continue
      e.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      const r = e.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || e.disabled) continue
      return [r.x + r.width / 2, r.y + r.height / 2]
    }
    return null
  }, f)
  const tap = async (f) => {
    const t0 = Date.now()
    let at = await find(f)
    while (!at && Date.now() - t0 < 20000) { await page.waitForTimeout(150); at = await find(f) }
    if (!at) { await shot('zz-stuck').catch(() => undefined); throw new Error(`no ${JSON.stringify(f)}`) }
    if (touch) await page.touchscreen.tap(at[0], at[1]); else await page.mouse.click(at[0], at[1])
  }
  const says = (cls, text) => [cls, text, null]

  // ---- a new Hornet track, a straight laid, JUMP 10's ghost on the open end
  let hasEntry = false
  for (let i = 0; i < 150 && !hasEntry; i++) { hasEntry = !!(await find(['tb-entry.is-placed', null, null])); if (!hasEntry) await page.waitForTimeout(200) }
  if (!hasEntry) { await shot('00-no-entry'); check(name, 'the TRACK plate is there', false); await ctx.close(); continue }
  for (let i = 0; i < 4 && !(await state()).open; i++) { await page.waitForTimeout(800); await tap(['tb-entry', null, null]); await until((s) => s.open, 3000) }
  await page.waitForTimeout(600)
  await tap(says('tb-kit', 'CYBER HORNET'))
  await until((s) => s.kit === 'hornet' && s.thumbs > 20, 30000)
  await tap(['tb-thumb', null, 'STRAIGHT 256'])
  await page.waitForTimeout(300)
  await tap(['tb-act', null, 'PLACE'])
  await until((s) => s.steps === 1, 3000)
  await tap(says('tb-group', 'HILLS'))
  await tap(['tb-thumb', null, 'JUMP 10'])
  await page.waitForTimeout(2500)
  const s0 = await state()
  check(name, 'JUMP 10 picked, its ghost on the open end after STRAIGHT 256, the default view, no RECENTER', s0.item === 'JUMP-10' && s0.steps === 1 && s0.yaw === 0 && s0.pitch === 0.8 && s0.zoom === 1 && !s0.recenter, JSON.stringify(s0))
  await shot('a-home')

  // Where a drag starts: the scene in the middle, clear of the top plate and the dock.
  const vp = opts.viewport
  const C = [Math.round(vp.width / 2), Math.round(vp.height * (touch ? 0.4 : 0.42))]
  const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return `${e?.tagName}${e?.dataset?.scene ? `[${e.dataset.scene}]` : ''}` }, C)
  check(name, 'the drags start on the scene', under === 'CANVAS[main]', under)
  const cdp = touch ? await ctx.newCDPSession(page) : null
  const touchAt = (pts) => pts.map(([x, y], i) => ({ x, y, id: i + 1, radiusX: 4, radiusY: 4, force: 1 }))
  /** Two fingers down `gap` apart round (x, y), moved together by (dx, dy), spread by `spread`, and lifted. */
  const twoFingers = async (dx, dy, spread = 0, gap = 110) => {
    const [x, y] = C
    const at = (k) => [[x - gap / 2 - (spread * k) / 2 + dx * k, y + dy * k], [x + gap / 2 + (spread * k) / 2 + dx * k, y + dy * k]]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchAt(at(0).slice(0, 1)) })
    await page.waitForTimeout(30)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchAt(at(0)) })
    const steps = 16
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchAt(at(i / steps)) }); await page.waitForTimeout(20) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: touchAt(at(1)).slice(0, 1) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const oneFinger = async (dx, dy) => {
    const [x, y] = C
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchAt([[x, y]]) })
    for (let i = 1; i <= 16; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchAt([[x + (dx * i) / 16, y + (dy * i) / 16]]) }); await page.waitForTimeout(20) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const mouseDrag = async (button, dx, dy) => {
    const [x, y] = C
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x + dx, y + dy, { steps: 16 })
    await page.mouse.up({ button })
  }
  /** The drag the owner asked for: a right-button drag on a desk, two fingers together on a phone. */
  const tiltDrag = (dx, dy) => (touch ? twoFingers(dx, dy) : mouseDrag('right', dx, dy))
  const home = () => page.evaluate(async () => { const o = (await import('/src/scene/trackBuilderCam.ts')).builderOrbit; o.yaw = 0; o.pitch = 0.8; o.zoom = 1 })

  if (PROBE) {
    const log = async (what, f) => { await home(); await page.waitForTimeout(400); await f(); await page.waitForTimeout(600); const s = await state(); console.log(`[${name}] ${what}: yaw ${s.yaw} pitch ${s.pitch} zoom ${s.zoom} cursor ${s.cursor} menus ${JSON.stringify(s.menus)}`) }
    if (touch) {
      await log('one finger right 120', () => oneFinger(120, 0))
      await log('one finger up 200', () => oneFinger(0, -200))
      await log('two fingers right 120', () => twoFingers(120, 0))
      await log('two fingers up 200', () => twoFingers(0, -200))
      await log('pinch out 120', () => twoFingers(0, 0, 120))
    } else {
      await log('left drag right 120', () => mouseDrag('left', 120, 0))
      await log('left drag up 200', () => mouseDrag('left', 0, -200))
      await log('right drag right 120', () => mouseDrag('right', 120, 0))
      await log('right drag up 200', () => mouseDrag('right', 0, -200))
      await log('right click', async () => { await page.mouse.click(C[0], C[1], { button: 'right' }) })
      await log('wheel', async () => { await page.mouse.move(C[0], C[1]); await page.mouse.wheel(0, 300) })
    }
    await ctx.close(); continue
  }

  // ---- b: turned round the ghost by a sideways drag
  await tiltDrag(touch ? 110 : 240, 0)
  await page.waitForTimeout(1500)
  const sb = await state()
  check(name, `${touch ? 'two fingers dragged' : 'right-button drag'} sideways: turned round the ghost, the tilt kept, RECENTER shown`, Math.abs(sb.yaw) > 0.5 && Math.abs(sb.pitch - 0.8) < 0.02 && sb.zoom === 1 && sb.recenter, JSON.stringify(sb))
  await shot('b-turned')
  // ---- c: tilted down to just under the deck's level, never through the ground
  await tiltDrag(0, touch ? -320 : -420)
  await page.waitForTimeout(1500)
  const sc = await state()
  const PITCH = await page.evaluate(async () => { const m = await import('/src/lib/track/builder/orbit.ts'); return { min: m.PITCH_MIN, max: m.PITCH_MAX } })
  check(name, 'dragged up: tilted to its lowest, just under the deck\'s level, the camera over the ground', sc.pitch === +PITCH.min.toFixed(3) && PITCH.min < 0 && sc.eyeY !== null && sc.eyeY > sc.floor, JSON.stringify({ PITCH, sc }))
  await shot('c-low')
  // Released, the angle stays: nothing moves the camera after the drag ends.
  const q1 = await camQ(); await page.waitForTimeout(1500); const q2 = await camQ(); const sc2 = await state()
  check(name, 'let go, the angle stays', sc2.yaw === sc.yaw && sc2.pitch === sc.pitch && JSON.stringify(q1) === JSON.stringify(q2), JSON.stringify({ q1, q2 }))
  // ---- d: from nearly straight above
  await tiltDrag(0, touch ? 420 : 640)
  await page.waitForTimeout(1500)
  const sd = await state()
  check(name, 'dragged down: from nearly straight above, no further (never flipped)', sd.pitch === +PITCH.max.toFixed(3) && PITCH.max < Math.PI / 2, JSON.stringify(sd))
  await shot('d-top')

  // ---- zoom still: a pinch on a phone, the wheel on a desk; turn and tilt kept
  if (touch) await twoFingers(0, 0, 140); else { await page.mouse.move(C[0], C[1]); await page.mouse.wheel(0, -300) }
  await page.waitForTimeout(800)
  const sz = await state()
  check(name, `${touch ? 'a pinch' : 'the wheel'} still zooms, the turn and tilt kept`, sz.zoom < 0.95 && Math.abs(sz.yaw - sd.yaw) < 0.08 && Math.abs(sz.pitch - sd.pitch) < 0.08, JSON.stringify(sz))
  // ---- one finger, or the left button, still turns and tilts
  if (touch) await oneFinger(-80, -120); else await mouseDrag('left', -160, -200)
  await page.waitForTimeout(800)
  const s1 = await state()
  check(name, `${touch ? 'one finger' : 'a left-button drag'} still turns and tilts`, Math.abs(s1.yaw - sz.yaw) > 0.3 && s1.pitch < sz.pitch - 0.3, JSON.stringify(s1))
  // ---- a right-click over the scene: no menu, nothing picked
  if (!touch) {
    await page.mouse.click(C[0], C[1], { button: 'right' })
    await page.waitForTimeout(500)
    const sr = await state()
    check(name, 'a right-click over the scene: no menu, nothing picked, the view kept', sr.menus.length > 0 && sr.menus.every((m) => !m.opened) && sr.cursor === null && sr.yaw === s1.yaw, JSON.stringify(sr))
  }

  // ---- e: RECENTER, back to the default view (eased there)
  if (touch) await tap(['tb-recenter', null, null]); else await page.keyboard.press('KeyC')
  const se = await until((s) => s.yaw === 0 && s.pitch === 0.8 && s.zoom === 1, 4000)
  await page.waitForTimeout(1200)
  const se2 = await state()
  check(name, `RECENTER (${touch ? 'a tap' : 'C'}): back to the default view, the plate gone`, se.yaw === 0 && se.pitch === 0.8 && se.zoom === 1 && !se2.recenter, JSON.stringify(se2))
  await shot('e-home')

  // ---- the glass tube's ghost (owner, 2027-01-02: "glass track tube pieces are invisible until placed")
  await tap(says('tb-group', 'WALLS'))
  await page.waitForTimeout(1500)
  // The glass tubes' palette pictures: how much of each is drawn (lit pixels), beside a road piece's.
  const lit = await page.evaluate(async () => {
    const out = {}
    for (const b of document.querySelectorAll('.tb-strip .tb-thumb')) {
      const name = b.getAttribute('aria-label'), img = b.querySelector('img')
      if (!img || !['THE BARREL', 'BARREL BEND', 'THE BORE', 'TUNNEL'].includes(name)) continue
      await img.decode().catch(() => undefined)
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
      const x = c.getContext('2d'); x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, c.width, c.height).data
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40 && d[i] + d[i + 1] + d[i + 2] > 120) n++
      out[name] = +(n / (c.width * c.height)).toFixed(3)
    }
    return out
  })
  check(name, 'the glass tubes\' palette pictures read: each drawn at least half as much as a road piece\'s', ['THE BARREL', 'BARREL BEND', 'THE BORE'].every((k) => lit[k] > 0.05 && lit[k] > lit.TUNNEL * 0.5), JSON.stringify(lit))
  const strip = await page.evaluate(() => { document.querySelector('.tb-thumb[aria-label="THE BORE"]')?.scrollIntoView({ block: 'nearest', inline: 'end' }); const r = document.querySelector('.tb-strip').getBoundingClientRect(); return { x: r.x, y: r.y - 40, width: r.width, height: r.height + 40 } })
  await page.screenshot({ path: `${OUT}/i-glass-thumbs-${name}.png`, clip: strip })
  await tap(['tb-thumb', null, 'THE BARREL'])
  await page.waitForTimeout(2500)
  const glassOf = () => page.evaluate(() => {
    let g = null
    window.__scene.traverse((o) => { if (!g && o.name === 'track-builder-ghost') g = o })
    const sheets = g ? g.children.filter((m) => m.name === 'ghost-glass') : []
    return { ghost: !!g && g.visible, sheets: sheets.length, verts: sheets.reduce((n, m) => n + (m.geometry.getAttribute('position')?.count ?? 0), 0), shown: sheets.every((m) => m.visible) }
  })
  const sg = await state(), gg = await glassOf()
  check(name, 'BARREL picked: its glass tube ghosted on the open end before it is placed', sg.item === 'BARREL' && sg.steps === 1 && gg.ghost && gg.sheets > 0 && gg.verts > 0 && gg.shown, JSON.stringify({ item: sg.item, steps: sg.steps, ...gg }))
  // Before, for the comparison: the ghost as it was drawn until now, its road alone (the glass sheets hidden here only).
  await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'ghost-glass') o.visible = false }) })
  await page.waitForTimeout(600)
  await shot('f-glass-ghost-before')
  await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'ghost-glass') o.visible = true }) })
  await page.waitForTimeout(600)
  await shot('f-glass-ghost')
  // Turned and tilted round it with the new drag: the tube read from the side.
  await tiltDrag(touch ? 90 : 200, touch ? -110 : -160)
  await page.waitForTimeout(1500)
  await shot('g-glass-ghost-turned')
  // Turned right round, looking back along it from high: the tube's ghost runs straight down the screen, behind the
  // palette's tabs (WALLS and the rest), which stay legible over its glow.
  await home(); await page.waitForTimeout(300)
  for (let k = 0; k < 3; k++) { await tiltDrag(touch ? 175 : 175, 0); await page.waitForTimeout(300) }
  await tiltDrag(0, touch ? 160 : 200)
  await page.waitForTimeout(1500)
  await shot('j-glass-ghost-down')
  const tabs = await page.evaluate(() => { const r = document.querySelector('.tb-groups')?.getBoundingClientRect(); return r ? { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: Math.min(innerWidth, r.width + 16), height: r.height + 16 } : null })
  if (tabs) await page.screenshot({ path: `${OUT}/j-glass-ghost-down-tabs-${name}.png`, clip: tabs })
  check(name, 'the palette\'s tabs found over the ghost', !!tabs, JSON.stringify(tabs))
  // Placed, for comparison: the laid tube as the course draws it.
  await tap(['tb-act', null, 'PLACE'])
  await until((s) => s.steps === 2, 3000)
  await page.waitForTimeout(1500)
  await shot('h-glass-placed')
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
