/**
 * spectate-ceiling-shots.mjs: the one you spectate, upside down on a Mossweave ceiling under their Aurora, seen from
 * far away (owner, 2027-01-01: a spectator 19,900 AU off saw him upright, his head in the ceiling, and no Aurora).
 * Two throwaway keys, two browser contexts, both LIVE, one relay here that answers every socket: nothing reaches a
 * real one.
 *
 * The walker builds a rock floor and a Mossweave ceiling over it in TERRAIN, places an Aurora, jumps into the ceiling
 * and walks a few steps on it, upside down. The spectator stands 2^30 gibsons away and spectates them. Checked:
 *
 * - the spectator's sky is the walker's Aurora, theirs (seen), and its dome is drawn;
 * - the spectator listens in the walker's room, and sends no live message into it;
 * - the avatar the spectator draws hangs from the ceiling: its top toward cyberspace down.
 *
 * Pictures of both pages at 412x915 and 1440x900.
 *
 *   node scripts/spectate-ceiling-shots.mjs http://localhost:5317 /path/to/out
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, matchFilter, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const url = (process.argv[2] ?? 'http://localhost:5317').replace(/\/$/, '')
const out = process.argv[3] ?? '/tmp/spectate-ceiling'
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
const sky = (d) => d.page.evaluate(async () => { const a = (await import('/src/store/useAuroras.ts')).useAuroras.getState(); return { sky: a.sky, seen: a.seen, room: a.room?.lookupId ?? null, standing: a.standing.length } })

const r = relay()
const size = { width: 412, height: 915 }
const walker = await device('walker', r, size), spectator = await device('spectator', r, size)
const W = walker.page

// 1. The walker: TERRAIN, open air all round, a rock floor, a Mossweave ceiling four over it, and an Aurora in the room.
await W.evaluate(async () => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } }) })
for (let i = 0; i < 20; i++) {
  await W.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
  await sleep(4_000)
  if (await W.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
}
// The chunks round them developed (open ground, DECK-0009 §3.10a), so what they build is what everyone's field has there:
// air where they stand, not the ground beneath a spawn. Those out of reach are emptied on this page alone, as other scripts do.
const developed = await W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world, st = () => t.useTerrain.getState()
  const done = []
  for (let round = 0; round < 60; round++) {
    for (const slot of w.slots) if (!done.includes(slot.key) && t.developOffered(slot.key)) { await st().develop(slot.key); if (t.terrainSession.surveyedKeys.has(slot.key)) done.push(slot.key) }
    if (done.length >= 8) break
    await new Promise((r) => setTimeout(r, 500))
  }
  return { developed: done.length, slots: w.slots.length }
})
console.log('developed', JSON.stringify(developed))
const built = await W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world
  for (const slot of w.slots) { if (t.terrainSession.surveyedKeys.has(slot.key)) continue; const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
  t.terrainSession.version++
  const st = () => t.useTerrain.getState()
  st().carry(71, 600); st().carry(1, 1200)
  ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
  const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
  const blocks = []
  for (let z = -9; z <= 9; z++) for (let x = -9; x <= 9; x++) blocks.push([x, -1, z, 1])
  for (let z = -8; z <= 8; z++) for (let x = -8; x <= 8; x++) blocks.push([x, 4, z, 71])
  let n = 0
  for (const [x, y, z, id] of blocks) {
    if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
    st().selectSlot(st().inventory.hotbar.indexOf(id))
    if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
  }
  st().selectSlot(Math.max(0, st().inventory.hotbar.indexOf(1000)))
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true)
  ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false })
  return { n, of: blocks.length }
})
ok('the floor and the ceiling were built', built.n === built.of, built)
await sleep(3_000)
const aurora = await W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), a = await import('/src/store/useAuroras.ts')
  const s = t.terrainSession, [hx, hy, hz] = t.offsetOf(s, t.headNow()), o = s.world.origin
  const why = a.placeAurora({ x: o.x + BigInt(hx + 2), y: o.y + BigInt(hy - 1), z: o.z + BigInt(hz + 2) }, s.plane, t.headNow(), 1)
  if (why) return why
  for (let i = 0; i < 600 && a.useAuroras.getState().standing.length === 0; i++) await new Promise((r) => setTimeout(r, 100))
  return a.useAuroras.getState().standing.length ? 'standing' : 'never stood'
})
ok('the walker\'s Aurora stands', aurora === 'standing', aurora)

// 2. Up into the ceiling: a jump and it has them, upside down; then a few steps along it, so their chain stands there.
const own = () => W.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const up = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().axes().up
  return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, up: `${up.dir > 0 ? '+' : '-'}${up.axis}`, at: t.offsetOf(t.terrainSession, t.headNow()).map(Number) }
})
let st = await own()
for (let i = 0; i < 6 && !st.caught; i++) { await W.keyboard.press('Space'); st = (await until(async () => { const v = await own(); return v.caught ? v : null }, 6_000)) ?? (await own()) }
ok('the walker is caught by the ceiling, upside down', st.caught && st.up === '-y', st)
for (let i = 0; i < 2; i++) { await W.keyboard.down('KeyW'); await sleep(90); await W.keyboard.up('KeyW'); await sleep(400) }
await sleep(2_000)
st = await own()
ok('still on the ceiling after a few steps along it', st.caught && st.up === '-y', st)
// Their walk landed on the chain (store/useWalk.ts flushWalk), so its head is the cell under the ceiling.
const movesBefore = r.log.filter((e) => e.kind === 3333 && e.pubkey === walker.pk).length
const landed = await W.evaluate(async () => (await import('/src/store/useWalk.ts')).flushWalk(60_000))
const moves = await until(() => r.log.filter((e) => e.kind === 3333 && e.pubkey === walker.pk).length > movesBefore, 20_000)
ok('the walker\'s walk on the ceiling landed on the relay', landed && (!!moves || movesBefore > 0), { landed, before: movesBefore, now: r.log.filter((e) => e.kind === 3333 && e.pubkey === walker.pk).length })
// Their blocks go out once they have stood still a while (store/terrainShare.ts): the spectator's far field reads them.
const layer = await until(() => r.log.some((e) => e.kind === LAYER && e.who === 'walker'), 120_000)
ok('the walker\'s blocks are on the relay', !!layer)
const walkerSky = await sky(walker)
const head = await place(walker)
const room = await W.evaluate(async (p) => (await import('/src/lib/shardCrypto.ts')).regionKeyAt({ x: BigInt(p.x), y: BigInt(p.y), z: BigInt(p.z) }, 12, 14).lookupId, head)
console.log('walker', JSON.stringify({ sky: walkerSky, head, caught: st }))

// 3. The spectator: out of WALK, stood 2^30 gibsons away, and spectating the walker.
await spectator.page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).openFreeView() })
await until(async () => !(await place(spectator)).walking, 30_000)
await spectator.page.evaluate((p) => {
  const at = { x: BigInt(p.x) + (1n << 30n), y: BigInt(p.y), z: BigInt(p.z) - (1n << 30n) }
  window.__store.setState({ position: at, cursor: at, anchor: at, headPlane: p.plane, plane: p.plane, anchorPlane: p.plane, genesisId: window.__store.getState().genesisId ?? 'f'.repeat(64), scaleExp: 0 })
}, head)
await sleep(2_000)
const sentBefore = r.log.filter((e) => e.who === 'spectator' && e.kind === LIVE).length
await spectator.page.evaluate(async (pk) => { await (await import('/src/lib/spectator.ts')).spectate(pk) }, walker.pk)
const watching = await until(() => spectator.page.evaluate(() => window.__store.getState().spectate?.status ?? null), 30_000)
console.log('spectation', watching)

const seenSky = await until(async () => { const v = await sky(spectator); return v.sky ? v : null }, 60_000)
ok('the spectator\'s sky is the walker\'s Aurora, as the walker sees it', !!seenSky && seenSky.sky === walkerSky.sky && seenSky.seen === walker.pk, { walker: walkerSky, spectator: seenSky ?? (await sky(spectator)) })

const listens = await until(() => r.asked.some((q) => q.who === 'spectator' && q.filters.some((f) => f.kinds?.includes(LIVE) && f['#d']?.includes(room))), 60_000)
ok('the spectator listens in the walker\'s room', !!listens, { room: room.slice(0, 12) })

/** The avatar the spectator draws: its top in cyberspace terms (the render direction read back through the view's axes). */
const pose = () => spectator.page.evaluate(async () => {
  const { renderDirection } = await import('/src/lib/space.ts'), s = window.__store.getState(), axes = s.axes()
  const g = window.__scene?.getObjectByName('focus-avatar')
  if (!g) return null
  g.updateWorldMatrix(true, false)
  const q = g.getWorldQuaternion(g.quaternion.clone()), top = g.up.clone().set(0, 1, 0).applyQuaternion(q)
  const along = (axis) => { const d = renderDirection(axes, axis); return top.x * d[0] + top.y * d[1] + top.z * d[2] }
  const L = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[s.spectate?.pubkey ?? '']
  return { y: +along('y').toFixed(3), x: +along('x').toFixed(3), z: +along('z').toFixed(3), live: L ? { source: L.source, up: L.up } : null }
})
/** What the spectator reads under the walker's chain head: the last two moves, the up they give, and the blocks round the head. */
const reads = () => spectator.page.evaluate(async () => {
  const s = window.__store.getState(), chain = s.focusChain(), { spectatedUp, blocksNear } = await import('/src/scene/spectateSurface.ts')
  const to = chain[chain.length - 1], from = chain[chain.length - 2]
  if (!to) return null
  const near = blocksNear(to.position, to.plane), col = []
  for (let dy = -3; dy <= 3; dy++) col.push(near(0, dy, 0))
  const rel = from ? ['x', 'y', 'z'].map((k) => Number(to.position[k] - from.position[k])) : null
  return { links: chain.length, move: rel, up: spectatedUp([from && from.plane === to.plane ? from.position : to.position, to.position], to.plane), column: col }
})
let last = null
const hangs = await until(async () => { last = await pose(); return last && last.y < -0.95 ? last : null }, 60_000)
ok('the spectator draws the walker hanging from the ceiling: top toward cyberspace down', !!hangs, { pose: hangs ?? last, reads: await reads() })
await sleep(4_000)
const sentInRoom = r.log.filter((e) => e.who === 'spectator' && e.kind === LIVE && e.d === room).length
ok('the spectator sends nothing into the walker\'s room', sentInRoom === 0, { sentInRoom, spectatorLiveBefore: sentBefore, spectatorLiveNow: r.log.filter((e) => e.who === 'spectator' && e.kind === LIVE).length })

/** Whether the spectator's sky dome is drawn, and how bright its zenith is (scene/AuroraSky.tsx). */
const dome = () => spectator.page.evaluate(() => {
  let on = null
  window.__scene?.traverse((o) => { const u = o.material?.uniforms?.uZenith; if (u) on = { drawn: o.visible, zenith: +(u.value.r + u.value.g + u.value.b).toFixed(4) } })
  return on
})
const lit = await until(async () => { const d = await dome(); return d?.drawn && d.zenith > 0 ? d : null }, 20_000)
ok('the spectator sees the walker\'s Aurora sky over them', !!lit, lit ?? (await dome()))

// 4. Pictures: both pages, phone then desktop.
for (const [on, width, height] of [['phone', 412, 915], ['desktop', 1440, 900]]) {
  for (const d of [walker, spectator]) await d.page.setViewportSize({ width, height })
  await sleep(5_000)
  await W.screenshot({ path: `${out}/walker-${on}.png` })
  await spectator.page.screenshot({ path: `${out}/spectator-${on}.png` })
  console.log(on, 'pose', JSON.stringify(await pose()), 'sky', JSON.stringify(await sky(spectator)))
}

for (const d of [walker, spectator]) ok(`${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
await browser.close()
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
