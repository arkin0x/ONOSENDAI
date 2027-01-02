/**
 * hx-boxes-follow.mjs: do the hX boxes (scene/Rooms.tsx) hold the cursor or the avatar at every level, on every frame
 * it moves? (owner, 2027-01-02: "the hX boxes don't seem to follow the cursor/avatar anymore. sometimes when I move the
 * cursor I move it outside of the hx box and it doesn't update. I need the cursor/avatar to always be within the
 * appropriate hx boxes so you can see where boundaries are going to be").
 *
 * A watcher in the page reads, on every animation frame, each box Rooms draws (the outlines' lines, or WALK's walls)
 * and the cell of what the camera frames (the cursor when it can be driven, else the anchor), and counts the frames
 * where that cell is outside any box. Frames within two of a re-anchor are left out: the render origin itself moves
 * then, for everything in the scene.
 *
 * Cases (CASES, comma separated; all by default):
 *   nudge  free VIEW, NUDGE steps the cursor away from where you stand, at 2^0 and zoomed out to 2^12 (large levels)
 *   walk   VIEW behind you, walking on foot (W held): the walker crosses lines while the chain waits to publish
 *   ship   the Skiff's seat (the ?ship=1 preview grant), throttle up and the afterburner, in VIEW behind the ship:
 *          several gibsons a frame on this machine's software GL
 *
 * Nothing reaches a relay: every other host is refused and every socket is answered here; no EVENT leaves the page.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/hx-boxes-follow.mjs http://localhost:5477/ <out dir> <tag>
 *   Env: SIZES=412x915,1440x900 (the default), CASES=nudge,walk,ship
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5477/').replace(/\/$/, '')
const OUT = process.argv[3] ?? 'hx-boxes'
const TAG = process.argv[4] ?? 'shot'
const SIZES = (process.env.SIZES ?? '412x915,1440x900').split(',').map((s) => { const [w, h] = s.split('x').map(Number); return { name: s, w, h, touch: w < 800 } })
const CASES = (process.env.CASES ?? 'nudge,walk,ship').split(',')
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const report = []
let sent = 0

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

async function open(size, query = '') {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url()) && !/\/relay|nostr/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(`${URL}/${query}`)
  await page.waitForFunction(() => !!window.__camera && !!window.__store, null, { timeout: 120000 })
  await page.waitForTimeout(5000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.evaluate(async () => {
    const tut = await import('/src/store/useTutorial.ts')
    if (tut.useTutorial.getState().active) tut.useTutorial.getState().end?.('skipped')
  })
  // The watcher: every animation frame, every box Rooms draws against the framed cell.
  await page.evaluate(async () => {
    const { useCyberspace, alignedOrigin } = await import('/src/store/useCyberspace.ts')
    const { cellDelta } = await import('/src/lib/space.ts')
    const mon = { frames: 0, checked: 0, misses: 0, moves: 0, cells: 0, firstMiss: null, worst: 0, boxes: 0 }
    window.__hxMon = mon
    let lastAnchor = null, anchorAge = 99, lastAt = null, lastKey = ''
    const tick = () => {
      requestAnimationFrame(tick)
      mon.frames++
      const s = useCyberspace.getState()
      if (s.anchor !== lastAnchor) { lastAnchor = s.anchor; anchorAge = 0 } else anchorAge++
      const rooms = window.__scene?.getObjectByName('rooms')
      if (!rooms) return
      const at = s.canDrive() ? s.cursor : s.anchor
      const key = `${at.x >> BigInt(s.scaleExp)},${at.y >> BigInt(s.scaleExp)},${at.z >> BigInt(s.scaleExp)}`
      if (at !== lastAt) { mon.moves++; lastAt = at }
      if (key !== lastKey) { mon.cells++; lastKey = key }
      if (anchorAge < 2) return
      const ax = s.axes(), slots = [ax.right, ax.up, ax.out]
      const origin = alignedOrigin(s.anchor, s.scaleExp)
      // The cell holding the point, as drawn: cell n spans n - 0.5 to n + 0.5. Zoomed out, the cursor is a true point
      // inside its cell (placeCentre), so the cell is the floor of its offset.
      const c = slots.map((a) => Math.floor(cellDelta(at[a.axis], origin[a.axis], s.scaleExp)) * a.dir)
      const boxes = []
      rooms.traverse((o) => {
        if (o.isLineSegments) {
          const v = o.geometry.getAttribute('position').array
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
          for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[i + k]); hi[k] = Math.max(hi[k], v[i + k]) }
          boxes.push({ lo, hi })
        } else if (o.isMesh && o.geometry?.type === 'BoxGeometry') {
          // A WALK wall (the unit box, scaled and placed); the captions' text meshes are not boxes.
          boxes.push({ lo: [0, 1, 2].map((k) => o.position.getComponent(k) - o.scale.getComponent(k) / 2), hi: [0, 1, 2].map((k) => o.position.getComponent(k) + o.scale.getComponent(k) / 2) })
        }
      })
      mon.checked++
      mon.boxes = boxes.length
      let out = 0
      for (const b of boxes) for (let k = 0; k < 3; k++) out = Math.max(out, b.lo[k] - (c[k] - 0.5), (c[k] + 0.5) - b.hi[k])
      if (out > 1e-3) {
        mon.misses++
        mon.worst = Math.max(mon.worst, out)
        if (!mon.firstMiss) mon.firstMiss = { frame: mon.frames, cellsOutside: +out.toFixed(2), walking: s.walking }
      }
    }
    requestAnimationFrame(tick)
  })
  return { ctx, page }
}

const mon = (page) => page.evaluate(() => ({ ...window.__hxMon }))
const resetMon = (page) => page.evaluate(() => { Object.assign(window.__hxMon, { checked: 0, misses: 0, moves: 0, cells: 0, firstMiss: null, worst: 0 }) })
const where = (page) => page.evaluate(async () => {
  const { useCyberspace } = await import('/src/store/useCyberspace.ts')
  const s = useCyberspace.getState(), f = (p) => [p.x, p.y, p.z].map((v) => String(v & 4095n)).join(',')
  return { walking: s.walking, free: !!s.focus?.drive, scaleExp: s.scaleExp, cursor: f(s.cursor), anchor: f(s.anchor) }
})
const shot = async (page, size, name) => {
  const path = `${OUT}/${TAG}-${size.name}-${name}.png`
  await page.screenshot({ path })
  return path
}
const note = async (page, size, kase, step) => {
  const m = await mon(page), w = await where(page)
  const line = { size: size.name, case: kase, step, ...w, frames: m.checked, misses: m.misses, worstCellsOutside: +m.worst.toFixed(2), cellsCrossed: m.cells, boxes: m.boxes, firstMiss: m.firstMiss }
  report.push(line)
  console.log(JSON.stringify(line))
}

for (const size of SIZES) {
  if (CASES.includes('nudge') || CASES.includes('walk')) {
    const { ctx, page } = await open(size)
    if (CASES.includes('walk')) {
      // VIEW behind you, then W held: the walker goes on ahead of the last published move.
      await page.keyboard.press('v')
      await page.waitForTimeout(2500)
      await resetMon(page)
      await shot(page, size, 'walk-0-start')
      await page.keyboard.down('w')
      for (let i = 1; i <= 3; i++) { await page.waitForTimeout(1500); await shot(page, size, `walk-${i}`) }
      await page.keyboard.up('w')
      await note(page, size, 'walk', 'W held 4.5 s')
      await page.waitForTimeout(2500)
      await page.keyboard.press('v')
      await page.waitForTimeout(2000)
    }
    if (CASES.includes('nudge')) {
      // A drag frees the view (RECALL shows); Z opens NUDGE; D steps the cursor one cell along.
      const cx = size.w / 2, cy = size.h * 0.4
      if (size.touch) {
        await page.touchscreen.tap(cx, cy).catch(() => {})
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] })
        for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + i * 8, y: cy - i * 2 }] })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else {
        await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 100, cy - 30, { steps: 10 }); await page.mouse.up()
      }
      await page.waitForTimeout(2000)
      let w = await where(page)
      if (!w.free) {
        // A phone's drag may turn the view instead: VIEW HERE from the store, as the RECALL view is.
        await page.evaluate(async () => { (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().driveHere('VIEW', true) })
        await page.waitForTimeout(1500)
        w = await where(page)
      }
      await page.keyboard.press('z')
      await page.waitForTimeout(800)
      await resetMon(page)
      await shot(page, size, 'nudge-0')
      for (let i = 1; i <= 24; i++) {
        await page.keyboard.press(i <= 12 ? 'd' : 'w')
        await page.waitForTimeout(350)
        if (i % 6 === 0) await shot(page, size, `nudge-${i}`)
      }
      await page.waitForTimeout(800)
      await note(page, size, 'nudge 2^0', '12 right, 12 ahead')
      // Zoomed out: the large levels (h15 to h17 at 2^12), the same presses.
      await page.evaluate(async () => { (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().adjustScale(12) })
      await page.waitForTimeout(2500)
      await resetMon(page)
      await shot(page, size, 'nudge-z12-0')
      for (let i = 1; i <= 24; i++) {
        await page.keyboard.press(i <= 12 ? 'a' : 's')
        await page.waitForTimeout(350)
        if (i % 12 === 0) await shot(page, size, `nudge-z12-${i}`)
      }
      await page.waitForTimeout(800)
      await note(page, size, 'nudge 2^12', '12 left, 12 back')
    }
    await ctx.close()
  }

  if (CASES.includes('ship')) {
    const { ctx, page } = await open(size, '?ship=1')
    await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
    await page.waitForTimeout(5000)
    const seated = await page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const i = t.getState().inventory.hotbar.indexOf(1100)
      if (i < 0) return 'no Skiff on the bar'
      t.getState().selectSlot?.(i)
      await new Promise((r) => setTimeout(r, 800))
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
      await new Promise((r) => setTimeout(r, 2500))
      return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
    })
    console.log(`${size.name}: seat ${seated}`)
    // Behind the ship, so the boxes round it are in the picture.
    await page.keyboard.press('v')
    await page.waitForTimeout(3000)
    await resetMon(page)
    await shot(page, size, 'ship-0')
    // Throttle to the top step, then the afterburner.
    await page.keyboard.down('w'); await page.waitForTimeout(2500); await page.keyboard.up('w')
    await page.keyboard.down('Shift')
    for (let i = 1; i <= 4; i++) { await page.waitForTimeout(2000); await shot(page, size, `ship-${i}`) }
    await page.keyboard.up('Shift')
    const speed = await page.evaluate(async () => Math.round((await import('/src/lib/ships/flight.ts')).shipFlight.speed))
    await note(page, size, 'ship', `Skiff ${seated}, afterburner, speed ${speed} g/s`)
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop?.())
    await ctx.close()
  }
}
await browser.close()
writeFileSync(`${OUT}/${TAG}-report.json`, JSON.stringify({ url: URL, sent, report }, null, 1))
console.log(`EVENTs answered locally (none left the page): ${sent}`)
