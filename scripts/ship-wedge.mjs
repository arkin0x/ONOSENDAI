/**
 * ship-wedge.mjs: a ship flown into a tight place under rock (scripts/ship-view-tight.mjs's own way there), and every way
 * a person has out of it, by the controls on a phone's screen: back thrust, turning round and flying, JUMP, DOWN,
 * sliding left and right, getting out on foot by its slot, getting in again, and taking it off the bar into the bag.
 *
 * Each tight place is copied cell by cell where it was met, with where the ship stood in its cell, and set up again round
 * the ship before each try, so every try starts from the very same wedge. Before that the first way out is tried in the
 * real ground, untouched. The rock is also read cell by cell for whether there is any way out at all for a body one cell
 * wide, which is what a ship is to the walls.
 *
 * FAIL: no flying way out of a place that has one, or getting out of the ship refused.
 * Every host but this machine is refused, every socket answered here, a throwaway identity, LOCAL.
 *
 * FLYOUT=1 instead flies out of each place as a person would, in the real ground, untouched: the nose levelled and turned
 * square with the LOOK ball, then JUMP, DOWN, the side push, back thrust or a notch of throttle, whichever way is open,
 * by a finger on each control, until the ship is under open sky; then its slot tapped where it had been stuck.
 *
 * AT='x,y,z,fx,fy,fz;...' (the last five digits of a cell, and where in it) starts from those cells: the rock 28 cells
 * round each is read from the real ground, set up round the ship, and flown out of the same way, each control held until
 * the ship stops, as a person holds it.
 *
 *   node scripts/ship-wedge.mjs http://localhost:5400/ <out dir>     SHIP=skiff|sailfin  PLACE=1  SPOTS=3
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/', OUT = process.argv[3] ?? 'ship-wedge'
const SHIP = process.env.SHIP ?? 'skiff', PLACE = Number(process.env.PLACE ?? 1), SPOTS = Number(process.env.SPOTS ?? 3)
/** How far round the ship the rock is copied, and how far away counts as out of the wedge, in cells. */
const R = 12, CLEAR = 4
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0

async function open(place) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }) })
  const page = await ctx.newPage(); page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  // The same made-up identity for the same place, so a place can be gone back to: it is nobody's.
  const sk = new Uint8Array(32).fill(16 + place), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`); await page.waitForTimeout(12000); await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  })
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
  return { ctx, page }
}
/** Ground from its generator, one chunk below you. */
const lay = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane)
  for (let dy = 1; dy <= 2; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane }); s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }) }
  s.version++; await t.syncTerrain()
  for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 1000)); if (i > 3 && t.terrainSession.building.size === 0) break }
})

const face = (page, v) => page.evaluate(async ([x, y, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y, z }), v)
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 90000 }).catch((e) => console.log(`no picture ${name}: ${e.message.split('\n')[0]}`))
/** The ship as it is: its cell, where in it, its speed, whether seated. */
const where = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/walkFluid.ts'), s = await import('/src/store/useShip.ts'), fl = (await import('/src/lib/ships/flight.ts')).shipFlight, st = w.fluidState(), h = t.headNow(), { forward: f, right: r } = w.walkLookDirection()
  return { at: [h.x, h.y, h.z].map(String), frac: [st.frac.x, st.frac.y, st.frac.z], speed: fl.speed, seated: s.useShip.getState().seated?.id ?? null, step: s.useShip.getState().step, look: [f.x, f.y, f.z], right: [r.x, r.y, r.z], held: [...st.held.keys()] }
})
const gone = (a, b) => Math.hypot(...[0, 1, 2].map((i) => Number(BigInt(b.at[i]) - BigInt(a.at[i])) + b.frac[i] - a.frac[i]))
const way = (a, b) => [0, 1, 2].map((i) => Math.round((Number(BigInt(b.at[i]) - BigInt(a.at[i])) + b.frac[i] - a.frac[i]) * 10) / 10)
/** The rock round the ship, and the ways out of it for a body one cell wide. */
const copy = (page) => page.evaluate(async (R) => {
  const t = await import('/src/store/useTerrain.ts'), { cellReaders } = await import('/src/scene/TerrainLayer.tsx'), { fluidState } = await import('/src/store/walkFluid.ts')
  const s = t.terrainSession, h = t.offsetOf(s, t.headNow()), { blockAt, solid } = cellReaders(s), st = fluidState(), ids = []
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) { const b = blockAt(h[0] + x, h[1] + y, h[2] + z); ids.push(solid(h[0] + x, h[1] + y, h[2] + z) ? (b > 0 ? b : 1) : 0) }
  const i = (x, y, z) => ((x + R) * (2 * R + 1) + y + R) * (2 * R + 1) + z + R, open = (x, y, z) => ids[i(x, y, z)] === 0
  const D = [['+x', 1, 0, 0], ['-x', -1, 0, 0], ['+y', 0, 1, 0], ['-y', 0, -1, 0], ['+z', 0, 0, 1], ['-z', 0, 0, -1]]
  const from = new Map([[`0,0,0`, null]]), q = [[0, 0, 0]]; let out = null
  while (q.length && !out) { const [x, y, z] = q.shift(); if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === R) { out = [x, y, z]; break } for (const [n, a, b, c] of D) { const p = [x + a, y + b, z + c], k = p.join(); if (Math.max(...p.map(Math.abs)) <= R && !from.has(k) && open(...p)) { from.set(k, [x, y, z, n]); q.push(p) } } }
  const path = []; for (let k = out?.join(); k && from.get(k); k = from.get(k).slice(0, 3).join()) path.unshift(from.get(k)[3])
  return { ids, frac: { ...st.frac }, walls: D.filter(([, a, b, c]) => !open(a, b, c)).map((d) => d[0]), openWays: D.filter(([, a, b, c]) => open(a, b, c)).map((d) => d[0]), inRock: !open(0, 0, 0), wayOut: out ? path.join(' ') : null }
}, R)
/** That rock round the ship again, wherever it is now, and nothing else, the ship standing in its cell as it stood. */
const again = (page, spot, r = R) => page.evaluate(async ([R, spot]) => {
  const t = await import('/src/store/useTerrain.ts'), { fluidState } = await import('/src/store/walkFluid.ts'), sh = await import('/src/store/useShip.ts')
  sh.allStop(); for (const slot of t.terrainSession.world.slots) t.terrainSession.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
  t.terrainSession.version++; await new Promise((r) => setTimeout(r, 1500))
  const s = t.terrainSession, h = t.offsetOf(s, t.headNow()), st = fluidState(); let n = 0, missed = 0
  let i = 0; for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) { const b = spot.ids[i++]; if (b === 0) continue; if (s.world.setCs(h[0] + x, h[1] + y, h[2] + z, b)) n++; else missed++ }
  s.version++; st.frac = { ...spot.frac }; st.glide = { x: 0, y: 0, z: 0 }; st.v = { x: 0, y: 0, z: 0 }; st.held.clear(); st.open.clear()
  return { n, missed }
}, [r, spot])

const { ctx, page } = await open(PLACE)
const cdp = await ctx.newCDPSession(page)
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 })) })
const middle = (sel, text) => page.evaluate(([sel, text]) => { const e = [...document.querySelectorAll(sel)].filter((b) => (!text || new RegExp(text).test(b.textContent ?? '')) && b.getBoundingClientRect().width > 0).pop(); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }, [sel, text])
/** A finger down at a control, moved by `d`, kept there for `ms`, and up. False when the control is not there. */
async function press(sel, text, ms, d = null) {
  const at = await middle(sel, text); if (!at) { bad++; console.log(`FAIL no control ${sel} ${text ?? ''}`); return false }
  await touch('touchStart', [at])
  if (d) for (let i = 1; i <= 4; i++) { await touch('touchMove', [[at[0] + (d[0] * i) / 4, at[1] + (d[1] * i) / 4]]); await page.waitForTimeout(60) }
  await page.waitForTimeout(ms); await touch('touchEnd', []); return true
}
/** Turned round by the LOOK ball, a finger's drag at a time. */
async function turnRound() {
  const a = (await where(page)).look, flat = (v) => Math.atan2(v[0], v[2])
  let turned = 0, last = flat(a)
  for (let i = 0; i < 14 && Math.abs(turned) < 2.8; i++) { await press('.walklook', null, 150, [60, 0]); await page.waitForTimeout(500); const n = flat((await where(page)).look); turned += Math.atan2(Math.sin(n - last), Math.cos(n - last)); last = n }
  return Math.round((turned * 180) / Math.PI)
}
/** The way from where the ship is to open sky, a cell at a time in the real ground, and the first straight leg of it. */
const lead = (page) => page.evaluate(async () => {
  const R = 20, t = await import('/src/store/useTerrain.ts'), { cellReaders } = await import('/src/scene/TerrainLayer.tsx'), s = t.terrainSession, h = t.offsetOf(s, t.headNow()), { solid } = cellReaders(s)
  const kept = new Map(), shut = (x, y, z) => { const k = `${x},${y},${z}`; let v = kept.get(k); if (v === undefined) kept.set(k, v = !!solid(h[0] + x, h[1] + y, h[2] + z)); return v }
  const sky = (x, y, z) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let k = 0; k <= 14; k++) if (shut(x + dx, y + k, z + dz)) return false; return true }
  const D = [['+y', 0, 1, 0], ['+x', 1, 0, 0], ['-x', -1, 0, 0], ['+z', 0, 0, 1], ['-z', 0, 0, -1], ['-y', 0, -1, 0]], walls = D.filter(([, a, b, c]) => shut(a, b, c)).map((d) => d[0])
  const from = new Map([['0,0,0', null]]), q = [[0, 0, 0]]; let end = null
  for (let i = 0; i < q.length; i++) { const [x, y, z] = q[i]; if (sky(x, y, z)) { end = [x, y, z]; break } for (const [n, a, b, c] of D) { const p = [x + a, y + b, z + c], k = p.join(); if (Math.max(...p.map(Math.abs)) <= R && !from.has(k) && !shut(...p)) { from.set(k, [x, y, z, n]); q.push(p) } } }
  if (!end) return { way: null, walls }
  const way = []; for (let k = end.join(); from.get(k); k = from.get(k).slice(0, 3).join()) way.unshift(from.get(k)[3])
  let n = 0; while (n < way.length && way[n] === way[0]) n++
  return { way: way.join(' '), length: way.length, dir: way[0] ?? null, n, walls }
})
const FAR = 28
/** The rock FAR cells round a cell of the real ground, named by its last five digits, read from here. */
const read = (page, c) => page.evaluate(async ([R, c]) => {
  const t = await import('/src/store/useTerrain.ts'), { cellReaders } = await import('/src/scene/TerrainLayer.tsx'), s = t.terrainSession, now = t.headNow(), { blockAt, solid } = cellReaders(s)
  const near = (v, l) => { const M = 100000n, b = BigInt(v) - (BigInt(v) % M) + BigInt(l); return [b - M, b, b + M].reduce((p, q) => { const d = (k) => (k > BigInt(v) ? k - BigInt(v) : BigInt(v) - k); return d(q) < d(p) ? q : p }) }
  const h = t.offsetOf(s, { ...now, x: near(now.x, c[0]), y: near(now.y, c[1]), z: near(now.z, c[2]) }), ids = []
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) { const b = blockAt(h[0] + x, h[1] + y, h[2] + z); ids.push(solid(h[0] + x, h[1] + y, h[2] + z) ? (b > 0 ? b : 1) : 0) }
  return { ids, frac: { x: c[3], y: c[4], z: c[5] }, away: h.map((v, i) => v - t.offsetOf(s, now)[i]) }
}, [FAR, c])
/**
 * The way out by holds: each one goes on till the rock stops it, from the cell `at` in the rock read. Found: open sky
 * passed on the way (nothing over it nor beside that for 14 cells, all of it inside the rock that was read).
 */
function holds(spot, at) {
  const W = 2 * FAR + 1, ins = (...p) => Math.max(...p.map(Math.abs)) <= FAR, shut = (x, y, z) => !ins(x, y, z) || spot.ids[((x + FAR) * W + y + FAR) * W + z + FAR] !== 0
  const sky = (x, y, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let k = 0; k <= 14; k++) if (shut(x + a, y + k, z + b)) return false; return true }
  const D = [['+y', 0, 1, 0], ['+x', 1, 0, 0], ['-x', -1, 0, 0], ['+z', 0, 0, 1], ['-z', 0, 0, -1], ['-y', 0, -1, 0]], walls = D.filter(([, a, b, c]) => shut(at[0] + a, at[1] + b, at[2] + c)).map((d) => d[0])
  if (sky(...at)) return { way: [], walls }
  const seen = new Map([[at.join(), null]]), q = [at], back = (k, last) => { const w = [last]; for (; seen.get(k); k = seen.get(k)[0]) w.unshift(seen.get(k)[1]); return w }
  for (let i = 0; i < q.length; i++) for (const [n, a, b, c] of D) { let p = q[i], g = 0; while (!shut(p[0] + a, p[1] + b, p[2] + c)) { p = [p[0] + a, p[1] + b, p[2] + c]; g++; if (sky(...p)) return { way: back(q[i].join(), [n, g]), walls } } if (g && !seen.has(p.join())) { seen.set(p.join(), [q[i].join(), [n, g]]); q.push(p) } }
  return { way: null, walls }
}
/** The nose levelled and square to the ground's grid by drags on the LOOK ball. */
async function square() {
  const angles = (l) => ({ yaw: Math.atan2(l[0], l[2]), pitch: Math.asin(Math.max(-1, Math.min(1, l[1]))) })
  // How far a pixel turns is learnt from the turns themselves, its sign too.
  let ky = null, kp = null, a = angles((await where(page)).look); const Q = Math.PI / 2, off = (y) => y - Math.round(y / Q) * Q
  for (let i = 0; i < 16; i++) {
    const ey = off(a.yaw), ep = a.pitch; if (Math.abs(ey) < 0.12 && Math.abs(ep) < 0.12) return true
    const px = (e, k) => (Math.abs(e) < 0.06 ? 0 : k === null ? 24 : Math.max(-55, Math.min(55, -e / k)))
    const dx = Math.abs(ep) > 1.2 ? 0 : px(ey, ky), dy = px(ep, kp)
    await press('.walklook', null, 100, [dx, dy]); await page.waitForTimeout(700)
    const b = angles((await where(page)).look), ty = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)), tp = b.pitch - a.pitch
    if (Math.abs(dx) > 5 && Math.abs(ty) > 0.01) ky = ty / dx
    if (Math.abs(dy) > 5 && Math.abs(tp) > 0.01) kp = tp / dy
    a = b
  }
  return false
}
/** A finger held at a control, `d` from where it landed, until the ship has gone `cells` along the way asked, or 9 s. */
async function holdFor(sel, text, d, i, dir, cells) {
  const at = await middle(sel, text); if (!at) { bad++; console.log(`FAIL no control ${sel} ${text ?? ''}`); return 0 }
  const a = await where(page), far = async () => { const b = await where(page); return dir * (Number(BigInt(b.at[i]) - BigInt(a.at[i])) + b.frac[i] - a.frac[i]) }
  await touch('touchStart', [at]); if (d) for (let k = 1; k <= 3; k++) await touch('touchMove', [[at[0] + (d[0] * k) / 3, at[1] + (d[1] * k) / 3]])
  const t0 = Date.now(); let g = 0, top = 0, since = t0; while (Date.now() - t0 < 9000) { await page.waitForTimeout(150); g = await far(); if (g >= cells) break; if (g > top + 0.05) { top = g; since = Date.now() } else if (Date.now() - since > 4000) break }
  // A notch of throttle is taken off by the same finger before it lifts.
  if (d) for (let k = 2; k >= 0; k--) await touch('touchMove', [[at[0] + (d[0] * k) / 3, at[1] + (d[1] * k) / 3]])
  await page.waitForTimeout(120); await touch('touchEnd', []); await page.waitForTimeout(700); return g
}
/** The control that pushes along axis `i` toward `dir` with the nose level and square. */
async function control(i, dir) {
  const { look: f, right } = await where(page)
  return i === 1 ? (dir > 0 ? ['JUMP', 'button', 'JUMP', null] : ['DOWN', 'button', 'DOWN', null])
    : Math.abs(f[i]) > 0.7 ? (f[i] * dir > 0 ? ['a notch of throttle', '.ship-throttle', null, [0, -32]] : ['back thrust', '.ship-throttle', null, [0, 60]])
      : [right[i] * dir > 0 ? 'side push right' : 'side push left', '.ship-throttle', null, [right[i] * dir > 0 ? 60 : -60, 0]]
}
/** Out to open sky from the middle of the rock read, by holds. */
async function holdOut(spot, start) {
  if (!(await square())) console.log('    (the nose would not come square)')
  const o = await where(page); console.log(`    nose level and square: moved ${JSON.stringify(way(start, o))} meanwhile`)
  for (let leg = 1; leg <= 25; leg++) {
    const at = [0, 1, 2].map((i) => Number(BigInt((leg === 1 ? o : start.now).at[i]) - BigInt(start.at[i]))), l = holds(spot, at)
    if (l.way === null) { console.log(`    no way out by holds from ${at}, walls ${l.walls.join(' ')}`); return false }
    if (!l.way.length) { console.log(`    under open sky after ${leg - 1} holds`); return true }
    const [n, g] = l.way[0], i = 'xyz'.indexOf(n[1]), dir = n[0] === '+' ? 1 : -1, how = await control(i, dir)
    const went = await holdFor(how[1], how[2], how[3], i, dir, l.way.length === 1 ? g : g + 0.15); start.now = await where(page)
    console.log(`    hold ${leg}: ${how[0]}, ${n} ${g} cells: went ${went.toFixed(1)}; walls had been ${l.walls.join(' ') || 'none'}, ${l.way.length} holds were left`)
  }
  return false
}
/** Out to open sky by hand. */
async function flyOut() {
  if (!(await square())) console.log('    (the nose would not come square)')
  const used = {}
  for (let leg = 1; leg <= 40; leg++) {
    const l = await lead(page); if (l.way === null) { console.log(`    no way out within 20 cells, walls ${l.walls.join(' ')}`); return false }
    if (!l.length) { console.log(`    under open sky after ${leg - 1} legs: ${JSON.stringify(used)}`); return true }
    const i = 'xyz'.indexOf(l.dir[1]), dir = l.dir[0] === '+' ? 1 : -1, { look: f, right } = await where(page)
    const how = i === 1 ? (dir > 0 ? ['JUMP', 'button', 'JUMP', null] : ['DOWN', 'button', 'DOWN', null])
      : Math.abs(f[i]) > 0.7 ? (f[i] * dir > 0 ? ['a notch of throttle', '.ship-throttle', null, [0, -32]] : ['back thrust', '.ship-throttle', null, [0, 60]])
        : [right[i] * dir > 0 ? 'side push right' : 'side push left', '.ship-throttle', null, [right[i] * dir > 0 ? 60 : -60, 0]]
    const g = await holdFor(how[1], how[2], how[3], i, dir, l.n - 0.2); used[how[0]] = (used[how[0]] ?? 0) + 1
    console.log(`    leg ${leg}: ${l.dir} ${l.n} by ${how[0]}: went ${g.toFixed(1)}; ${l.length} cells were left, walls ${l.walls.join(' ') || 'none'}`)
  }
  return false
}
const TRIES = [
  ['back thrust', () => press('.ship-throttle', null, 7000, [0, 60])],
  ['turned round by LOOK, a notch of throttle', async () => { const deg = await turnRound(); console.log(`    turned ${deg} degrees`); await press('.ship-throttle', null, 200, [0, -32]); await page.waitForTimeout(7000); await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop()) }],
  ['JUMP held', () => press('button', 'JUMP', 6000)],
  ['DOWN held', () => press('button', 'DOWN', 6000)],
  ['slid left', () => press('.ship-throttle', null, 6000, [-60, 0])],
  ['slid right', () => press('.ship-throttle', null, 6000, [60, 0])],
]
const slot = () => page.evaluate(async (id) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, item = (await import('/src/lib/ships/shipDef.ts')).shipKind(id).itemId, i = t.getState().inventory.hotbar.indexOf(item); const e = document.querySelectorAll('.terrain-hotbar .terrain-slot')[i]; if (i < 0 || !e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }, SHIP)
const menuUp = () => page.evaluate(async () => { const m = (await import('/src/terrain/Hotbar.tsx')).useSlotMenu, up = m.getState().open !== null; m.setState({ open: null, moving: null }); return up })
/**
 * A tap on the ship's slot, finger down and up sent together: this machine's frames are longer than the long press, and
 * a finger waited on between them opened the slot's menu instead. When it does so all the same, the tap is given again,
 * and after three of those the slot is pressed by what its button calls (said in the log).
 */
const tapSlot = async () => {
  for (let i = 0; i < 3; i++) {
    const at = await slot(); if (!at) return false
    await Promise.all([touch('touchStart', [at]), touch('touchEnd', [])]); await page.waitForTimeout(3500)
    if (!(await menuUp())) return true
  }
  console.log('  (the tap was taken for a long press three times: pressed by its handler)')
  await page.evaluate(async (id) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, item = (await import('/src/lib/ships/shipDef.ts')).shipKind(id).itemId; (await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(item)) }, SHIP); await page.waitForTimeout(3500); return true
}
const holdSlot = async (ms) => { const at = await slot(); if (!at) return; await touch('touchStart', [at]); await page.waitForTimeout(ms); await touch('touchEnd', []); await page.waitForTimeout(2500) }

try {
  await lay(page)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() }); await page.waitForTimeout(1500)
  await tapSlot(); if ((await where(page)).seated !== SHIP) await tapSlot()
  if ((await where(page)).seated !== SHIP) throw new Error('not seated by a tap on its slot')
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await page.waitForTimeout(4000)
  const spots = []
  if (process.env.AT) {
    const places = []; for (const c of process.env.AT.split(';')) { const v = c.split(',').map(Number); places.push({ v, spot: await read(page, v) }) }
    for (const [k, { v, spot }] of places.entries()) {
      const put = await again(page, spot, FAR), start = await where(page), l = holds(spot, [0, 0, 0])
      console.log(`\nPLACE ${k + 1}: ${v}, ${JSON.stringify(spot.away)} from where it was read, ${put.n} cells of rock${put.missed ? `, ${put.missed} NOT SET` : ''}, walls ${l.walls.join(' ')}, way out by holds ${l.way ? l.way.map(([n, g]) => `${n} ${g}`).join(', ') : 'NONE'}`)
      await face(page, [0.1, 1, 0.1]); await page.waitForTimeout(1500); await shot(page, `at-${k + 1}`)
      await tapSlot(); const foot = await where(page); await tapSlot(); const back = await where(page), left = !foot.seated && !!back.seated; if (!left) bad++
      console.log(`${left ? 'ok  ' : 'FAIL'} its slot tapped there: out ${!foot.seated}, in again ${!!back.seated}, moved ${JSON.stringify(way(start, back))}`)
      const ok = await holdOut(spot, start); if (!ok) bad++
      console.log(`${ok ? 'ok  ' : 'FAIL'} flown out by hand: ${JSON.stringify(way(start, await where(page)))} cells from where it was stuck`); await shot(page, `at-${k + 1}-end`)
      if (!(await where(page)).seated) throw new Error('no longer in the ship')
    }
    throw new Error('done')
  }
  if (process.env.FLYOUT === '1') {
    let n = 0
    for (const v of [[0.8, -0.5, -0.3], [-0.2, -1, -0.2], [-0.8, -0.4, 0.4], [0.56, -0.55, 0.83]]) {
      if (n >= SPOTS) break
      const stick = async (v, step) => { await face(page, v); await page.evaluate(async (k) => (await import('/src/store/useShip.ts')).setThrottle(k), step); let was = await where(page); for (let i = 0; i < 30; i++) { await page.waitForTimeout(1500); const now = await where(page); if (i > 1 && gone(was, now) < 0.2) break; was = now } await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop()); await page.waitForTimeout(1500) }
      if (n === 0) for (const w of [[0.56, -0.55, 0.83], [0, -1, 0.15]]) await stick(w, 2)
      await stick(v, 2); if (n === 0) await stick([0.1, 1, 0.1], 1)
      n++; const at = await where(page), l = await lead(page); console.log(`\nPLACE ${n}${n === 1 ? ' (under the overhang)' : ''}: at ${at.at.map((k) => k.slice(-5))}, in its cell ${at.frac.map((k) => k.toFixed(2))}, walls ${l.walls.join(' ')}, way out ${l.way ?? 'NONE WITHIN 20'}`)
      await shot(page, `out-${n}-stuck`)
      await tapSlot(); const foot = await where(page); await tapSlot(); const back = await where(page), left = !foot.seated && !!back.seated; if (!left) bad++
      console.log(`${left ? 'ok  ' : 'FAIL'} its slot tapped there: out ${!foot.seated}, in again ${!!back.seated}`)
      const ok = await flyOut(); if (!ok) bad++
      const end = await where(page); console.log(`${ok ? 'ok  ' : 'FAIL'} flown out by hand: ${JSON.stringify(way(at, end))} cells from where it was stuck`); await shot(page, `out-${n}-end`)
    }
    throw new Error('done')
  }
  for (const v of [[0.56, -0.55, 0.83], [0, -1, 0.15], [0.8, -0.5, -0.3], [-0.2, -1, -0.2], [-0.8, -0.4, 0.4], [0.1, -1, 0.1], [0, -0.5, -1], [0.9, -0.3, 0]]) {
    await face(page, v); await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(2))
    let was = await where(page)
    for (let i = 0; i < 40; i++) { await page.waitForTimeout(1500); const now = await where(page); if (i > 1 && gone(was, now) < 0.2) break; was = now }
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop()); await page.waitForTimeout(1500)
    const spot = await copy(page), at = await where(page)
    console.log(`flown ${JSON.stringify(v)}: at ${at.at.map((n) => n.slice(-5))} in its cell ${at.frac.map((n) => n.toFixed(2))}, walls ${spot.walls.join(' ') || 'none'}, open ${spot.openWays.join(' ') || 'none'}, way out ${spot.wayOut ?? 'NONE'}`)
    if (spot.walls.length >= 3 && spots.length < SPOTS) {
      spots.push({ spot, look: at.look, v }); await shot(page, `spot-${spots.length}`)
      if (spots.length === 1) {
        // The failed way of the run before: straight up, in the real ground.
        await face(page, [0.1, 1, 0.1]); await page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1)); await page.waitForTimeout(12000); await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop()); await page.waitForTimeout(1500)
        const up = await where(page), there = await copy(page); console.log(`  straight up in the real ground: moved ${JSON.stringify(way(at, up))}, now walls ${there.walls.join(' ') || 'none'}, open ${there.openWays.join(' ') || 'none'}, way out ${there.wayOut ?? 'NONE'}`)
        await press('.ship-throttle', null, 7000, [0, 60]); await page.waitForTimeout(1500); console.log(`  then back thrust in the real ground: moved ${JSON.stringify(way(up, await where(page)))}`)
      }
    }
    if (spots.length >= SPOTS) break
  }
  if (!spots.length) { bad++; console.log('FAIL no wedge met') }
  for (const [n, { spot, look }] of spots.entries()) {
    console.log(`\nSPOT ${n + 1}: walls ${spot.walls.join(' ')}, open ${spot.openWays.join(' ') || 'none'}, way out ${spot.wayOut ?? 'NONE'}`)
    const ways = []
    for (const [name, act] of TRIES) {
      const put = await again(page, spot); await face(page, look); await page.waitForTimeout(1500)
      const a = await where(page); await act(); await page.waitForTimeout(1200)
      const b = await where(page), d = gone(a, b); if (d >= CLEAR) ways.push(name)
      console.log(`  ${d >= CLEAR ? 'OUT  ' : d > 1 ? 'moved' : 'held '} ${name}: ${d.toFixed(1)} cells, ${JSON.stringify(way(a, b))}${b.seated ? '' : ' NOT SEATED'}${put.missed ? ` (${put.missed} cells not set)` : ''} held faces ${b.held.join(' ')}`)
    }
    if (!ways.length && spot.wayOut) { bad++; console.log(`FAIL spot ${n + 1}: no single control flew it out`) } else console.log(`ok   spot ${n + 1}: out by ${ways.join(', ') || 'nothing, and there is no way out'}`)
    await again(page, spot); await page.waitForTimeout(1500)
    const a = await where(page); await tapSlot(); const out = await where(page); await shot(page, `spot-${n + 1}-on-foot`)
    await tapSlot(); const back = await where(page); await tapSlot(); const out2 = await where(page)
    const good = !!a.seated && !out.seated && !!back.seated && !out2.seated; if (!good) bad++
    console.log(`${good ? 'ok  ' : 'FAIL'} its slot tapped: out ${!out.seated}, in again ${!!back.seated}, out ${!out2.seated}`)
    if (n < spots.length - 1) { await tapSlot(); if (!(await where(page)).seated) throw new Error('could not sit down again'); await page.evaluate(async () => { if (!(await import('/src/store/followView.ts')).following()) (await import('/src/store/viewToggle.ts')).pressView() }); await page.waitForTimeout(2500) }
  }
  // Into the bag: its slot held for the menu, and the menu's take off.
  await holdSlot(900); await shot(page, 'slot-menu')
  const took = await press('.slotmenu__btn[title^="Take it off"]', null, 60); await page.waitForTimeout(1500)
  const left = await page.evaluate(async (id) => { const inv = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory, k = (await import('/src/lib/ships/shipDef.ts')).shipKind(id); return { onBar: inv.hotbar.includes(k.itemId), yours: (await import('/src/lib/terrain/terrainDb.ts')).ownsShip(inv, id), seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null } }, SHIP)
  const bag = took && !left.onBar && left.yours && !left.seated; if (!bag) bad++
  console.log(`${bag ? 'ok  ' : 'FAIL'} into the bag by its slot's menu: ${JSON.stringify(left)}`)
  writeFileSync(`${OUT}/spots.json`, JSON.stringify(spots))
} catch (e) { if (e.message !== 'done') { bad++; console.log(`FAIL ${e.message.split('\n')[0]}`); await shot(page, 'failed') } } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all ok')
process.exit(bad ? 1 : 0)
