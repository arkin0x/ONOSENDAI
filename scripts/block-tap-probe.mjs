/**
 * block-tap-probe.mjs: a tap on a hyperspace block at Earth, reached the owner's way (2026-12-13: "tapping on 3D
 * compass > Earth > a block, it will zoom way out when tapped"; and "its hard to tap on a block because the
 * plane-based tapping takes over").
 *
 * At each size: the app in LOCAL mode with a fresh local identity, the hyperspace line synced, the compass tapped and
 * EARTH chosen from its menu; then a landfall on the near side of the globe, nearest the middle of the screen, is
 * tapped (a finger or the mouse, as the size has it). Recorded before the tap and over the 3 s after it: the zoom,
 * the camera's distance from what it orbits, the viewed block and the focus. Photographed before and after.
 *
 * Checked (MODE=after): the tap selected a block; the zoom never went up; the orbit never grew past 2% over what it
 * was, nor the camera's distance from Earth's centre (the globe's size on screen). MODE=before records and photographs only.
 *
 * On a phone it then plays the owner's test of 2026-12-13 (globeTap): compass EARTH again, a tap on the globe (the place
 * on Earth, never VIEW's plane), a tap on open space beside the cursor (the plane through the cursor, never a cell
 * toward the eye), then the globe again with the menu open (the View panel says its latitude and longitude), each
 * photographed. Run it against a dev server started fresh: one that has hot-reloaded a module serves it to the page
 * under a new URL, and the probe's own imports then load a second copy (a second store on window.__store).
 *
 * Never publishes: LOCAL mode, and every EVENT the page sends over any socket is answered here with OK false and
 * never reaches a relay (REQ, COUNT and CLOSE pass).
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/block-tap-probe.mjs <dev server url> <out dir>
 * Env: MODE=before|after, TAG=<word> for the shot names (default MODE), SIZES=390x844,1440x900, GLOBE=0 (no globe tap), EARTH=0 (the ports'
 * half only), PORTS=0 (the Earth half only), ZOOM=<the ports' zoom, default 20>.
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://127.0.0.1:5891/', OUT = 'block-tap'] = process.argv.slice(2)
const MODE = process.env.MODE ?? 'after'
const TAG = process.env.TAG ?? MODE
const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, touch: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (MODE === 'before') { console.log(`info ${what}`); return } if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
// CHANNEL=chromium: the full browser's new headless instead of the headless shell, whose renderer here segfaults now and
// then loading the app at 1440 by 900 (#1265's head as well as this branch, 2026-12-13).
const browser = await chromium.launch({ ...(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const settle = (page, ms = 600) => page.waitForTimeout(ms)

/** The view as it stands: zoom, orbit distance, the camera's distance from Earth's centre (the globe's size), the viewed block, the focus. */
const look = (page) => page.evaluate(async () => {
  const h = window.__hyper.store.getState()
  const s = window.__store.getState()
  const rig = window.__rig?.()
  const orbit = rig ? Math.hypot(rig.position[0] - rig.target[0], rig.position[1] - rig.target[1], rig.position[2] - rig.target[2]) : null
  const { earthInRender } = await import('/src/scene/Earth.tsx')
  // In the frame the rig last drew the camera in (Scene.tsx __rig anchor): between a pick's commit and the next frame the
  // store's anchor is already the new one, the camera still in the old frame.
  const g = s.anchorPlane === 0 ? earthInRender(rig?.anchor ?? s.anchor, s.scaleExp, 0, s.axes()) : null
  const fromCentre = rig && g ? Math.hypot(rig.position[0] - g.centre[0], rig.position[1] - g.centre[1], rig.position[2] - g.centre[2]) : null
  const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100)
  return { scaleExp: s.scaleExp, orbit: r2(orbit), fromCentre: r2(fromCentre), viewedStop: h.viewedStop, viewOwned: h.viewOwned, focus: s.focus?.label ?? null, branch: window.__rigLast?.branch ?? null }
})

/**
 * The hyperspace blocks on screen at Earth: StopCubes' cubes (a mesh with its block in userData) and StopField's
 * landfall dots (the field's points, those drawn), on the globe's near side, nearest the middle first, each with the
 * nearest other block's distance on screen.
 */
const blocks = (page) => page.evaluate(() => {
  const cam = window.__camera
  const out = []
  let earth = null
  window.__scene.traverse((o) => { if (o.isMesh && o.geometry?.type === 'SphereGeometry' && typeof o.__r3f?.handlers?.onClick === 'function') earth = o })
  const centre = earth ? earth.getWorldPosition(earth.position.clone().set(0, 0, 0)) : null
  const toCam = centre ? cam.position.clone().sub(centre) : null
  const add = (w, kind, height) => {
    if (centre && w.clone().sub(centre).dot(toCam) <= 0) return
    const v = w.clone().project(cam)
    if (v.z < -1 || v.z > 1) return
    const x = (v.x + 1) / 2 * innerWidth
    const y = (1 - v.y) / 2 * innerHeight
    if (x < 40 || x > innerWidth - 40 || y < 180 || y > innerHeight - 280) return
    out.push({ kind, height, x: Math.round(x), y: Math.round(y) })
  }
  window.__scene.traverse((o) => {
    if (o.isMesh && typeof o.userData?.height === 'number') add(o.getWorldPosition(o.position.clone()), 'cube', o.userData.height)
    if (o.isPoints && o.userData?.tapPriority === 'stop' && typeof o.__r3f?.handlers?.onClick === 'function') {
      const at = o.geometry.attributes.position
      const n = Math.min(at.count, o.geometry.drawRange.count)
      for (let i = 0; i < n; i++) add(o.localToWorld(o.position.clone().fromBufferAttribute(at, i)), 'dot', null)
    }
  })
  for (const b of out) b.gap = Math.round(Math.min(...out.filter((o) => o !== b).map((o) => Math.hypot(o.x - b.x, o.y - b.y)), 9999))
  return out.sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))
})

async function tap(page, size, x, y) {
  if (size.touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
}

async function open(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__hyper && !!window.__scene, null, { timeout: 180_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await page.waitForFunction(() => window.__hyper?.store?.getState().sync.status === 'ready', null, { timeout: 300_000, polling: 1000 })
  await settle(page, 8000)
  for (let i = 0; i < 4; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE|SKIP/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
}

/** The compass tapped, EARTH chosen from its menu: the owner's way to the planet. */
async function compassEarth(page, size) {
  const c = await page.evaluate(() => { const el = document.querySelector('.compass-3d'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
  if (!c) { check(false, `${size.name}: the compass shows`); return false }
  await tap(page, size, c.x, c.y)
  await settle(page, 800)
  const e = await page.evaluate(() => { const el = document.querySelector('.hyper__btn--earth'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
  if (!e) { check(false, `${size.name}: the compass menu's EARTH`); return false }
  await tap(page, size, e.x, e.y)
  await settle(page, 6000)
  return true
}

async function run(size) {
  console.log(`--- ${size.name}`)
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch, hasTouch: size.touch, serviceWorkers: 'block' })
  await ctx.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((msg) => {
      try { const m = JSON.parse(String(msg)); if (Array.isArray(m) && (m[0] === 'EVENT' || m[0] === 'AUTH')) { if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])); return } } catch { /* pass */ }
      server.send(msg)
    })
    server.onMessage((msg) => ws.send(msg))
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await open(page)
  // EARTH=0: the ports' half alone.
  if (process.env.EARTH === '0') { if (size.touch) await portTap(page, size); await ctx.close(); return }
  if (!(await compassEarth(page, size))) { await ctx.close(); return }
  const name = `${TAG}-${size.name}`
  const before = await look(page)
  console.log(`${size.name}: at Earth ${JSON.stringify(before)}`)
  const found = await blocks(page)
  console.log(`${size.name}: ${found.length} blocks on the near side; nearest the middle ${JSON.stringify(found.slice(0, 4))}`)
  await page.screenshot({ path: `${OUT}/${name}-1-earth.png`, timeout: 120_000 })
  // A block standing clear of its neighbours (at least 30 px), nearest the middle: the tap means that block only.
  const target = found.find((b) => b.gap >= 30) ?? found[0]
  if (!target) { check(false, `${size.name}: a block on screen at Earth`); await ctx.close(); return }
  await tap(page, size, target.x, target.y)
  const series = []
  for (const ms of [150, 300, 600, 1000, 1600, 2400, 3200]) {
    await settle(page, ms - (series.at(-1)?.ms ?? 0))
    series.push({ ms, ...(await look(page)) })
  }
  await page.screenshot({ path: `${OUT}/${name}-2-block-tapped.png`, timeout: 120_000 })
  console.log(`${size.name}: tapped ${JSON.stringify(target)}`)
  for (const s of series) console.log(`  +${s.ms}ms ${JSON.stringify(s)}`)
  const after = series.at(-1)
  // On a phone the open globe's dots crowd (2 px to 4 px apart) and stand down by the owner's ruling (2026-12-10), so
  // the tap picks the place on the globe instead (EARTH · lat lon): the same move of the view, the same zoom out.
  const crowded = target.gap < 8
  check(after.viewedStop !== null || (crowded && /^EARTH · /.test(after.focus ?? '')), `${size.name}: the tap selected a block, or on a crowded globe the place (${after.viewedStop}, ${after.focus})`)
  check(series.every((s) => s.scaleExp <= before.scaleExp), `${size.name}: the zoom never went up from 2^${before.scaleExp} (${series.map((s) => s.scaleExp).join(',')})`)
  check(series.every((s) => s.orbit <= before.orbit * 1.02), `${size.name}: the orbit never grew from ${before.orbit} (${series.map((s) => s.orbit).join(',')})`)
  check(series.every((s) => s.fromCentre <= before.fromCentre * 1.02), `${size.name}: the camera never backed off Earth (the globe never shrank) from ${before.fromCentre} (${series.map((s) => s.fromCentre).join(',')})`)
  if (size.touch && process.env.GLOBE !== '0') { await globeTap(page, size); await limbCube(page, size); await viewPanel(page, size) }
  if (size.touch && process.env.PORTS !== '0') await portTap(page, size)
  await ctx.close()
}

/** Where the globe is on screen (its middle and radius, CSS pixels), from Earth's tap shell. */
const globeOnScreen = (page) => page.evaluate(() => {
  const cam = window.__camera
  let shell = null
  window.__scene.traverse((o) => { if (o.isMesh && o.geometry?.type === 'SphereGeometry' && typeof o.__r3f?.handlers?.onClick === 'function') shell = o })
  if (!shell) return null
  const c = shell.getWorldPosition(shell.position.clone().set(0, 0, 0))
  const v = c.clone().project(cam)
  const r = Math.max(shell.scale.x, shell.scale.y, shell.scale.z)
  const d = cam.position.distanceTo(c)
  return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, r: r / (d * Math.tan(cam.fov * Math.PI / 360)) * innerHeight / 2 }
})

/** The cursor, and where its cell is on screen. */
const cursorAt = (page) => page.evaluate(async () => {
  const s = window.__store.getState()
  const { aimCentres } = await import('/src/lib/space.ts')
  const { alignedOrigin } = await import('/src/store/useCyberspace.ts')
  const c = aimCentres(s.cursor, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, s.axes()).cell
  const v = window.__camera.position.clone().set(...c).project(window.__camera)
  return { cursor: [s.cursor.x, s.cursor.y, s.cursor.z].map(String), x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, scaleExp: s.scaleExp }
})

/**
 * The owner's 2026-12-13 test on a phone: compass EARTH, a tap on the globe, then a tap on open space beside the
 * cursor. The globe's tap picks the place (EARTH · lat lon) and the View panel says it; it never puts the cursor on
 * VIEW's plane. The tap beside moves the cursor on the plane through it, never a cell toward the eye.
 */
async function globeTap(page, size) {
  if (!(await compassEarth(page, size))) return
  const name = `${TAG}-${size.name}-globe`
  await page.screenshot({ path: `${OUT}/${name}-1-earth.png`, timeout: 120_000 })
  const g = await globeOnScreen(page)
  if (!g) { check(false, `${size.name}: the globe on screen`); return }
  // A point on the globe, off its middle: what the finger means is the place there.
  const at = { x: g.x + g.r * 0.4, y: g.y + g.r * 0.25 }
  await tap(page, size, at.x, at.y)
  await settle(page, 3000)
  const picked = await look(page)
  const placed = await page.evaluate(async () => {
    const { onEarthSurface } = await import('/src/lib/hyperspace/interest.ts')
    return onEarthSurface(window.__store.getState().cursor)
  })
  await page.screenshot({ path: `${OUT}/${name}-2-globe-tapped.png`, timeout: 120_000 })
  console.log(`${size.name}: a tap on the globe: ${JSON.stringify(picked)}; the cursor on the ground ${placed}`)
  check(/^EARTH · /.test(picked.focus ?? '') && placed, `${size.name}: a tap on the globe picks the place on Earth, the cursor on the ground (${picked.focus})`)
  // Open space beside the cursor, off the globe: the plane through the cursor, along it only.
  const c0 = await cursorAt(page)
  const g2 = await globeOnScreen(page)
  const side = g2 && c0.x < g2.x ? -1 : 1
  const beside = { x: g2 ? g2.x + side * (g2.r + 45) : c0.x + 120, y: c0.y }
  if (beside.x < 20 || beside.x > size.viewport.width - 20) { console.log(`${size.name}: no open space beside the globe on screen`); return }
  await tap(page, size, beside.x, beside.y)
  await settle(page, 2500)
  const c1 = await cursorAt(page)
  const moved = c0.cursor.map((v, i) => Number((BigInt(c1.cursor[i]) - BigInt(v)) >> BigInt(c0.scaleExp)))
  await page.screenshot({ path: `${OUT}/${name}-4-plane-tapped.png`, timeout: 120_000 })
  console.log(`${size.name}: a tap on open space beside: moved ${JSON.stringify(moved)} cells`)
  // Along the plane only: the cursor's cell moves on screen toward the tap, and comes no nearer the eye.
  const along = await page.evaluate(async ([a, b]) => {
    const s = window.__store.getState()
    const { aimCentres } = await import('/src/lib/space.ts')
    const { alignedOrigin } = await import('/src/store/useCyberspace.ts')
    const o = alignedOrigin(s.anchor, s.scaleExp)
    const at = (p) => aimCentres({ x: BigInt(p[0]), y: BigInt(p[1]), z: BigInt(p[2]) }, o, s.scaleExp, s.axes()).cell
    const fwd = window.__camera.getWorldDirection(window.__camera.position.clone())
    const pa = at(a), pb = at(b)
    return (pb[0] - pa[0]) * fwd.x + (pb[1] - pa[1]) * fwd.y + (pb[2] - pa[2]) * fwd.z
  }, [c0.cursor, c1.cursor])
  check(moved.some((m) => m !== 0) && along > -0.5, `${size.name}: a tap beside the cursor moves it on the plane, never toward the eye (moved ${JSON.stringify(moved)}, toward the eye ${(-along).toFixed(2)} cells)`)
}

/**
 * The View panel says the place: the globe tapped once more, the menu opened, its Surface read and photographed. Last
 * of all: headless swiftshader under a loaded machine at times loses its renderer as the menu opens over the scene.
 */
async function viewPanel(page, size) {
  // The View panel says the place (last: headless swiftshader at times loses its renderer as the menu opens over
  // the scene): the globe tapped again, the menu opened, the panel read.
  const g3 = await globeOnScreen(page)
  if (!g3) { check(false, `${size.name}: the globe on screen for the View panel`); return }
  await tap(page, size, g3.x + g3.r * 0.4, g3.y + g3.r * 0.25)
  await settle(page, 3000)
  const again = await look(page)
  const menu = await page.evaluate(() => { const b = document.querySelector('.hamburger-menu'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
  if (menu) {
    await tap(page, size, menu.x, menu.y)
    await settle(page, 1200)
    const said = await page.evaluate(() => {
      const panel = [...document.querySelectorAll('section.panel')].find((p) => p.querySelector('h2')?.textContent === 'View')
      if (!panel) return null
      panel.scrollIntoView({ block: 'start' })
      const row = [...panel.querySelectorAll('dt')].find((d) => d.textContent === 'Surface')
      return row ? row.nextElementSibling?.textContent ?? '' : ''
    })
    await settle(page, 600)
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-globe-3-view-panel.png`, timeout: 120_000 })
    check(!!said && (again.focus ?? '').endsWith(said), `${size.name}: the View panel says the place (${said})`)
  }
}

/**
 * The selected block near the limb (review of round 4): compass EARTH once more, and the landfall nearest 85% of the
 * globe's radius off its middle on screen, on the near side, made the scrubbed block and the destination (the yellow
 * cube, spinning, its BLOCK n over it). Whole over the planet: drawn with no depth test, so it never sinks into the
 * body; its label whole too. Photographed with the EQUATOR and PRIME MERIDIAN labels over the disc.
 */
async function limbCube(page, size) {
  // The menu the View panel was read in, shut.
  const open = await page.evaluate(() => !!document.querySelector('.hud--menu'))
  if (open) {
    const menu = await page.evaluate(() => { const b = document.querySelector('.hamburger-menu'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    if (menu) { await tap(page, size, menu.x, menu.y); await settle(page, 1200) }
  }
  if (!(await compassEarth(page, size))) return
  const g = await globeOnScreen(page)
  if (!g) { check(false, `${size.name}: the globe on screen for the limb cube`); return }
  // The planet's own labels, as they stand: shown or not, on screen where, and whether the body's depth can cut them.
  const named = await page.evaluate(() => {
    const cam = window.__camera
    const out = []
    window.__scene.traverse((o) => {
      if (typeof o.text !== 'string' || !/^(EARTH\n|EQUATOR|PRIME MERIDIAN)/.test(o.text)) return
      let shown = true
      for (let p = o; p; p = p.parent) if (!p.visible) shown = false
      const v = o.getWorldPosition(o.position.clone()).project(cam)
      out.push({ text: o.text.replace('\n', ' '), shown, x: Math.round((v.x + 1) / 2 * innerWidth), y: Math.round((1 - v.y) / 2 * innerHeight), depthTest: [].concat(o.material).map((m) => m.depthTest) })
    })
    return out
  })
  console.log(`${size.name}: the planet's labels ${JSON.stringify(named)}`)
  check(named.length > 0 && named.every((l) => l.depthTest.every((d) => d === false)), `${size.name}: the planet's labels draw over its body, never cut by it`)
  const pick = await page.evaluate(async ([gx, gy, gr]) => {
    const { getStopByHeight, useHyperspace } = await import('/src/store/useHyperspace.ts')
    const { stopPosition } = await import('/src/hud/HyperspacePanel.tsx')
    const { markerCentre } = await import('/src/lib/space.ts')
    const { alignedOrigin } = await import('/src/store/useCyberspace.ts')
    const s = window.__store.getState()
    const cam = window.__camera
    const o = alignedOrigin(s.anchor, s.scaleExp)
    const tip = useHyperspace.getState().tipHeight ?? 0
    let shell = null
    window.__scene.traverse((m) => { if (m.isMesh && m.geometry?.type === 'SphereGeometry' && typeof m.__r3f?.handlers?.onClick === 'function') shell = m })
    const middle = shell.getWorldPosition(shell.position.clone())
    let best = null
    for (let h = tip; h > tip - 20000 && h > 0; h--) {
      const stop = getStopByHeight(h)
      if (!stop || stop.kind !== 'landfall') continue
      const c = markerCentre(stopPosition(stop), o, s.scaleExp, s.axes())
      const w = cam.position.clone().set(c[0], c[1], c[2])
      const v = w.clone().project(cam)
      const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight
      const off = Math.hypot(x - gx, y - gy) / gr
      // The near side: nearer the eye than the planet's middle is.
      if (cam.position.distanceTo(w) >= cam.position.distanceTo(middle)) continue
      const score = Math.abs(off - 0.85) + (y < 200 || y > innerHeight - 300 ? 1 : 0)
      if (!best || score < best.score) best = { height: h, x: Math.round(x), y: Math.round(y), off: Math.round(off * 100) / 100, score }
    }
    if (best) useHyperspace.setState({ scrubHeight: best.height, destination: best.height })
    return best
  }, [g.x, g.y, g.r])
  if (!pick) { check(false, `${size.name}: a landfall near the limb`); return }
  await settle(page, 2500)
  const seen = await page.evaluate((h) => {
    let cube = null
    let label = null
    window.__scene.traverse((o) => {
      if (o.isMesh && o.userData?.height === h && o.material?.color?.getHexString?.() === 'ffff00') cube = o
      if (o.text === `BLOCK ${h}`) label = o
    })
    const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true }
    const depthOff = (o) => [].concat(o.material).every((m) => m.depthTest === false)
    return { cube: !!cube, cubeShown: cube ? shown(cube) : null, cubeDepthOff: cube ? depthOff(cube) : null, label: !!label, labelShown: label ? shown(label) : null, labelDepthOff: label ? depthOff(label) : null }
  }, pick.height)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-globe-5-limb-cube.png`, timeout: 120_000 })
  console.log(`${size.name}: the selected cube near the limb: ${JSON.stringify(pick)} ${JSON.stringify(seen)}`)
  check(seen.cube && seen.cubeShown && seen.cubeDepthOff, `${size.name}: the selected cube near the limb drawn whole, over the body (${JSON.stringify(seen)})`)
  check(seen.label && seen.labelShown && seen.labelDepthOff, `${size.name}: its BLOCK label drawn whole, over the body`)
}

/**
 * The plane's half (owner: "its hard to tap on a block because the plane-based tapping takes over"): in ideaspace at
 * ZOOM (2^20 by default: the cube one cell, held at 16 px on screen), a free VIEW a few cells off a port, its cube small on screen. A finger 16 px off the cube's
 * middle selects the block and leaves the cursor where it was; a finger 90 px off any block moves the cursor (the
 * plane) and selects nothing.
 */
async function portTap(page, size) {
  const zoom = Number(process.env.ZOOM ?? 20)
  const height = await page.evaluate(async ([zoom]) => {
    const h = window.__hyper
    let port = null
    for (let i = 300000; i > 200000 && !port; i--) { const st = h.getStopByHeight(i); if (st && st.kind === 'port') port = st }
    if (!port) return null
    const hp = await import('/src/hud/HyperspacePanel.tsx')
    const s = window.__store.getState()
    const at = { ...hp.stopPosition(port) }
    const { out, right } = s.axes()
    const cell = 1n << BigInt(zoom)
    at[out.axis] -= BigInt(out.dir) * 6n * cell
    at[right.axis] -= BigInt(right.dir) * 2n * cell
    s.focusOn(at, 1, '', zoom, true, false, { view: true })
    return port.height
  }, [zoom])
  if (height === null) { check(false, `${size.name}: a port to tap`); return }
  await settle(page, 6000)
  const cubes = (await blocks(page)).filter((b) => b.kind === 'cube')
  const cube = cubes.find((b) => b.height === height) ?? cubes[0]
  const name = `${TAG}-${size.name}-port-2^${zoom}`
  await page.screenshot({ path: `${OUT}/${name}-1-before.png`, timeout: 120_000 })
  if (!cube) { check(false, `${size.name}: a port's cube on screen at 2^${zoom}`); return }
  const cursor = () => page.evaluate(() => { const c = window.__store.getState().cursor; return `${c.x},${c.y},${c.z}` })
  await tap(page, size, cube.x + 16, cube.y)
  await settle(page, 1500)
  const a = await look(page)
  await page.screenshot({ path: `${OUT}/${name}-2-tap-16px-off.png`, timeout: 120_000 })
  console.log(`${size.name}: port cube ${JSON.stringify(cube)}; a finger 16 px off: ${JSON.stringify(a)}`)
  check(a.viewedStop === cube.height, `${size.name}: a finger 16 px off the port's cube selects block ${cube.height} (${a.viewedStop})`)
  const c1 = await cursor()
  const b = await blocks(page)
  const clear = [[0, -90], [0, 90], [-90, 0], [90, 0]].map(([dx, dy]) => ({ x: cube.x + dx, y: cube.y + dy })).find((p) => b.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > 60) && p.y > 180 && p.y < size.viewport.height - 280)
  if (!clear) { console.log(`${size.name}: no clear spot for the plane tap`); return }
  await tap(page, size, clear.x, clear.y)
  await settle(page, 1500)
  const p = await look(page)
  // The selection is the viewed block with the cursor still on it (LineScrubber selectedBlockOf): the store keeps
  // viewedStop after the cursor moves off, and the block is deselected all the same (gold, the chip gone).
  p.selected = await page.evaluate(async () => {
    const { selectedBlockOf } = await import('/src/hud/LineScrubber.tsx')
    const h = window.__hyper.store.getState(); const s = window.__store.getState()
    return selectedBlockOf(h.viewOwned, h.viewedStop, s.focus, s.cursor, s.anchorPlane)
  })
  const c2 = await cursor()
  await page.screenshot({ path: `${OUT}/${name}-3-tap-open-space.png`, timeout: 120_000 })
  console.log(`${size.name}: a finger on open space: ${JSON.stringify(p)}`)
  check(p.selected === null && c2 !== c1, `${size.name}: a finger on open space moves the cursor (the plane) and selects nothing (${p.selected}; moved ${c2 !== c1})`)
}

// A software-GL page under a loaded machine now and then loses its renderer while the line syncs: once more, then give up.
for (const size of SIZES) {
  try { await run(size) } catch (err) {
    if (!/Target crashed|Target page, context or browser has been closed/.test(String(err))) throw err
    console.log(`${size.name}: the page crashed while loading; once more`)
    await run(size)
  }
}
await browser.close()
if (fails.length) { console.log(`${fails.length} failed`); process.exit(1) }
console.log('all ok')
