/**
 * live-two-devices.mjs: live movement (store/liveState.ts) between two real
 * pages of the app. Two throwaway keys, two browser contexts, both LIVE, and
 * one relay here that answers every socket: nothing reaches a real one.
 *
 * | Case | What is checked |
 * |---|---|
 * | takes it | the walker holds W; the watcher stands near and draws them live, moving between their chain's moves; LOCAL ends it |
 * | refuses it | today's relay: one refused message from each, nothing after it, nobody drawn live, and the chain goes out the same |
 * | settings | the row in Settings at 390x844 and 1440x900, and the panel without it (hidden on the page) |
 *
 *   node scripts/live-two-devices.mjs http://localhost:5317 /path/to/out
 * ONLY=takes|refuses|settings runs one.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, matchFilter, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const url = (process.argv[2] ?? 'http://localhost:5317').replace(/\/$/, '')
const out = process.argv[3] ?? '/tmp/live-two-devices'
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const LIVE = 23335
const EPHEMERAL = (k) => k >= 20_000 && k < 30_000
let bad = 0
const ok = (name, pass, detail = '') => { if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`) }

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

function relay(takesIt) {
  const store = [], subs = new Set(), log = []
  const answer = (filters) => { const hit = store.filter((e) => filters.some((f) => matchFilter(f, e))).sort((a, b) => b.created_at - a.created_at); return hit.slice(0, Math.min(500, ...filters.map((f) => f.limit ?? Infinity))) }
  const serve = (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    const mine = new Map()
    ws.onClose(() => { for (const s of mine.values()) subs.delete(s) })
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        const [, id, ...filters] = m
        for (const ev of answer(filters)) ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
        if (mine.has(id)) subs.delete(mine.get(id))
        const s = { ws, id, filters }; mine.set(id, s); subs.add(s)
      } else if (m[0] === 'CLOSE') { subs.delete(mine.get(m[1])); mine.delete(m[1]) }
      else if (m[0] === 'EVENT') {
        const ev = m[1]
        log.push({ at: Date.now(), kind: ev.kind, pubkey: ev.pubkey, id: ev.id, url: ws.url(), bytes: JSON.stringify(ev).length })
        if (ev.kind === LIVE && !takesIt) { ws.send(JSON.stringify(['OK', ev.id, false, 'not allowed: event kind is not whitelisted'])); return }
        if (!EPHEMERAL(ev.kind) && !store.some((e) => e.id === ev.id)) store.push(ev)
        ws.send(JSON.stringify(['OK', ev.id, true, '']))
        for (const s of subs) if (s.filters.some((f) => matchFilter(f, ev))) s.ws.send(JSON.stringify(['EVENT', s.id, ev]))
      } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: store.filter((e) => m.slice(2).some((f) => matchFilter(f, e))).length }]))
    })
  }
  return { store, log, serve }
}

async function device(name, r, size = { width: 640, height: 480 }, live = true) {
  const sk = generateSecretKey(), pk = getPublicKey(sk), nsec = nip19.nsecEncode(sk)
  const ctx = await browser.newContext({ viewport: size, ...(size.width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
  await ctx.route((u) => !LOCAL.test(u.toString()), (x) => x.abort())
  await ctx.routeWebSocket(/.*/, r.serve)
  await ctx.addInitScript(([pk, ns, live]) => {
    try {
      localStorage.setItem('onosendai:live', live ? '1' : '0')
      localStorage.setItem('onosendai:tutorial', 'off')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [pk, nsec, live])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) ok(`${name} page error`, false, e.message) })
  page.setDefaultTimeout(120_000)
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  await page.waitForFunction(() => window.__store && window.__walk, null, { timeout: 120_000 })
  await sleep(6_000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2_000 }).catch(() => {})
  return { name, pk, ctx, page }
}

const until = async (what, ms = 90_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await what(); if (v) return v; await sleep(400) } return null }
const place = (d) => d.page.evaluate(() => { const s = window.__store.getState(); return { x: String(s.position.x), y: String(s.position.y), z: String(s.position.z), plane: s.headPlane, genesis: s.genesisId, live: s.live, events: s.events.length, walking: s.walking } })
/** What `d` draws live of `pk`: gibsons from their chain's place, its source, and the link's own word. */
const drawn = (d, pk) => d.page.evaluate(async (pk) => {
  const L = await import('/src/store/liveState.ts'), P = (await import('/src/store/usePresence.ts')).usePresence.getState().people[pk]
  const v = L.useLiveDrawn.getState().drawn[pk], n = L.liveNow().link
  return {
    link: n && { state: n.state, ...n.counts, heardCount: n.heardCount, nearCount: n.nearCount, dropped: { ...n.dropped } }, tells: L.mayTell(), hears: L.mayHear(),
    known: !!P, chain: P && [String(P.position.x), String(P.position.y), String(P.position.z)],
    live: v && P ? { source: v.source, at: [Number(v.origin.x - P.position.x) + v.x, Number(v.origin.y - P.position.y) + v.y, Number(v.origin.z - P.position.z) + v.z], opacity: v.opacity, size: v.size } : null,
  }
}, pk)

async function meet(takesIt) {
  const label = takesIt ? 'takes it' : 'refuses it', r = relay(takesIt)
  const walker = await device('walker', r), watcher = await device('watcher', r)
  const spawned = await until(async () => { const p = await place(walker), q = await place(watcher); return p.genesis && q.genesis ? p : null }, 30_000)
  if (!spawned) console.log('no spawn of its own yet: the walk makes one', await place(walker), await place(watcher))
  // Fluid WALK, gravity off (plain space), and W held.
  await walker.page.evaluate(async () => { (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); window.__walk.getState().setGravity(false); window.__walk.getState().enter() })
  await until(async () => (await place(walker)).walking, 30_000)
  await walker.page.keyboard.down('KeyW'); await sleep(1_500); await walker.page.keyboard.up('KeyW')
  const p = await until(async () => { const v = await place(walker); return v.genesis && r.log.some((e) => e.kind === 3333 && e.pubkey === walker.pk) ? v : null })
  ok(`${label}: the walker is on the chain`, !!p, p ?? (await place(walker)))
  if (!p) return
  // The watcher is stood four gibsons to the side: its place in the store alone, never a move.
  await watcher.page.evaluate((p) => {
    const at = { x: BigInt(p.x) + 4n, y: BigInt(p.y), z: BigInt(p.z) + 6n }
    window.__store.setState({ position: at, cursor: at, anchor: at, headPlane: p.plane, plane: p.plane, anchorPlane: p.plane, genesisId: window.__store.getState().genesisId ?? 'f'.repeat(64), scaleExp: 0 })
  }, p)
  const known = await until(async () => (await drawn(watcher, walker.pk)).known, 40_000)
  if (!known) {
    console.log('presence has not found the walker: put in by hand')
    await watcher.page.evaluate(async ([pk, p]) => { const P = (await import('/src/store/usePresence.ts')).usePresence; P.setState((s) => ({ people: { ...s.people, [pk]: { pubkey: pk, position: { x: BigInt(p.x), y: BigInt(p.y), z: BigInt(p.z) }, plane: p.plane, lastActive: Math.floor(Date.now() / 1000), type: 'hop', checkedAt: Date.now(), actionId: 'e'.repeat(64) } } })) }, [walker.pk, p])
  }
  await sleep(4_000)
  await walker.page.keyboard.down('KeyW')
  const seen = []
  for (let i = 0; i < 24; i++) { await sleep(500); seen.push(await drawn(watcher, walker.pk)); if (i === 14) await watcher.page.screenshot({ path: `${out}/${takesIt ? 'takes' : 'refuses'}-watcher.png` }) }
  await walker.page.keyboard.up('KeyW')
  const live = r.log.filter((e) => e.kind === LIVE), moves = r.log.filter((e) => e.kind === 3333)
  console.log(`${label}: live messages ${live.length}, moves ${moves.length}, avg bytes ${live.length ? Math.round(live.reduce((a, e) => a + e.bytes, 0) / live.length) : 0}, relays told ${[...new Set(live.map((e) => e.url))].join(' ')}`)
  console.log('walker', JSON.stringify(await drawn(walker, watcher.pk))); console.log('watcher', JSON.stringify(seen[seen.length - 1]))
  ok(`${label}: no live message names a player`, live.every((e) => e.pubkey !== walker.pk && e.pubkey !== watcher.pk))
  ok(`${label}: only one relay is told`, new Set(live.map((e) => e.url)).size <= 1)
  ok(`${label}: moves went out`, moves.length > 0, moves.length)
  if (!takesIt) {
    ok('refuses it: at most one message from each', live.length >= 1 && live.length <= 2 && new Set(live.map((e) => e.pubkey)).size === live.length, live.length)
    ok('refuses it: nobody is drawn live', seen.every((s) => s.live === null))
  } else {
    const at = seen.filter((s) => s.live && s.live.source === 'live').map((s) => s.live.at)
    ok('takes it: the walker is drawn live', at.length > 8, `${at.length} of ${seen.length} looks`)
    ok('takes it: and moves between looks', new Set(at.map((a) => a.map((v) => v.toFixed(2)).join())).size > 5)
    // Stood still, with the chain caught up: the live place is the walker's own gibson, facing the way they went.
    let off = null
    const same = await until(async () => {
      const own = await place(walker), v = await drawn(watcher, walker.pk)
      if (!v.live) return null
      off = { source: v.live.source, chainToLive: v.live.at, seenChain: v.chain.join() === [own.x, own.y, own.z].join(), behind: await walker.page.evaluate(() => window.__walkBehind?.()) }
      return v.live.source === 'live' && v.live.at.every((n) => Math.abs(Math.floor(n + 1e-6)) <= 1)
    }, 120_000)
    ok('takes it: at rest they stand in the gibson their chain ends in', !!same, off)
    const front = await watcher.page.evaluate(async (pk) => {
      const L = await import('/src/store/liveState.ts'), { frontOf } = await import('/src/lib/live/turn.ts'), { drawnAvatars } = await import('/src/lib/targets.ts')
      const v = L.useLiveDrawn.getState().drawn[pk], b = drawnAvatars[pk]
      return { front: v && [...frontOf(v.turn, [0, 0, 0])], body: !!b?.parent, place: b?.parent && b.parent.position.toArray(), visible: b?.visible }
    }, walker.pk)
    const end = await place(walker), went = ['x', 'y', 'z'].map((k) => Number(BigInt(end[k]) - BigInt(p[k]))), far = Math.hypot(...went) || 1
    ok('takes it: facing the way they walked', !!front.front && front.body && front.front.reduce((a, n, i) => a + (n * went[i]) / far, 0) > 0.8, { ...front, went })
    await watcher.page.evaluate(async (pk) => {
      const P = (await import('/src/store/usePresence.ts')).usePresence.getState().people[pk], at = { ...P.position, z: P.position.z - 5n }
      ;(await import('/src/store/hudSwitches.ts')).noHud.set(true)
      window.__store.setState({ anchor: at, cursor: { ...at, y: at.y + 40n }, scaleExp: 0 })
    }, walker.pk)
    await sleep(3_000)
    const where = () => watcher.page.evaluate(async (pk) => {
      const b = (await import('/src/lib/targets.ts')).drawnAvatars[pk], cam = window.__camera, S = window.__store.getState()
      const L = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk]
      if (!b) return { body: false, live: !!L }
      b.updateWorldMatrix(true, true)
      const at = b.getWorldPosition(b.position.clone()), size = b.getWorldScale(b.position.clone()), ndc = at.clone().project(cam), chain = []
      for (let o = b; o; o = o.parent) chain.push(`${o.name || o.type}:${o.visible}`)
      const parts = []
      b.traverse((o) => { if (o.material) parts.push(`${o.type} seen=${o.visible} opacity=${o.material.opacity} count=${o.geometry?.drawRange?.count}/${o.geometry?.attributes?.position?.count}`) })
      return { at: at.toArray(), size: size.toArray(), ndc: ndc.toArray(), far: at.distanceTo(cam.position), chain, parts, live: L && { source: L.source, opacity: L.opacity, size: L.size }, scale: S.scaleExp, plane: S.anchorPlane }
    }, walker.pk)
    const seenAt = await where()
    ok('takes it: and they are in the picture', !!seenAt.ndc && Math.abs(seenAt.ndc[0]) < 0.9 && Math.abs(seenAt.ndc[1]) < 0.9 && seenAt.ndc[2] < 1 && seenAt.size[0] > 0.1, seenAt)
    await watcher.page.screenshot({ path: `${out}/takes-walker-near.png` })
    await walker.page.evaluate(() => window.__store.getState().setLive(false))
    await sleep(1_500)
    const n = r.log.filter((e) => e.kind === LIVE).length
    await walker.page.keyboard.down('KeyW'); await sleep(8_000); await walker.page.keyboard.up('KeyW')
    const after = r.log.filter((e) => e.kind === LIVE).length - n
    ok('takes it: nothing leaves once LOCAL, and the watcher, with nobody left, falls quiet', after <= 1, after)
    ok('takes it: and they are handed back to their chain', (await until(async () => (await drawn(watcher, walker.pk)).live === null, 20_000)) === true)
  }
  await walker.ctx.close(); await watcher.ctx.close()
}

async function settings() {
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const d = await device('settings', relay(true), size, false), at = `${size.width}x${size.height}`
    await d.page.evaluate(async () => { (await import('/src/hud/settingsLink.ts')).openSettingAt('view-live-movement') })
    await sleep(2_500)
    ok(`settings ${at}: the row is on by default`, (await d.page.locator('#view-live-movement').getAttribute('aria-checked')) === 'true')
    const shoot = async (name) => { await d.page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById('view-walk-gravity')?.scrollIntoView({ block: 'center' }) }); await sleep(500); await d.page.screenshot({ path: `${out}/settings-${name}-${at}.png` }) }
    await shoot('after')
    await d.page.evaluate(() => { document.getElementById('view-live-movement').closest('.ui-field').style.display = 'none' })
    await shoot('before')
    await d.ctx.close()
  }
}

const only = process.env.ONLY
if (!only || only === 'settings') await settings()
if (!only || only === 'takes') await meet(true)
if (!only || only === 'refuses') await meet(false)
await browser.close()
process.exit(bad ? 1 : 0)
