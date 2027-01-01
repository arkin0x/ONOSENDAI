/**
 * spectate-ceiling-proof.mjs: the one you spectate, upside down on a Mossweave ceiling ten blocks over the floor, seen
 * from far away, beside a control of the same walker standing on the floor (coordinator, 2027-01-01: a four-block gap
 * with the Aurora's machine in it did not read unambiguously). Two throwaway keys, two browser contexts, both LIVE, one
 * relay here that answers every socket: nothing reaches a real one.
 *
 * The walker wears a real avatar shard, published as their kind 11333 as any avatar is (store/useAvatars.ts adopt), so
 * the spectator draws the shard, not the icosahedron: orange boots at its origin (its feet), a blue body, a cyan head
 * with a white visor on its front (-Z). The walker builds a rock floor, a Mossweave wall and a Mossweave ceiling ten
 * over the floor, with an Aurora out at a corner of the room, well away from where they stand, and all of it six to the
 * side of their spawn, whose mark (hexagon rings, a hollow cube, red bars) is not their avatar.
 *
 * 1. Control: the walker stands on the floor. The spectator, 2^30 gibsons off, spectates them.
 * 2. The walker walks into the wall, up it and onto the ceiling, and a few steps along it, upside down.
 *
 * In each, the spectator's picture is measured: where the head and the feet of the shard are on screen and in
 * cyberspace height, and how far the feet are from the floor and from the ceiling. Pictures of both pages, both
 * phases, at 412x915 and 1440x900.
 *
 *   node scripts/spectate-ceiling-proof.mjs http://localhost:5317 /path/to/out
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, matchFilter, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const url = (process.argv[2] ?? 'http://localhost:5317').replace(/\/$/, '')
const out = process.argv[3] ?? '/tmp/spectate-ceiling-proof'
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const LIVE = 23335
const LAYER = 33339
const EPHEMERAL = (k) => k >= 20_000 && k < 30_000
let bad = 0
const ok = (name, pass, detail = '') => { if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`) }
const until = async (what, ms = 90_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await what(); if (v) return v; await sleep(400) } return null }

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

/** One relay for both pages: keeps what is not ephemeral, hands every event to the subscriptions it matches, and writes down who sent and who asked what. */
function relay() {
  const store = [], subs = new Set(), log = [], asked = []
  const answer = (filters) => store.filter((e) => filters.some((f) => matchFilter(f, e))).sort((a, b) => b.created_at - a.created_at).slice(0, Math.min(500, ...filters.map((f) => f.limit ?? Infinity)))
  const serve = (ws, who) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    const mine = new Map()
    ws.onClose(() => { for (const s of mine.values()) subs.delete(s) })
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        const [, id, ...filters] = m
        asked.push({ who, filters })
        for (const ev of answer(filters)) ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
        if (mine.has(id)) subs.delete(mine.get(id))
        const s = { ws, id, filters }; mine.set(id, s); subs.add(s)
      } else if (m[0] === 'CLOSE') { subs.delete(mine.get(m[1])); mine.delete(m[1]) }
      else if (m[0] === 'EVENT') {
        const ev = m[1]
        log.push({ who, kind: ev.kind, pubkey: ev.pubkey, d: ev.tags.find((t) => t[0] === 'd')?.[1] ?? null })
        if (!EPHEMERAL(ev.kind) && !store.some((e) => e.id === ev.id)) store.push(ev)
        ws.send(JSON.stringify(['OK', ev.id, true, '']))
        for (const s of subs) if (s.filters.some((f) => matchFilter(f, ev))) s.ws.send(JSON.stringify(['EVENT', s.id, ev]))
      } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: store.filter((e) => m.slice(2).some((f) => matchFilter(f, e))).length }]))
    })
  }
  return { log, asked, serve }
}

async function device(name, r, size) {
  const sk = generateSecretKey(), pk = getPublicKey(sk), nsec = nip19.nsecEncode(sk)
  const ctx = await browser.newContext({ viewport: size, ...(size.width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
  await ctx.route((u) => !LOCAL.test(u.toString()), (x) => x.abort())
  await ctx.routeWebSocket(/.*/, (ws) => r.serve(ws, name))
  await ctx.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '1')
      localStorage.setItem('onosendai:tutorial', 'off')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [pk, nsec])
  const page = await ctx.newPage(), errors = []
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|WebGL|GPU|CORS|Failed to fetch/i.test(m.text())) errors.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) ok(`${name} page error`, false, e.message) })
  page.setDefaultTimeout(120_000)
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  await page.waitForFunction(() => window.__store && window.__walk, null, { timeout: 120_000 })
  await sleep(6_000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2_000 }).catch(() => {})
  return { name, pk, ctx, page, errors }
}

const place = (d) => d.page.evaluate(() => { const s = window.__store.getState(); return { x: String(s.position.x), y: String(s.position.y), z: String(s.position.z), plane: s.headPlane, genesis: s.genesisId, walking: s.walking } })

/** The test avatar: boxes [lo, hi, color], its origin at its feet, its top +Y, its front -Z (DECK-0003 §1.18); its eye just in front of the visor, so the walker's own view is not from inside its head. */
const AVATAR_BOXES = [
  [[-0.26, 0, -0.14], [-0.04, 0.16, 0.12], [1, 0.45, 0.05]],
  [[0.04, 0, -0.14], [0.26, 0.16, 0.12], [1, 0.45, 0.05]],
  [[-0.2, 0.16, -0.07], [0.2, 0.72, 0.07], [0.1, 0.15, 0.45]],
  [[-0.32, 0.72, -0.12], [0.32, 1.26, 0.12], [0.15, 0.35, 0.9]],
  [[-0.16, 1.3, -0.16], [0.16, 1.62, 0.16], [0.1, 0.95, 1]],
  [[-0.1, 1.42, -0.24], [0.1, 1.52, -0.16], [1, 1, 1]],
]
const HEAD_Y = 1.46, FEET_Y = 0.02

const r = relay()
const size = { width: 412, height: 915 }
const walker = await device('walker', r, size), spectator = await device('spectator', r, size)
const W = walker.page

// 0. The walker's avatar, adopted and published as anyone's is.
const adopted = await W.evaluate(async (boxes) => {
  const vertices = [], faces = []
  const vert = (x, y, z, c) => {
    const t = [x, y, z].map((v) => Math.round(v * 120)), p = t.map((v) => Math.floor(v / 120)), rem = t.map((v, n) => v - p[n] * 120)
    vertices.push(rem.some((v) => v !== 0) ? { p, t: rem, c } : { p, c })
  }
  for (const [lo, hi, c] of boxes) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vert(x, y, z, c)
    for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
  }
  const shard = { id: 'proof-walker', name: 'Proof Walker', unit: 0, extent: 8, mode: 'solid', vertices, faces, extra: { face: 'upright', eye: [0, 175, -40] }, up: false, spin: 0, updatedAt: Date.now() }
  const A = (await import('/src/store/useAvatars.ts')).useAvatars
  const done = await A.getState().adopt(shard)
  return { done, error: A.getState().adoptError }
}, AVATAR_BOXES)
ok('the walker wears the test avatar', adopted.done, adopted)

// 1. TERRAIN; the chunks in reach developed (open ground, so everyone's field has what they build), the rest emptied here.
await W.evaluate(async () => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } }) })
for (let i = 0; i < 20; i++) {
  await W.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
  await sleep(4_000)
  if (await W.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
}
const developed = await W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world, st = () => t.useTerrain.getState()
  const done = []
  for (let round = 0; round < 60; round++) {
    for (const slot of w.slots) if (!done.includes(slot.key) && t.developOffered(slot.key)) { await st().develop(slot.key); if (t.terrainSession.surveyedKeys.has(slot.key)) done.push(slot.key) }
    if (done.length >= 8) break
    await new Promise((r) => setTimeout(r, 500))
  }
  return done.length
})
ok('the chunks round the walker are developed', developed >= 8, developed)
const CEIL = 10
const built = await W.evaluate(async (CEIL) => {
  const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world
  for (const slot of w.slots) { if (t.terrainSession.surveyedKeys.has(slot.key)) continue; const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
  t.terrainSession.version++
  const st = () => t.useTerrain.getState()
  st().carry(71, 900); st().carry(1, 1200)
  ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
  const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
  const blocks = []
  // A rock floor; ahead (+z) a Mossweave wall up to a Mossweave ceiling CEIL over the floor's top: CEIL - 1 blocks of air between.
  // All of it six to the side (+x) of where they came into being, so their spawn's mark (scene/SpawnMarker.tsx) stands apart.
  for (let z = -8; z <= 8; z++) for (let x = -3; x <= 15; x++) blocks.push([x, -1, z, 1])
  for (let y = 0; y < CEIL; y++) for (let x = 3; x <= 9; x++) blocks.push([x, y, 5, 71])
  for (let z = -7; z <= 5; z++) for (let x = 3; x <= 9; x++) blocks.push([x, CEIL, z, 71])
  let n = 0
  for (const [x, y, z, id] of blocks) {
    if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
    st().selectSlot(st().inventory.hotbar.indexOf(id))
    if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
  }
  st().selectSlot(Math.max(0, st().inventory.hotbar.indexOf(1000)))
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true)
  ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false })
  ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  return { n, of: blocks.length, start: [hx, hy, hz] }
}, CEIL)
ok('the floor, the wall and the ceiling were built', built.n === built.of, built)
const START = built.start
await sleep(3_000)
// The Aurora out at a corner of the room, past the ceiling's side and six back: nowhere near where the walker stands.
const aurora = await W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), a = await import('/src/store/useAuroras.ts')
  const s = t.terrainSession, [hx, hy, hz] = t.offsetOf(s, t.headNow()), o = s.world.origin
  const why = a.placeAurora({ x: o.x + BigInt(hx + 14), y: o.y + BigInt(hy - 1), z: o.z + BigInt(hz - 6) }, s.plane, t.headNow(), 1)
  if (why) return why
  for (let i = 0; i < 600 && a.useAuroras.getState().standing.length === 0; i++) await new Promise((r) => setTimeout(r, 100))
  return a.useAuroras.getState().standing.length ? 'standing' : 'never stood'
})
ok('the walker\'s Aurora stands, out at a corner', aurora === 'standing', aurora)

const own = () => W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const up = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().axes().up
  return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, up: `${up.dir > 0 ? '+' : '-'}${up.axis}`, at: t.offsetOf(t.terrainSession, t.headNow()).map(Number) }
})
const rel = (st) => st.at.map((v, i) => v - START[i])
const land = async (label) => {
  const before = r.log.filter((e) => e.kind === 3333 && e.pubkey === walker.pk).length
  const landed = await W.evaluate(async () => (await import('/src/store/useWalk.ts')).flushWalk(60_000))
  const moved = await until(() => r.log.filter((e) => e.kind === 3333 && e.pubkey === walker.pk).length > before, 20_000)
  ok(`${label}: the walk landed`, landed && (!!moved || before > 0), { landed, before })
}
const press = async (key) => { await W.keyboard.down(key); await sleep(90); await W.keyboard.up(key); await sleep(320) }

/** What the spectator draws of the walker: the shard (not the icosahedron), its head and feet on screen and in cyberspace height. */
const measure = () => spectator.page.evaluate(async ([HEAD_Y, FEET_Y]) => {
  const { renderDirection } = await import('/src/lib/space.ts'), s = window.__store.getState(), axes = s.axes()
  const A = (await import('/src/store/useAvatars.ts')).useAvatars.getState()
  const g = window.__scene?.getObjectByName('focus-avatar'), cam = window.__camera
  if (!g || !cam) return null
  g.updateWorldMatrix(true, true)
  let mesh = null, lines = 0
  g.traverse((o) => { if (o.isMesh && o.visible && o.geometry?.attributes?.position?.count > 12) mesh = mesh ?? o; if (o.isLineSegments && o.visible) lines++ })
  const yDir = renderDirection(axes, 'y'), along = (v) => v.x * yDir[0] + v.y * yDir[1] + v.z * yDir[2]
  const W = window.innerWidth, H = window.innerHeight
  const px = (v) => { const p = v.clone().project(cam); return [Math.round((p.x + 1) / 2 * W), Math.round((1 - p.y) / 2 * H)] }
  const out = { worn: !!A.shards[s.spectate?.pubkey ?? ''], shard: !!mesh, markerLines: lines }
  if (mesh) {
    // The shard's own frame: its feet at y FEET_Y, its head at HEAD_Y, in payload units as the mesh holds them (scaled by the shard's unit).
    mesh.geometry.computeBoundingBox()
    const bb = mesh.geometry.boundingBox, k = (bb.max.y - bb.min.y) / 1.62
    const head = mesh.localToWorld(mesh.position.clone().set(0, bb.min.y + HEAD_Y * k, 0)), feet = mesh.localToWorld(mesh.position.clone().set(0, bb.min.y + FEET_Y * k, 0))
    // The chain head's cell: its floor and ceiling heights along cyberspace y, in render units, from the cell's centre.
    const { placeCentre } = await import('/src/lib/space.ts'), { alignedOrigin } = await import('/src/store/useCyberspace.ts')
    const chain = s.focusChain()
    if (!chain.length) return { ...out, chain: 0 }
    const at = chain[chain.length - 1].position
    const c = placeCentre(at, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes)
    const cy = c[0] * yDir[0] + c[1] * yDir[1] + c[2] * yDir[2]
    out.headAboveFeet = +(along(head) - along(feet)).toFixed(3)
    out.feetFromCellCentre = +(along(feet) - cy).toFixed(3)
    out.headPx = px(head); out.feetPx = px(feet)
    out.cellCentrePx = px(head.clone().set(c[0], c[1], c[2]))
    // The blocks the spectator's far field holds over and under that cell: which heights have a block, and what.
    const near = (await import('/src/scene/spectateSurface.ts')).blocksNear(at, chain[chain.length - 1].plane), solid = []
    for (let dy = -11; dy <= 11; dy++) { const id = near(0, dy, 0); if (id !== 0) solid.push([dy, id]) }
    out.blocksOverUnder = solid
  }
  return out
}, [HEAD_Y, FEET_Y])
const shotBoth = async (name) => {
  for (const [on, width, height] of [['phone', 412, 915], ['desktop', 1440, 900]]) {
    for (const d of [walker, spectator]) await d.page.setViewportSize({ width, height })
    await sleep(5_000)
    await W.screenshot({ path: `${out}/${name}-walker-${on}.png` })
    await spectator.page.screenshot({ path: `${out}/${name}-spectator-${on}.png` })
    console.log(`${name} ${on}: spectator sees ${JSON.stringify(await measure())}`)
  }
  for (const d of [walker, spectator]) await d.page.setViewportSize(size)
}

// 2. Control: two steps back from the wall, on the floor, upright (a chain of theirs to spectate, and to name their
// builder key, without which their blocks never go out). Landed, then spectated from 2^30 gibsons away.
let st = await own()
// Six to +x, under the middle of the ceiling: D or A, whichever the view makes +x (found by the first press).
let right = 'KeyD', wrong = 'KeyA'
for (let i = 0; i < 50 && rel(st)[0] !== 6; i++) {
  const was = rel(st)[0]
  await press(was < 6 ? right : wrong)
  st = await own()
  if (i === 0 && rel(st)[0] < was) { [right, wrong] = [wrong, right] }
}
await press('KeyS'); await press('KeyS')
await sleep(1_500)
st = await own()
ok('control: the walker stands on the floor, upright, under the ceiling and clear of their spawn', !st.caught && st.up === '+y' && rel(st)[1] === 0 && rel(st)[2] < 0 && rel(st)[0] >= 4 && rel(st)[0] <= 8, { ...st, rel: rel(st) })
await land('control')
const layer = await until(() => r.log.some((e) => e.kind === 33339 && e.who === 'walker'), 120_000)
ok('the walker\'s blocks are on the relay', !!layer)
const head0 = await place(walker)
await spectator.page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).openFreeView() })
await until(async () => !(await place(spectator)).walking, 30_000)
await spectator.page.evaluate((p) => {
  const at = { x: BigInt(p.x) + (1n << 30n), y: BigInt(p.y), z: BigInt(p.z) - (1n << 30n) }
  window.__store.setState({ position: at, cursor: at, anchor: at, headPlane: p.plane, plane: p.plane, anchorPlane: p.plane, genesisId: window.__store.getState().genesisId ?? 'f'.repeat(64), scaleExp: 0 })
}, head0)
await sleep(2_000)
await spectator.page.evaluate(async (pk) => { await (await import('/src/lib/spectator.ts')).spectate(pk) }, walker.pk)
let m = await until(async () => { const v = await measure(); return v?.shard && v.worn ? v : null }, 60_000)
ok('control: the spectator draws the walker\'s avatar shard, not the icosahedron', !!m, m ?? (await measure()))
m = await until(async () => { const v = await measure(); return v?.shard && v.headAboveFeet > 0.5 && v.feetFromCellCentre < -0.3 ? v : null }, 30_000)
ok('control: head above feet, feet on the floor', !!m && m.feetFromCellCentre < -0.3, m ?? (await measure()))
await shotBoth('1-floor')

// 3. Into the wall, up it and onto the ceiling; a few steps along it.
for (let i = 0; i < 60 && !st.caught; i++) { await press('KeyW'); st = await own() }
ok('the wall has the walker', st.caught && st.up === '-z', { ...st, rel: rel(st) })
for (let i = 0; i < 80 && st.up !== '-y'; i++) { await press('KeyW'); st = await own() }
ok('up the wall and onto the ceiling: upside down', st.caught && st.up === '-y' && rel(st)[1] >= CEIL - 2, { ...st, rel: rel(st) })
for (let i = 0; i < 4; i++) await press('KeyW')
await sleep(1_500)
st = await own()
ok('a few steps along the ceiling, away from the wall, still upside down', st.caught && st.up === '-y' && rel(st)[2] <= 3, { ...st, rel: rel(st) })
await land('ceiling')
m = await until(async () => { const v = await measure(); return v?.shard && v.headAboveFeet < -0.5 && v.feetFromCellCentre > 0.3 ? v : null }, 90_000)
ok('ceiling: the spectator draws head below feet, feet up on the ceiling', !!m && m.feetFromCellCentre > 0.3, m ?? (await measure()))
ok('ceiling: on screen too, the head is drawn under the feet', !!m && m.headPx[1] > m.feetPx[1], m)
await shotBoth('2-ceiling')

for (const d of [walker, spectator]) ok(`${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
await browser.close()
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
