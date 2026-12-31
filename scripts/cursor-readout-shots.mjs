/**
 * cursor-readout-shots.mjs: VIEW's cursor readout beside the cursor (hud/CursorReadout.tsx, hud/cursorTag.ts,
 * scene/CursorTagAnchor.tsx; owner, 2026-12-13 and 2026-12-27): DIST, OPS, K, CELL and LCA per axis while
 * the cursor is off your avatar in VIEW, in the scene next to the cursor, its size the orbit's.
 *
 * At 412x915, 360x800, 915x412, 390x844 (touch), 2000x1248 and 1440x900: VIEW (free) from MAIN, no readout with the cursor on the avatar;
 * the cursor stepped off (near), the readout beside it, wholly on screen and meeting none of the cursor's cube, its
 * mark, the NUDGE pad, SCAN, HOP HERE, RECALL, ROUTE, the compass or the gravity chip, with NUDGE shut and
 * open and ROUTE on; none with the bag open or a phone's menu open; the cursor far off (the widest figures); the cursor drawn near each edge of the screen (the
 * view's lens slid by this script, as BUILD's framing slides it); the orbit pulled in, at its usual length and pulled
 * back (smaller as it pulls back, not drawn far out); the same orbit at two 2^x zooms (the same size); then RECALL, and
 * it goes. Its figures are checked against estimateHopCost for the same two places, CELL against SCALE's CURSOR and LCA's
 * white against the largest (owner, 2026-12-28). Then, at 412x915, the time a frame
 * takes while the cursor is stepped every 33 ms (a held key), with the readout and without it (NOPERF=1 skips this).
 *
 * Never publishes: LOCAL mode, every socket is answered here (EOSE to a REQ, OK false to an EVENT), every other host
 * blocked.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   node scripts/cursor-readout-shots.mjs http://localhost:53xx/ <out dir> [only size names...]
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5391/', OUT = 'cursor-readout', ...ONLY] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const ALL = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '915x412', w: 915, h: 412, touch: true },
  { name: '2000x1248', w: 2000, h: 1248, touch: false },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
const SIZES = ONLY.length ? ALL.filter((s) => ONLY.includes(s.name)) : ALL
const PERF = !process.env.NOPERF
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
// A wide screen's software-drawn frames come slowly: it waits longer for the frame that moves the readout.
let slow = 1
const settle = (page, ms = 600) => page.waitForTimeout(ms * slow)
const OTHERS = {
  compass: '.compass-3d', hop: '.viewhop', recall: '.touchops__recall', scan: '.scanvisor', nudge: '.nudgebtn',
  pad: '.touchpad', routebtn: '.routebtn', gravity: '.terrain-gravity', viewbtn: '.touchops__commit.is-view',
  dock: '.terraindock--view', menu: '.hamburger-menu', hudline: '.hud-line', planechip: '.planechip',
  recentre: '.recentre', viewmenu: '.viewmenu', route: '.routeov', stack: '.instruments__group > *', fly: '.flyorbs',
  panels: 'section.panel',
}
async function measure(sels) {
  const box = (e) => {
    if (!e) return null
    const cs = getComputedStyle(e)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
  }
  const out = Object.fromEntries(Object.entries(sels).map(([k, sel]) => [k, [...document.querySelectorAll(sel)].map(box).filter(Boolean)]))
  out.readout = [...document.querySelectorAll('.cursortag.is-placed')].map(box).filter(Boolean)
  // The cursor's cube as drawn: its anchor's eight corners projected (scene/CursorTagAnchor.tsx).
  let a = null
  window.__scene.traverse((o) => { if (o.name === 'cursor-tag-anchor') a = o })
  if (a) {
    const c = a.getWorldPosition(a.position.clone())
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity
    for (let i = 0; i < 8; i++) {
      const v = c.clone(); v.x += i & 1 ? 0.5 : -0.5; v.y += i & 2 ? 0.5 : -0.5; v.z += i & 4 ? 0.5 : -0.5
      v.project(window.__camera)
      if (v.z > 1) continue
      const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y)
    }
    const cc = c.clone().project(window.__camera)
    const mx = (cc.x + 1) / 2 * innerWidth, my = (1 - cc.y) / 2 * innerHeight
    // A cube zoomed past the screen: only its middle's reach (cursorTag.ts TAG_REACH) is kept clear.
    out.cube = [{ l: Math.max(l, mx - 72), t: Math.max(t, my - 72), r: Math.min(r, mx + 72), b: Math.min(b, my + 72) }]
    // The cursor's own mark, the glowing ring round its middle, the same size at every zoom.
    out.mark = [{ l: mx - 30, t: my - 30, r: mx + 30, b: my + 30 }]
    out.cursorAt = [mx, my]
  }
  // The black sun's ring (scene/BlackSun.tsx: a fixed angle across, at +Z), its glow's room with it.
  const { renderDirection } = await import('/src/lib/space.ts')
  const { SUN_OUTER_TAN } = await import('/src/scene/BlackSun.tsx')
  const cam = window.__camera
  const d = renderDirection(window.__store.getState().axes(), 'z')
  const v = new cam.position.constructor(d[0], d[1], d[2]).transformDirection(cam.matrixWorldInverse)
  if (v.z < 0) {
    const rim = v.clone(); rim.y += SUN_OUTER_TAN
    rim.applyMatrix4(cam.projectionMatrix); v.applyMatrix4(cam.projectionMatrix)
    const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight, r = Math.abs(rim.y - v.y) / 2 * innerHeight + 4
    out.sun = [{ l: x - r, t: y - r, r: x + r, b: y + r }]
  }
  return out
}
const meet = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5

async function openView(size, stub = false) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1, serviceWorkers: 'block' })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  // Without the readout, for the frame-time comparison: its module answered with one that draws nothing.
  if (stub) await ctx.route(/\/src\/hud\/CursorReadout\.tsx/, (r) => r.fulfill({ contentType: 'application/javascript', body: 'export function CursorReadout() { return null }\nexport function useCursorReadoutShown() { return false }\nexport function readoutFigures() { return null }\n' }))
  await ctx.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe']))
    })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__scene, null, { timeout: 120_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await settle(page, 6000)
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE|NOT NOW/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
  await page.evaluate(() => document.activeElement?.blur?.())
  // VIEW, free (the camera off you, the cursor yours to move), as a drag from VIEW behind you opens it.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())
  await settle(page, 2500)
  return { ctx, page }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const tagState = (page) => page.evaluate(() => {
  const e = document.querySelector('.cursortag')
  if (!e || !e.classList.contains('is-placed')) return null
  const r = e.getBoundingClientRect()
  const m = /scale\(([\d.]+)\)/.exec(e.style.transform)
  return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), scale: m ? Number(m[1]) : null, text: e.innerText.replace(/\s+/g, ' ') }
})
// The orbit set to `d` render cells, along the camera's present bearing, round the view's centre (the cursor's cube).
const setOrbit = (page, d) => page.evaluate((d) => {
  let a = null
  window.__scene.traverse((o) => { if (o.name === 'cursor-tag-anchor') a = o })
  const c = a.getWorldPosition(a.position.clone())
  const cam = window.__camera
  const dir = cam.position.clone().sub(c).normalize()
  cam.position.copy(c).addScaledVector(dir, d)
  cam.updateMatrixWorld()
}, d)
const orbitNow = (page) => page.evaluate(() => {
  let a = null
  window.__scene.traverse((o) => { if (o.name === 'cursor-tag-anchor') a = o })
  return +window.__camera.position.distanceTo(a.getWorldPosition(a.position.clone())).toFixed(2)
})
// The view's lens slid by (x, y) CSS pixels and held there (the app's own lens shift, which BUILD's framing uses, is
// otherwise put back each frame): the cursor's cube is drawn that far off the screen's middle.
const slideLens = (page, x, y) => page.evaluate(([x, y]) => {
  const cam = window.__camera
  if (!cam.__heldClear) { cam.__heldClear = cam.clearViewOffset; cam.clearViewOffset = () => {} }
  cam.setViewOffset(innerWidth, innerHeight, x, y, innerWidth, innerHeight)
}, [x, y])
const freeLens = (page) => page.evaluate(() => {
  const cam = window.__camera
  if (cam.__heldClear) { cam.clearViewOffset = cam.__heldClear; delete cam.__heldClear }
  cam.clearViewOffset()
})

/** The placement checks: the readout up, wholly on screen, and meeting no HUD, the cube or the cursor's mark. */
async function placed(page, size, what) {
  const r = await page.evaluate(`(${measure.toString()})(${JSON.stringify(OTHERS)})`)
  const ro = r.readout[0]
  if (!ro) { check(false, `${size.name} ${what}: the readout is up`); return null }
  console.log(`${size.name} ${what}: readout ${JSON.stringify(ro)} cube ${JSON.stringify(r.cube)} cursor ${JSON.stringify(r.cursorAt)}`)
  check(ro.l >= 0 && ro.t >= 0 && ro.r <= size.w && ro.b <= size.h, `${size.name} ${what}: wholly on screen`)
  for (const [k, boxes] of Object.entries(r)) {
    if (k === 'readout' || k === 'cursorAt') continue
    for (const b of boxes) check(!meet(ro, b), `${size.name} ${what}: clear of ${k}`)
  }
  return { ro, ...r }
}

for (const size of SIZES) {
  const label = size.name
  slow = size.w * size.h > 1_500_000 ? 3 : 1
  const { ctx, page } = await openView(size)
  check(await page.evaluate(() => window.__store.getState().viewing()), `${label}: VIEW is up`)
  check((await tagState(page)) === null, `${label}: no readout with the cursor on the avatar`)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-0-on-avatar.png` })

  // Near: three steps right, two up, one away (the store's own moves, as the pad's keys make).
  await page.evaluate(() => {
    const s = window.__store.getState(); const ax = s.axes()
    for (let i = 0; i < 3; i++) s.moveCursor({ axis: ax.right.axis, dir: ax.right.dir })
    for (let i = 0; i < 2; i++) s.moveCursor({ axis: ax.up.axis, dir: ax.up.dir })
    s.moveCursor({ axis: ax.out.axis, dir: -ax.out.dir })
  })
  await settle(page, 1500)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-1-near.png` })
  check((await tagState(page)) !== null, `${label}: the readout shows beside the cursor off the avatar`)
  const figures = await page.evaluate(async () => {
    const { estimateHopCost } = await import('/node_modules/cyberspace-core/dist/index.js')
    const { hopPlane, MAX_COMPUTE_HEIGHT } = await import('/src/store/useCyberspace.ts')
    const s = window.__store.getState(); const p = s.position, c = s.cursor
    const e = estimateHopCost(p.x, p.y, p.z, c.x, c.y, c.z, hopPlane(s), MAX_COMPUTE_HEIGHT)
    const t = (sel) => document.querySelector(`.cursortag ${sel}`)?.textContent ?? null
    const { formatCellSize, formatCellSizeLong } = await import('/node_modules/sno-core/dist/scale.js')
    const most = Math.max(e.lcaX, e.lcaY, e.lcaZ)
    const tops = [...document.querySelectorAll('.cursortag [data-axis]')].map((el) => [el.dataset.axis, el.classList.contains('is-top'), getComputedStyle(el.querySelector('[data-v]')).color])
    const look = {
      labels: [...document.querySelectorAll('.cursortag .cursortag__k')].map((el) => el.textContent),
      cell: t('[data-v="cell"]'), cellWant: formatCellSize(s.scaleExp), cursorRow: formatCellSizeLong(s.scaleExp),
      tops, topsWant: { x: e.lcaX === most, y: e.lcaY === most, z: e.lcaZ === most },
    }
    return { look, want: { k: String(e.terrainK), x: String(e.lcaX), y: String(e.lcaY), z: String(e.lcaZ) }, got: { k: t('[data-v="k"]'), x: t('[data-v="x"]'), y: t('[data-v="y"]'), z: t('[data-v="z"]'), ops: t('[data-v="ops"]'), dist: t('[data-v="dist"]'), metric: t('[data-v="metric"]') } }
  })
  console.log(`${label}: ${JSON.stringify(figures)}`)
  for (const k of ['k', 'x', 'y', 'z']) check(figures.got[k] === figures.want[k], `${label}: ${k} reads ${figures.got[k]}, estimateHopCost says ${figures.want[k]}`)
  check(/gibsons?$/.test(figures.got.dist ?? ''), `${label}: the distance spelled out in gibsons ("${figures.got.dist}")`)
  const lk = figures.look
  check(lk.labels.join(' ') === 'DIST OPS K CELL LCA', `${label}: labels ${lk.labels.join(' ')}`)
  check(lk.cell === lk.cellWant && lk.cell.split(' ')[0] === lk.cursorRow.split(' ')[0], `${label}: CELL ${lk.cell}, SCALE's CURSOR ${lk.cursorRow}`)
  for (const [a, top, color] of lk.tops) {
    check(top === lk.topsWant[a], `${label}: LCA ${a} ${top ? 'white' : 'gray'} as the largest rule says`)
    check(color === (top ? 'rgb(255, 255, 255)' : 'rgba(255, 255, 255, 0.7)'), `${label}: LCA ${a} drawn ${color}`)
  }
  await placed(page, size, 'near')

  // NUDGE open, then ROUTE on too.
  await page.evaluate(() => document.querySelector('.nudgebtn')?.click())
  await settle(page, 900)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-2-near-nudge-open.png` })
  await placed(page, size, 'near, NUDGE open')
  await page.evaluate(async () => (await import('/src/store/routePlan.ts')).useRoutePlan.setState({ on: true }))
  await settle(page, 1500)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-3-near-nudge-open-route-on.png` })
  await placed(page, size, 'near, NUDGE open, ROUTE on')
  await page.evaluate(async () => (await import('/src/store/routePlan.ts')).useRoutePlan.setState({ on: false }))
  await page.evaluate(() => document.querySelector('.nudgebtn')?.click())
  await settle(page, 900)

  // The bag open, and on a phone the menu: the readout goes rather than lie under them.
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await settle(page, 1200)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-3b-bag-open.png` })
  check((await tagState(page)) === null, `${label}: no readout with the bag open`)
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await settle(page, 1200)
  check((await tagState(page)) !== null, `${label}: the readout back with the bag shut`)
  if (size.touch) {
    await page.evaluate(() => document.querySelector('.hamburger-menu')?.click())
    await settle(page, 1200)
    await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-3c-menu-open.png` })
    const menuUp = await page.evaluate(() => [...document.querySelectorAll('section.panel')].some((e) => e.getBoundingClientRect().width > 0))
    check(menuUp, `${label}: the menu is open`)
    check((await tagState(page)) === null, `${label}: no readout with the menu open`)
    await page.evaluate(() => document.querySelector('.hamburger-menu')?.click())
    await settle(page, 1200)
    check((await tagState(page)) !== null, `${label}: the readout back with the menu shut`)
  }

  // The cursor drawn near each edge of the screen.
  // The bottom of the open scene: just over the bottom row of VIEW's controls (a cursor drawn under them is hidden by them).
  const floor = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.nudgebtn, .scanvisor, .viewhop, .touchops__recall, .terraindock')]
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => r.top), innerHeight))
  const low = (floor - 60) / size.h
  // The open scene's sides: inside the menu columns where they stand open (a wide screen's), else the screen's.
  const [openL, openR] = await page.evaluate(() => {
    const cols = [...document.querySelectorAll('section.panel')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
    const l = Math.max(0, ...cols.filter((r) => r.right < innerWidth / 2).map((r) => r.right))
    const r = Math.min(innerWidth, ...cols.filter((r) => r.left > innerWidth / 2).map((r) => r.left))
    return [l, r]
  })
  const lx = (openL + 0.08 * (openR - openL)) / size.w, rx = (openL + 0.92 * (openR - openL)) / size.w
  for (const [edge, fx, fy] of [['right', rx, 0.5], ['left', lx, 0.5], ['top', 0.5, 0.1], ['bottom', 0.5, low], ['top-right', rx, 0.12], ['bottom-left', lx, low]]) {
    await slideLens(page, Math.round(size.w * (0.5 - fx)), Math.round(size.h * (0.5 - fy)))
    await settle(page, 700)
    await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-4-edge-${edge}.png` })
    const got = await placed(page, size, `cursor near the ${edge} edge`)
    if (got) {
      const [mx, my] = got.cursorAt
      const near = mx > -1 && mx < size.w + 1 && my > -1 && my < size.h + 1
      check(near, `${label} ${edge}: the cursor is on screen at (${Math.round(mx)}, ${Math.round(my)})`)
    }
  }
  await freeLens(page)
  await settle(page, 700)

  // A drag of the cursor (a held key's steps): the readout follows without jumping side.
  const steps = []
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => { const s = window.__store.getState(); const ax = s.axes(); s.moveCursor({ axis: ax.right.axis, dir: ax.right.dir }) })
    await settle(page, 180)
    const t = await tagState(page)
    if (t) steps.push(t)
  }
  const sides = steps.map((t) => t.l > size.w / 2 ? 'e' : 'w')
  const flips = sides.filter((s, i) => i > 0 && s !== sides[i - 1]).length
  check(flips <= 1, `${label}: held steps, the readout changes side at most once (${sides.join('')})`)

  // The orbit: pulled in, its usual length, pulled back; and pulled back past where it is drawn.
  const orbitSizes = []
  for (const [name, d] of [['in', 8], ['usual', 26], ['back', 44], ['far-back', 70]]) {
    await setOrbit(page, d)
    await settle(page, 900)
    const t = await tagState(page)
    const at = await orbitNow(page)
    console.log(`${label} orbit ${name} (${at} cells): ${JSON.stringify(t)}`)
    await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-5-orbit-${name}.png` })
    orbitSizes.push({ name, d: at, t })
  }
  const [oin, ous, oback, ofar] = orbitSizes
  check(!!oin.t && !!ous.t && !!oback.t, `${label}: drawn pulled in, at the usual orbit and pulled back`)
  if (oin.t && ous.t && oback.t) check(oin.t.scale >= ous.t.scale && ous.t.scale > oback.t.scale && oback.t.w < ous.t.w, `${label}: smaller as the orbit pulls back (${oin.t.scale}, ${ous.t.scale}, ${oback.t.scale})`)
  check(ofar.t === null, `${label}: not drawn pulled far back`)

  // The same orbit at two 2^x zooms: the same size.
  await setOrbit(page, 26)
  await settle(page, 900)
  const z0 = { t: await tagState(page), d: await orbitNow(page), x: await page.evaluate(() => window.__store.getState().scaleExp) }
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-6-zoom-a.png` })
  await page.evaluate(() => window.__store.getState().adjustScale(3))
  await settle(page, 1500)
  const z1 = { t: await tagState(page), d: await orbitNow(page), x: await page.evaluate(() => window.__store.getState().scaleExp) }
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-6-zoom-b.png` })
  console.log(`${label} zoom 2^${z0.x} orbit ${z0.d}: ${JSON.stringify(z0.t)}; zoom 2^${z1.x} orbit ${z1.d}: ${JSON.stringify(z1.t)}`)
  check(z0.x !== z1.x, `${label}: the zoom changed (2^${z0.x} to 2^${z1.x})`)
  check(Math.abs(z0.d - z1.d) < 0.05, `${label}: the orbit kept across the zoom (${z0.d}, ${z1.d})`)
  check(!!z0.t && !!z1.t && z0.t.scale === z1.t.scale, `${label}: the same size at both zooms (${z0.t?.scale}, ${z1.t?.scale})`)
  if (z1.t) await placed(page, size, `zoom 2^${z1.x}`)
  await page.evaluate(() => window.__store.getState().adjustScale(-3))
  await settle(page, 1200)

  // Far: the widest figures, a cursor some 2^84 gibsons off on every axis (zoomed out to 2^83, two steps each way).
  await page.evaluate(() => {
    const s = window.__store.getState(); s.adjustScale(83 - s.scaleExp)
    const ax = window.__store.getState().axes()
    for (const a of [ax.right, ax.up, ax.out]) for (let i = 0; i < 2; i++) window.__store.getState().moveCursor({ axis: a.axis, dir: a === ax.out ? -a.dir : a.dir })
  })
  await settle(page, 1800)
  await setOrbit(page, 26)
  await settle(page, 900)
  await page.screenshot({ timeout: 120_000, path: `${OUT}/${label}-7-far.png` })
  console.log(`${label}: far cursor reads ${JSON.stringify(await tagState(page))}`)
  await placed(page, size, 'far')

  // RECALL: the cursor back on the avatar, and the readout goes.
  await page.evaluate(() => { const s = window.__store.getState(); window.__store.setState({ cursor: { ...s.cursor, x: s.position.x, y: s.position.y, z: s.position.z } }) })
  await settle(page, 900)
  check((await tagState(page)) === null, `${label}: the readout goes with the cursor back on the avatar`)
  await ctx.close()
}

if (PERF) {
  // The time a frame takes while the cursor is stepped every 33 ms (a held arrow key) for 4 s, at 412x915, with the
  // readout and without it (its module swapped for one that draws nothing), twice each, alternating.
  const size = ALL[0]
  // The main thread's own work over the run (Chrome's counters: script, style, layout), so the 3D view drawn in software
  // here, a few frames a second, does not hide what the readout adds to each step.
  const held = async (page) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
    const a = await metric()
    const frames = await heldFrames(page)
    const b = await metric()
    const ms = (k) => +(((b[k] - a[k]) * 1000) / 120).toFixed(3)
    return { ...frames, perStepMs: { script: ms('ScriptDuration'), style: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), task: ms('TaskDuration') } }
  }
  const heldFrames = (page) => page.evaluate(async () => {
    const ax = window.__store.getState().axes()
    const times = []; let last = performance.now(); let on = true
    const tick = (t) => { times.push(t - last); last = t; if (on) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    for (let i = 0; i < 120; i++) {
      const a = [ax.right, ax.up, ax.out][i % 3]
      window.__store.getState().moveCursor({ axis: a.axis, dir: i % 6 < 3 ? a.dir : -a.dir })
      await new Promise((r) => setTimeout(r, 33))
    }
    on = false
    times.shift()
    times.sort((a, b) => a - b)
    const mean = times.reduce((a, b) => a + b, 0) / times.length
    return { frames: times.length, mean: +mean.toFixed(1), p50: +times[Math.floor(times.length / 2)].toFixed(1), p95: +times[Math.floor(times.length * 0.95)].toFixed(1) }
  })
  const results = { with: [], without: [] }
  for (const round of [0, 1, 2]) {
    for (const variant of ['with', 'without']) {
      const { ctx, page } = await openView(size, variant === 'without')
      await page.evaluate(() => { const s = window.__store.getState(); const ax = s.axes(); s.moveCursor({ axis: ax.right.axis, dir: ax.right.dir }) })
      await settle(page, 1500)
      results[variant].push(await held(page))
      if (variant === 'with' && round === 0) {
        const cost = await page.evaluate(async () => {
          const { readoutFigures } = await import('/src/hud/CursorReadout.tsx')
          const s = window.__store.getState()
          const t0 = performance.now()
          for (let i = 0; i < 500; i++) readoutFigures(s.position, { ...s.cursor, x: s.cursor.x + BigInt(i) }, 0)
          return +((performance.now() - t0) / 500).toFixed(3)
        })
        console.log(`PERF ${size.name}: one step's figures (estimateHopCost, distance, words) ${cost} ms`)
      }
      await ctx.close()
    }
  }
  console.log(`PERF ${size.name} held key, readout shown: ${JSON.stringify(results.with)}`)
  console.log(`PERF ${size.name} held key, no readout:   ${JSON.stringify(results.without)}`)
  const avg = (rs, k) => +(rs.reduce((t, r) => t + r.perStepMs[k], 0) / rs.length).toFixed(3)
  for (const k of ['script', 'style', 'layout', 'task']) console.log(`PERF ${size.name} per step, ${k}: ${avg(results.with, k)} ms with, ${avg(results.without, k)} ms without, +${(avg(results.with, k) - avg(results.without, k)).toFixed(3)} ms`)
}
await browser.close()
console.log(fails.length ? `${fails.length} failure(s)` : 'all good')
process.exit(fails.length ? 1 : 0)
