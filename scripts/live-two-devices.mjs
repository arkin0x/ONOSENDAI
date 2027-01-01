/**
 * live-two-devices.mjs: live movement (store/liveState.ts) between two real
 * pages of the app. Two throwaway keys, two browser contexts, both LIVE, and
 * one relay here that answers every socket: nothing reaches a real one.
 *
 * | Case | What is checked |
 * |---|---|
 * | takes it | the walker holds W; the watcher stands near and draws them live, moving between their chain's moves; the tour in a second window of the walker's leaves it going, LOCAL there ends it in both |
 * | refuses it | today's relay: one refused message from each, nothing after it, nobody drawn live, and the chain goes out the same |
 * | settings | the row in Settings at 390x844 and 1440x900, and the panel without it (hidden on the page) |
 *
 *   node scripts/live-two-devices.mjs http://localhost:5317 /path/to/out
 * | ships | one sits in the Sailfin, the Skiff and the Brawler, climbs, opens VIEW behind and lets go of it; the other sees the same ship, angle, throttle and parking; then the Cyber Hornet on a rock floor (KINDS=hornet-painted also a colorway, when the grant puts one on the bar), seen as that bike in its color, laid flat on the floor whatever its rider looks at; then what is in their hand on foot. KINDS=sailfin,hornet runs some |
 * | quiet | one walks, the other is carried along; both draw under a frame a second until each has forgotten the other; the first frames in time bring them back, in the same room, and asking costs nothing before that. NOASK=1 does it without asking again |
 *
 * | wall | one walks into a Mossweave wall and up it; the other draws them live with the wall's up, where their own screen has them |
 *
 * | attitude | one flies the Sailfin upside down, rolled, nose straight up and down, through a loop and held in a parking orbit round a well; the other draws its nose and its top as they are, never laid level or flipped |
 *
 * ONLY=takes|refuses|settings|ships|attitude|wall|quiet runs one. SMALL=1 flies the ships in small windows, so that software graphics keep up.
 *
 * OLD=<address of an older version's dev server> ONLY=old: that version beside
 * two pages of this one, in one room, each walking in turn. Nobody may be
 * drawn twice, nobody's page may throw, and the older one is sent nothing new.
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
  const store = [], subs = new Set(), log = [], given = []
  const answer = (filters) => { const hit = store.filter((e) => filters.some((f) => matchFilter(f, e))).sort((a, b) => b.created_at - a.created_at); return hit.slice(0, Math.min(500, ...filters.map((f) => f.limit ?? Infinity))) }
  const serve = (ws, who = '') => {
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
        const s = { ws, id, filters, who }; mine.set(id, s); subs.add(s)
      } else if (m[0] === 'CLOSE') { subs.delete(mine.get(m[1])); mine.delete(m[1]) }
      else if (m[0] === 'EVENT') {
        const ev = m[1]
        log.push({ at: Date.now(), kind: ev.kind, pubkey: ev.pubkey, id: ev.id, url: ws.url(), bytes: JSON.stringify(ev).length })
        if (ev.kind === LIVE && !takesIt) { ws.send(JSON.stringify(['OK', ev.id, false, 'not allowed: event kind is not whitelisted'])); return }
        if (!EPHEMERAL(ev.kind) && !store.some((e) => e.id === ev.id)) store.push(ev)
        ws.send(JSON.stringify(['OK', ev.id, true, '']))
        for (const s of subs) if (s.filters.some((f) => matchFilter(f, ev))) { given.push({ who: s.who, kind: ev.kind }); s.ws.send(JSON.stringify(['EVENT', s.id, ev])) }
      } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: store.filter((e) => m.slice(2).some((f) => matchFilter(f, e))).length }]))
    })
  }
  return { store, log, given, serve }
}

async function settled(page) {
  await page.waitForFunction(() => window.__store && window.__walk, null, { timeout: 120_000 })
  await sleep(6_000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2_000 }).catch(() => {})
}

async function device(name, r, size = { width: 640, height: 480 }, live = true, base = url) {
  const sk = generateSecretKey(), pk = getPublicKey(sk), nsec = nip19.nsecEncode(sk)
  const ctx = await browser.newContext({ viewport: size, ...(size.width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
  await ctx.route((u) => !LOCAL.test(u.toString()), (x) => x.abort())
  await ctx.routeWebSocket(/.*/, (ws) => r.serve(ws, pk))
  await ctx.addInitScript(([pk, ns, live]) => {
    try {
      localStorage.setItem('onosendai:live', live ? '1' : '0')
      localStorage.setItem('onosendai:tutorial', 'off')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [pk, nsec, live])
  const page = await ctx.newPage(), errors = []
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|WebGL|GPU|CORS|Failed to fetch/i.test(m.text())) errors.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) ok(`${name} page error`, false, e.message) })
  page.setDefaultTimeout(120_000)
  await page.goto(base, { waitUntil: 'load', timeout: 120_000 })
  await settled(page)
  return { name, pk, ctx, page, errors }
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

/** Put somebody in `d`'s presence list, where they stand with no move of their own on the relay: near is only who a chain stands for. */
const introduce = (d, pk, p) => d.page.evaluate(async ([pk, p]) => {
  const P = (await import('/src/store/usePresence.ts')).usePresence
  P.setState((s) => ({ people: { ...s.people, [pk]: { pubkey: pk, position: { x: BigInt(p.x), y: BigInt(p.y), z: BigInt(p.z) }, plane: p.plane, lastActive: Math.floor(Date.now() / 1000), type: 'hop', checkedAt: Date.now(), actionId: 'e'.repeat(64) } } }))
}, [pk, p])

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
    await introduce(watcher, walker.pk, p)
  }
  // The watcher's place is this script's word, so the walker is told of it the same way, again as their own reads go by.
  const near = () => introduce(walker, watcher.pk, { ...p, x: String(BigInt(p.x) + 4n), z: String(BigInt(p.z) + 6n) })
  await near()
  await sleep(4_000)
  await walker.page.keyboard.down('KeyW')
  const seen = []
  for (let i = 0; i < 24; i++) { if (i % 4 === 0) await near(); await sleep(500); seen.push(await drawn(watcher, walker.pk)); if (i === 14) await watcher.page.screenshot({ path: `${out}/${takesIt ? 'takes' : 'refuses'}-watcher.png` }) }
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
      const P = (await import('/src/store/usePresence.ts')).usePresence.getState().people[pk], at = { ...P.position, z: P.position.z - 7n }
      ;(await import('/src/store/hudSwitches.ts')).noHud.set(true)
      window.__store.setState({ anchor: at, cursor: at, scaleExp: 0 })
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
    // A second window of the walker's own, as a second tab is.
    const second = await walker.ctx.newPage()
    second.setDefaultTimeout(120_000)
    await second.goto(url, { waitUntil: 'load', timeout: 120_000 })
    await settled(second)
    ok('takes it: a second window is the same player, LIVE', await second.evaluate((pk) => { const s = window.__store.getState(); return s.identity.pubkey === pk && s.live }, walker.pk))
    const key = (d) => d.page.evaluate(async () => (await import('/src/store/liveState.ts')).liveNow().link.session.pubkey)
    const sent = () => walker.page.evaluate(async () => ({ live: window.__store.getState().live, sent: (await import('/src/store/liveState.ts')).liveNow().link.counts.sent }))
    const theirs = await key(watcher), told = () => r.log.filter((e) => e.kind === LIVE && e.pubkey !== theirs).length
    // The tour in the other window makes that one LOCAL, and nobody else: they go on walking and telling.
    await near(); await walker.page.keyboard.down('KeyW')
    const tour = (go) => second.evaluate(async (go) => { (await import('/src/store/useDemo.ts')).useDemo.getState()[go](); return window.__store.getState().live }, go)
    ok('takes it: the tour in one window is LOCAL there', (await tour('start')) === false)
    await sleep(500)
    const touring = await sent()
    await sleep(6_000)
    const toured = await sent()
    ok('takes it: and the other stays LIVE and goes on telling', touring.live && toured.live && toured.sent - touring.sent > 2, { touring, toured })
    ok('takes it: and it is LIVE again when the tour ends', (await tour('exit')) === true && (await sent()).live)
    await walker.page.keyboard.up('KeyW')
    // Walking as LOCAL is chosen in the other window, so there is a stretch gathered that must not leave.
    await near(); await walker.page.keyboard.down('KeyW')
    const from = told()
    await sleep(6_000)
    ok('takes it: they were telling until then', told() - from > 2, told() - from)
    await second.evaluate(() => { window.__store.getState().setLive(false) })
    // One already on the wire at that moment may still land.
    await sleep(300)
    const n = told(), before = await sent()
    ok('takes it: LOCAL in one window is LOCAL in the other', !before.live)
    await sleep(8_000)
    ok('takes it: nothing at all leaves either once LOCAL', told() === n, told() - n)
    await second.evaluate(() => { window.__store.getState().setLive(true) })
    await sleep(4_000)
    const after = await sent()
    ok('takes it: LIVE in one does not turn the other on', !after.live && after.sent === before.sent, { before, after })
    await second.evaluate(() => { window.__store.getState().setLive(false) })
    await walker.page.keyboard.up('KeyW')
    ok('takes it: and they are handed back to their chain', (await until(async () => (await drawn(watcher, walker.pk)).live === null, 60_000)) === true)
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

/** How often `pk` is in `d`'s scene: names over heads, and bodies standing where their avatar is drawn, any version. */
const bodies = (d, pk) => d.page.evaluate(async (pk) => {
  const P = (await import('/src/store/usePresence.ts')).usePresence.getState().people[pk], mine = window.__store.getState().identity.pubkey
  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true }
  const names = [], shapes = []
  window.__scene?.traverse((o) => {
    if (typeof o.text === 'string' && o.text.startsWith(pk.slice(0, 8).toUpperCase()) && shown(o)) names.push(o.text)
    if (o.isLineSegments && o.geometry?.attributes?.position?.count === 240 && shown(o)) { const v = o.getWorldPosition(o.position.clone()); shapes.push(v.toArray().map((n) => +n.toFixed(2))) }
  })
  return { known: !!P, chain: P && String(P.position.z), names: names.length, shapes, mine: mine === pk }
}, pk)
const stand = (d, p, dx, dz) => d.page.evaluate(([p, dx, dz]) => {
  if (window.__store.getState().walking) window.__walk.getState().exit()
  const at = { x: BigInt(p.x) + BigInt(dx), y: BigInt(p.y), z: BigInt(p.z) + BigInt(dz) }
  window.__store.setState({ position: at, cursor: at, anchor: at, headPlane: p.plane, plane: p.plane, anchorPlane: p.plane, genesisId: window.__store.getState().genesisId ?? 'f'.repeat(64), scaleExp: 0 })
}, [p, dx, dz])
/** Out of WALK, before a page is moved by hand: with a block in hand at its own far spawn it would measure the whole way there. */
async function inView(d) {
  await d.page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).openFreeView() })
  return until(async () => !(await place(d)).walking && !(await d.page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)), 30_000)
}
async function startWalk(d, r) {
  await d.page.evaluate(async () => { (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); window.__walk.getState().setGravity(false); window.__walk.getState().enter() })
  await until(async () => (await place(d)).walking, 30_000)
  await d.page.keyboard.down('KeyW'); await sleep(1_500); await d.page.keyboard.up('KeyW')
  return until(async () => { const v = await place(d); return v.genesis && r.log.some((e) => e.kind === 3333 && e.pubkey === d.pk) ? v : null }, 60_000)
}

async function beside(oldUrl) {
  const r = relay(true), size = { width: 480, height: 360 }
  const old = await device('old', r, size, true, oldUrl), walker = await device('walker', r, size), watcher = await device('watcher', r, size)
  ok('old: that page has no live state', (await old.page.evaluate(async () => { try { await import('/src/store/liveState.ts'); return true } catch { return false } })) === false)
  const watch = async (label, who, seers, live) => {
    const looks = []
    await who.page.keyboard.down('KeyW')
    for (let i = 0; i < 12; i++) { await sleep(700); looks.push(await Promise.all(seers.map((d) => bodies(d, who.pk)))) }
    await who.page.keyboard.up('KeyW')
    for (const [i, d] of seers.entries()) {
      const mine = looks.map((l) => l[i]).filter((l) => l.known)
      ok(`${label}: ${d.name} knows them`, mine.length > 6, `${mine.length} of 12 looks`)
      ok(`${label}: ${d.name} never draws them twice`, mine.length > 0 && mine.every((l) => l.names <= 1 && l.shapes.length <= live.others + 1) && mine.some((l) => l.shapes.length > 0), { names: [...new Set(mine.map((l) => l.names))], shapes: mine.at(-1)?.shapes })
      await d.page.screenshot({ path: `${out}/old-${label.replace(/\W+/g, '-')}-${d.name}.png` })
    }
  }
  // The older version walks; the new one looks on.
  const p = await startWalk(old, r)
  ok('the older one walks: on the chain', !!p)
  if (p) {
    await stand(watcher, p, 0, -8); await sleep(5_000)
    await watch('the older one walks', old, [watcher], { others: 1 })
    ok('the older one walks: drawn from their chain alone', (await drawn(watcher, old.pk)).live === null)
  }
  // The new one walks; the older one and another new one look on.
  const q = await startWalk(walker, r)
  ok('the new one walks: on the chain', !!q)
  if (q) {
    await stand(watcher, q, 0, -8); await stand(old, q, 3, -8); await sleep(6_000)
    await watch('the new one walks', walker, [watcher, old], { others: 2 })
    const v = await drawn(watcher, walker.pk)
    ok('the new one walks: the other new one sees it live', v.live?.source === 'live', v.live)
  }
  ok('the older one was given no live message', !r.given.some((g) => g.kind === LIVE && g.who === old.pk), r.given.filter((g) => g.kind === LIVE).length + ' went to the others')
  ok('the older one sent none', !r.log.some((e) => e.kind === LIVE && e.pubkey === old.pk))
  for (const d of [old, walker, watcher]) ok(`${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
  for (const d of [old, walker, watcher]) await d.ctx.close()
}

/** A pilot and somebody looking on: what is flown is what is seen. */
async function ships() {
  const r = relay(true), pilot = await device('pilot', r, { width: 390, height: 844 }, true, `${url}/?ship=1`), watcher = await device('watcher', r, { width: 390, height: 844 })
  if (process.env.SMALL === '1') for (const d of [pilot, watcher]) await d.page.setViewportSize({ width: 130, height: 282 })
  await pilot.page.evaluate(async () => {
    ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true })
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  })
  await until(() => pilot.page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession), 90_000)
  await pilot.page.evaluate(() => window.__walk.getState().setGravity(false))
  await pilot.page.keyboard.down('KeyW'); await sleep(1_500); await pilot.page.keyboard.up('KeyW')
  const p = await until(async () => { const v = await place(pilot); return v.genesis && r.log.some((e) => e.kind === 3333 && e.pubkey === pilot.pk) ? v : null })
  ok('ships: the pilot is on the chain', !!p)
  if (!p) return
  await inView(watcher)
  await stand(watcher, p, 4, 6)
  if (!(await until(async () => (await drawn(watcher, pilot.pk)).known, 40_000))) await introduce(watcher, pilot.pk, p)
  const near = async () => { const at = await place(pilot); await introduce(pilot, watcher.pk, { ...at, x: String(BigInt(at.x) + 4n) }) }
  /** What the watcher draws of the pilot, and what the pilot is doing. */
  const look = async () => {
    const seen = await watcher.page.evaluate(async (pk) => {
      const v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk], { frontOf } = await import('/src/lib/live/turn.ts')
      if (!v) return null
      let hulls = 0, fire = 0; window.__scene.traverse((o) => { if (!o.isMesh || !o.material?.uniforms?.uLen) return; for (let q = o; q; q = q.parent) if (!q.visible) return; hulls++; fire = Math.max(fire, o.material.uniforms.uBurn?.value ?? 0) })
      // Every live ship drawn (scene/live/LiveScene.tsx Carried), by its kind, and which way its top points on screen.
      const bodies = []
      window.__scene.traverse((o) => { if (o.name !== 'live-ship' || !o.userData.kind) return; for (let q = o; q; q = q.parent) if (!q.visible) return; const e = o.matrixWorld.elements, n = Math.hypot(e[4], e[5], e[6]) || 1; let m = 0; o.traverse((c) => { if (!c.isMesh) return; for (let q = c; q && q !== o; q = q.parent) if (!q.visible) return; m++ }); if (m > 0) bodies.push({ kind: o.userData.kind, top: [e[4] / n, e[5] / n, e[6] / n], meshes: m }) })
      return { at: [v.origin.x + BigInt(Math.floor(v.x)), v.origin.y + BigInt(Math.floor(v.y)), v.origin.z + BigInt(Math.floor(v.z))].map(String), source: v.source, ship: v.ship, shipSize: v.shipSize, size: v.size, item: v.item, front: [...frontOf(v.turn, [0, 0, 0])], ships: hulls, fire, bodies }
    }, pilot.pk)
    const own = await pilot.page.evaluate(async () => {
      const S = await import('/src/store/useShip.ts'), { shipFlight: f } = await import('/src/lib/ships/flight.ts'), b = (await import('/src/scene/live/ownBody.ts')), F = await import('/src/store/followView.ts'), w = (await import('/src/lib/walkEye.ts')).walkFacing.forward
      const cs = window.__store.getState(), at = cs.standing ?? cs.position
      return { at: [at.x, at.y, at.z].map(String), owed: !!cs.standing, seated: S.useShip.getState().seated?.id ?? null, step: f.step, burn: f.burn, parked: !!f.parked, following: F.following(), walking: window.__store.getState().walking, forward: [w.x, w.y, w.z], held: b.heldName() }
    })
    return { seen, own }
  }
  /** How far the ship others see parked is from where the pilot's own screen stands it, gibsons. */
  const apart = (l) => Math.hypot(...l.seen.at.map((v, i) => Number(BigInt(v) - BigInt(l.own.at[i]))))
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0)
  /** The watcher keeps up: a ship covers its reach in seconds. Where the pilot's own screen stands it, `off` away. */
  const follow = async (at, off = [4, 0, 6], far = 24) => {
    const w = await place(watcher)
    if (Math.hypot(Number(BigInt(at[0]) - BigInt(w.x)), Number(BigInt(at[1]) - BigInt(w.y)), Number(BigInt(at[2]) - BigInt(w.z))) <= far) return
    await stand(watcher, { ...w, x: at[0], y: String(BigInt(at[1]) + BigInt(off[1])), z: at[2] }, off[0], off[2])
  }
  const flownTo = () => pilot.page.evaluate(() => { const s = window.__store.getState(), p = s.walking ? s.cursor : s.standing ?? s.position; return [p.x, p.y, p.z].map(String) })
  const wait = async (what, test) => { let last = null; const got = await until(async () => { await near(); await follow(await flownTo()); last = await look(); return last.seen?.source === 'live' && test(last) ? last : null }, 60_000); ok(`ships: ${what}`, !!got, got ? { ship: got.seen.ship, front: got.seen.front.map((n) => +n.toFixed(2)), item: got.seen.item, drawn: got.seen.ships, ...(got.own.walking ? {} : { owed: got.own.owed, apart: apart(got) }) } : last); return got }
  /** The pilot standing still, from beside them, looked at. */
  const shoot = async (name) => {
    for (const [on, width, height] of [['phone', 412, 915], ['desktop', 1440, 900]]) {
      await watcher.page.setViewportSize({ width, height })
      await follow(await flownTo(), [3, 0, 3], 0)
      await watcher.page.evaluate(async (pk) => {
        ;(await import('/src/store/hudSwitches.ts')).noHud.set(true)
        ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); window.__walk.getState().setGravity(false); window.__walk.getState().enter()
        // Open air round the watcher too, so its own ground hides nobody (the pilot's floor is the pilot's alone).
        const t = await import('/src/store/useTerrain.ts')
        for (let i = 0; i < 40 && !t.terrainSession; i++) await new Promise((r) => setTimeout(r, 250))
        if (t.terrainSession) { const w = t.terrainSession.world; for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) } t.terrainSession.version++ }
        let v = null
        for (let i = 0; i < 40 && !(v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk]); i++) await new Promise((r) => setTimeout(r, 250))
        if (!v) return
        const c = window.__store.getState().position
        const d = [Number(v.origin.x - c.x) + v.x - 0.5, Number(v.origin.y - c.y) + v.y - 0.5, Number(v.origin.z - c.z) + v.z - 0.5], n = Math.hypot(...d) || 1
        ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0] / n, y: d[1] / n, z: d[2] / n })
      }, pilot.pk)
      await sleep(4_000); await watcher.page.screenshot({ path: `${out}/ships-${name}-${on}.png` })
    }
  }
  const pilotDo = (f, a) => pilot.page.evaluate(f, a)
  const kinds = (process.env.KINDS ?? 'sailfin,skiff,brawler,hornet').split(',')
  /** Sit `id` in its ship: put on the bar first when the grant has not put it there. The painted Hornet is the first colorway. */
  const board = (id) => pilotDo(async (id) => {
    const D = await import('/src/lib/ships/shipDef.ts'), kind = id === 'hornet-painted' ? D.HORNET_KINDS[1] : D.shipKind(id)
    const T = (await import('/src/store/useTerrain.ts')).useTerrain, H = await import('/src/terrain/Hotbar.tsx'), S = (await import('/src/store/useShip.ts')).useShip
    let i = T.getState().inventory.hotbar.indexOf(kind.itemId)
    if (i < 0) { T.getState().assignSlot(kind.itemId, 7); i = T.getState().inventory.hotbar.indexOf(kind.itemId) }
    H.pressSlot(i); if (S.getState().seated?.id !== kind.id) H.pressSlot(i)
    return kind.id
  }, id)
  for (const asked of kinds.filter((k) => !k.startsWith('hornet'))) {
    const id = await board(asked)
    await wait(`${id}: seated in it`, (l) => l.own.seated === id && l.seen.ship?.[0] === id && l.seen.shipSize > 0.95 && l.seen.ships === 1 && l.seen.bodies.length === 1 && l.seen.bodies[0].kind === id)
    // Nose up and away, so that it is climbing and not only level.
    await pilotDo(async () => { (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0.5, y: 0.6, z: -0.62 }); (await import('/src/store/useShip.ts')).setThrottle(2) })
    await wait(`${id}: under way at its throttle's step, at its angle`, (l) => l.own.step === 2 && l.seen.ship?.[1] === 2 && l.own.forward[1] > 0.4 && l.seen.ships === 1 && dot(l.seen.front, l.own.forward) > 0.97)
    await pilotDo(async () => { (await import('/src/store/useShip.ts')).holdBurn(true) })
    const lit = await wait(`${id}: the afterburner, and the watcher's fire answers it`, (l) => l.own.burn > 0.95 && l.seen.ship?.[0] === id && l.seen.ship[2] >= 90 && l.seen.ships === 1 && l.seen.fire > 0.9)
    if (lit) console.log(`${id}: afterburner told ${lit.seen.ship[2]}, fire ${lit.seen.fire.toFixed(2)}, ${Math.round(apart(lit))} gibsons behind the pilot's own place`)
    await pilotDo(async () => { const S = await import('/src/store/useShip.ts'); S.holdBurn(false); S.setThrottle(2) })
    await wait(`${id}: the afterburner let go`, (l) => l.own.burn < 0.05 && l.seen.ship?.[1] === 2 && l.seen.ship[2] <= 5 && l.seen.fire < 0.1)
    await pilotDo(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
    await wait(`${id}: VIEW behind, still flying`, (l) => l.own.following && l.seen.ship?.[0] === id && l.seen.ship[1] === 2 && l.seen.ships === 1 && dot(l.seen.front, l.own.forward) > 0.97)
    await pilotDo(async () => { (await import('/src/store/viewToggle.ts')).openFreeView() })
    await wait(`${id}: the camera let go, the ship parked`, (l) => l.own.parked && !l.own.walking && l.seen.ship?.[0] === id && l.seen.ship[1] === 0 && l.seen.ships === 1 && l.seen.front[1] > 0.4 && apart(l) < 3)
    await shoot(`${id}-parked`)
    await pilotDo(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true }); const S = await import('/src/store/useShip.ts'); S.exitShip() })
    await wait(`${id}: out of it, on foot`, (l) => !l.own.seated && !l.seen.ship && l.seen.size > 0.95 && l.seen.ships === 0)
  }
  const hornets = kinds.filter((k) => k.startsWith('hornet'))
  if (hornets.length) {
    // A ground vehicle rides what is under it: a rock floor under the pilot, gravity on.
    await until(() => pilot.page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession), 90_000)
    await sleep(3_000)
    const floor = await pilotDo(async () => {
      const t = await import('/src/store/useTerrain.ts'), st = () => t.useTerrain.getState()
      // Open air all round, yours to build in (as scripts/mossweave-walls-shots.mjs).
      const w = t.terrainSession.world
      for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
      t.terrainSession.version++
      ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
      st().carry(1, 2_000)
      const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
      if (!st().inventory.hotbar.includes(1)) st().assignSlot(1, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(1))
      let n = 0
      for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) if (st().place(null, { cell: [hx + x, hy - 1, hz + z], eye: null })) n++
      window.__walk.getState().setGravity(true)
      return n
    })
    console.log(`hornet: a rock floor of ${floor} blocks under the pilot`)
    await sleep(3_000)
    for (const asked of hornets) {
      const id = await board(asked)
      const colour = await pilotDo(async (id) => { const D = await import('/src/lib/ships/shipDef.ts'), C = await import('/src/lib/ships/hornet/colour.ts'); return C.hornetColourOf(D.shipKind(id).paint).main }, id)
      // Looking well up: the bike others see stays laid on the floor, its top straight up.
      await pilotDo(async () => { (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0.5, y: 0.55, z: -0.67 }) })
      const seen = await wait(`${id}: seated, seen as that Hornet, laid flat on the floor`, (l) => l.own.seated === id && l.seen.ship?.[0] === id && l.seen.shipSize > 0.95 && l.seen.bodies.length === 1 && l.seen.bodies[0].kind === id && l.seen.bodies[0].meshes > 3 && l.seen.bodies[0].top[1] > 0.99)
      if (seen) console.log(`${id}: colour ${JSON.stringify(colour)}, ${seen.seen.bodies[0].meshes} meshes drawn`)
      await shoot(id)
      await pilotDo(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true }); const S = await import('/src/store/useShip.ts'); S.exitShip() })
      await wait(`${id}: out of it, on foot`, (l) => !l.own.seated && !l.seen.ship && l.seen.size > 0.95 && l.seen.bodies.length === 0)
    }
  }
  const hold = (n) => pilotDo(async (n) => {
    const T = (await import('/src/store/useTerrain.ts')).useTerrain, D = await import('/src/lib/terrain/terrainDb.ts'), inv = T.getState().inventory, i = inv.hotbar.findIndex((h) => (n === 'compiler' ? D.isCompiler(h) : h > 0 && h < 1000 && !D.isCompiler(h) && !D.isQuarry(h) && !D.isPod(h) && !D.isAurora(h)))
    if (i >= 0) (await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return i
  }, n)
  if ((await hold('compiler')) >= 0) { await wait('on foot, the Compiler in hand', (l) => l.own.held === 'tool:compiler' && l.seen.item === 'tool:compiler'); await shoot('compiler') } else console.log('no Compiler on the bar')
  if ((await hold('block')) >= 0) { await sleep(6_000); const l = await look(); console.log('a block in hand: told', l.own.held, 'drawn', JSON.stringify(l.seen?.item)) } else console.log('no block on the bar')
  const live = r.log.filter((e) => e.kind === LIVE)
  ok('ships: no live message names a player', live.length > 0 && live.every((e) => e.pubkey !== pilot.pk && e.pubkey !== watcher.pk), live.length)
  for (const d of [pilot, watcher]) ok(`ships: ${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
  await pilot.ctx.close(); await watcher.ctx.close()
}

/**
 * One walks into a Mossweave wall and up it; the other, beside them, draws them live standing out from the wall along
 * its up, where their own screen has them, never in it.
 */
async function wall() {
  const r = relay(true), walker = await device('walker', r), watcher = await device('watcher', r, { width: 412, height: 915 })
  const W = walker.page
  await W.evaluate(async () => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } }) })
  for (let i = 0; i < 20; i++) {
    await W.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
    await sleep(4_000)
    if (await W.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
  }
  // Open air all round, a rock floor, and ahead a Mossweave wall fourteen high.
  const built = await W.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
    const st = () => t.useTerrain.getState()
    st().carry(71, 600); st().carry(1, 1200)
    ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const blocks = []
    for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) blocks.push([x, -1, z, 1])
    for (let y = 0; y <= 14; y++) for (let x = -3; x <= 3; x++) blocks.push([x, y, 4, 71])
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
  ok('wall: the floor and the wall were built', built.n === built.of, built)
  const own = () => W.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/useWalk.ts')
    const up = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().axes().up
    const b = (await import('/src/scene/live/ownBody.ts')).ownBody(Math.round(performance.now()), performance.now())
    return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, up: `${up.dir > 0 ? '+' : '-'}${up.axis}`, at: t.offsetOf(t.terrainSession, t.headNow()).map(Number), told: b && { at: [b.origin.x + BigInt(Math.floor(b.x)), b.origin.y + BigInt(Math.floor(b.y)), b.origin.z + BigInt(Math.floor(b.z))].map(String), up: b.up } }
  })
  await sleep(2_500)
  const start = await own()
  // Short presses into the wall until it has them, then a few up it.
  let st = start
  for (let i = 0; i < 60 && !st.caught; i++) { await W.keyboard.down('KeyW'); await sleep(90); await W.keyboard.up('KeyW'); await sleep(260); st = await own() }
  ok('wall: the walker is caught by the wall, the view turned onto it', st.caught && st.up === '-z', st)
  for (let i = 0; i < 6; i++) { await W.keyboard.down('KeyW'); await sleep(90); await W.keyboard.up('KeyW'); await sleep(260) }
  const p = await until(async () => { const v = await place(walker); return v.genesis && r.log.some((e) => e.kind === 3333 && e.pubkey === walker.pk) ? v : null })
  if (!p) { ok('wall: the walker is on the chain', false); return }
  await inView(watcher)
  await stand(watcher, p, 3, -7)
  if (!(await until(async () => (await drawn(watcher, walker.pk)).known, 40_000))) await introduce(watcher, walker.pk, p)
  const near = async () => { const at = await place(walker); await introduce(walker, watcher.pk, { ...at, x: String(BigInt(at.x) + 3n), z: String(BigInt(at.z) - 7n) }) }
  const seenOf = () => watcher.page.evaluate(async (pk) => {
    const v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk]
    return v && { source: v.source, up: [...v.up], at: [v.origin.x + BigInt(Math.floor(v.x)), v.origin.y + BigInt(Math.floor(v.y)), v.origin.z + BigInt(Math.floor(v.z))].map(String) }
  }, walker.pk)
  let last = null
  const got = await until(async () => {
    await near()
    const [o, v] = [await own(), await seenOf()]
    last = { own: o, seen: v }
    if (!o.told || !v || v.source !== 'live') return null
    const apart = Math.hypot(...v.at.map((n, i) => Number(BigInt(n) - BigInt(o.told.at[i]))))
    return v.up[2] < -0.99 && apart <= 1.5 ? { ...last, apart } : null
  }, 60_000)
  ok('wall: the watcher draws them live with the wall\'s up, where their own screen has them', !!got, got ?? last)
  // From beside them, looked at.
  for (const [on, width, height] of [['phone', 412, 915], ['desktop', 1440, 900]]) {
    await watcher.page.setViewportSize({ width, height })
    await watcher.page.evaluate(async (pk) => {
      ;(await import('/src/store/hudSwitches.ts')).noHud.set(true)
      ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); window.__walk.getState().setGravity(false); window.__walk.getState().enter()
      const v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk], c = window.__store.getState().position
      const d = [Number(v.origin.x - c.x) + v.x - 0.5, Number(v.origin.y - c.y) + v.y - 0.5, Number(v.origin.z - c.z) + v.z - 0.5], n = Math.hypot(...d) || 1
      ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0] / n, y: d[1] / n, z: d[2] / n })
    }, walker.pk)
    await near(); await sleep(4_000); await watcher.page.screenshot({ path: `${out}/wall-watcher-${on}.png` })
  }
  await W.screenshot({ path: `${out}/wall-walker.png` })
  for (const d of [walker, watcher]) ok(`wall: ${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
  await walker.ctx.close(); await watcher.ctx.close()
}

/** Two who walk side by side, too slow to say so for a minute, and then in time again. */
async function quiet() {
  const r = relay(true), size = { width: 390, height: 844 }, ds = [await device('one', r, size), await device('two', r, size)], [one, two] = ds
  // Small, so that software graphics keep up with both.
  for (const d of ds) await d.page.setViewportSize({ width: 130, height: 282 })
  for (const d of ds) await d.page.evaluate(() => {
    // Every frame of the page may be held back by `__every` ms, and the frames drawn are counted.
    const real = window.requestAnimationFrame.bind(window), drop = window.cancelAnimationFrame.bind(window), held = new Map(); let n = 0; window.__every = 0; window.__gaps = []
    window.requestAnimationFrame = (f) => { if (!window.__every) return real(f); const id = --n; held.set(id, setTimeout(() => { held.set(id, null); real((t) => { if (held.delete(id)) f(t) }) }, window.__every)); return id }
    window.cancelAnimationFrame = (id) => { if (id >= 0) { drop(id); return } clearTimeout(held.get(id)); held.delete(id) }
    let was = performance.now(); const tick = () => { const now = performance.now(); window.__gaps.push(now - was); was = now; window.requestAnimationFrame(tick) }; window.requestAnimationFrame(tick)
  })
  const p = await startWalk(one, r)
  ok('quiet: on the chain', !!p)
  if (!p) return
  await inView(two)
  await stand(two, p, 4, 6)
  // The other is carried a gibson a step, by this script's word: they have no chain here to walk on. A step a frame at most, so they move in every slow frame.
  await two.page.evaluate(() => {
    const p = window.__store.getState().position; let at = 0, last = 0
    const go = (t) => {
      if (window.__carry && t - last > 180) { last = t; at = (at + 1) % 24; const to = { x: p.x, y: p.y, z: p.z + BigInt(at < 12 ? at : 24 - at) }; window.__store.setState({ position: to, cursor: to, anchor: to }) }
      window.requestAnimationFrame(go)
    }
    window.requestAnimationFrame(go)
  })
  // Each is told where the other is, as their chains would say.
  const whereabouts = (d) => d.page.evaluate(() => { const s = window.__store.getState(), p = s.walking ? s.cursor : s.position; return { x: String(p.x), y: String(p.y), z: String(p.z), plane: s.headPlane } })
  const near = async () => { const [a, b] = [await whereabouts(one), await whereabouts(two)]; await introduce(two, one.pk, a); await introduce(one, two.pk, b) }
  await near()
  for (const d of ds) {
    await until(() => d.page.evaluate(async () => !!(await import('/src/store/liveState.ts')).liveNow().link))
    await d.page.evaluate(async (without) => {
      const h = (await import('/src/store/liveState.ts')).liveNow().link.host, send = h.deps.send
      window.__said = []
      h.deps.send = (room, m, text) => { const left = send(room, m, text); window.__said.push({ at: Date.now(), asks: m.q === 1, left, room: `${room.x},${room.y},${room.z}` }); return left }
      if (without) Object.defineProperty(h, 'missed', { get: () => false, set: () => {} })
    }, process.env.NOASK === '1')
  }
  // Back and forth, so that neither leaves the room: moving all the while.
  await two.page.evaluate(() => { window.__carry = true })
  let on = true
  const walking = Promise.all([one].map(async (d) => { for (let k = 0; on; k++) { const key = k % 2 ? 'KeyS' : 'KeyW'; await d.page.keyboard.down(key); for (let i = 0; i < 8 && on; i++) await sleep(500); await d.page.keyboard.up(key) } }))
  const state = (d, pk) => d.page.evaluate(async (pk) => { const L = await import('/src/store/liveState.ts'), n = L.liveNow().link; const g = window.__gaps.slice(-5); return { source: L.useLiveDrawn.getState().drawn[pk]?.source ?? null, heard: n.heardCount, near: n.nearCount, gapMs: Math.round(Math.max(...g)), said: window.__said.length } }, pk)
  const both = async () => { await near(); return [await state(one, two.pk), await state(two, one.pk)] }
  const seen = (v) => v.every((x) => x.source === 'live')
  const said = async (from, to = Infinity) => (await Promise.all(ds.map((d) => d.page.evaluate(() => window.__said)))).map((l) => l.filter((m) => m.at >= from && m.at < to && m.left))
  const slow = (ms) => Promise.all(ds.map((d) => d.page.evaluate((ms) => { window.__every = ms }, ms)))
  /** Rooms asked that were not just entered: a question on crossing into a room is as ever. */
  const again = (l) => l.filter((m, i) => m.asks && i > 0 && l[i - 1].room === m.room).length
  ok('quiet: each sees the other move', !!(await until(async () => seen(await both()), 60_000)), await both())
  const t0 = Date.now()
  while (Date.now() - t0 < 60_000) { await near(); await sleep(2_000) }
  const plain = await said(t0)
  ok('quiet: a minute in time: both speak, and neither asks again', plain.every((l) => l.length > 20 && again(l) === 0), plain.map((l) => ({ messages: l.length, asked: l.filter((m) => m.asks).length, again: again(l) })))
  for (const round of [1, 2]) {
    const t1 = Date.now()
    await slow(1_300)
    const gone = await until(async () => { const v = await both(); return v.every((x) => x.heard === 0) ? v : null }, 100_000)
    ok(`quiet ${round}: under a frame a second, each has forgotten the other`, !!gone && gone.every((x) => x.gapMs > 1_000), gone ?? (await both()))
    console.log(`   after ${((Date.now() - t1) / 1000).toFixed(0)} s; messages in it`, (await said(t1 + 5_000)).map((l) => l.length).join(' and '))
    await both()
    const t2 = Date.now()
    await slow(0)
    const back = await until(async () => { const v = await both(); return seen(v) ? v : null }, 25_000), took = Date.now() - t2
    await sleep(8_000); await near()
    const after = await said(t2)
    const last = await both()
    ok(`quiet ${round}: in time again, each sees the other move within seconds`, !!back && took < 8_000, { ms: back ? took : null, state: back ?? last })
    ok(`quiet ${round}: one question each at the most, in the room they were in`, after.every((l) => l.filter((m) => m.asks).length <= 1) && new Set(after.flat().map((m) => m.room)).size <= 1, after.map((l) => ({ messages: l.length, asked: l.filter((m) => m.asks).length })))
  }
  on = false; await walking
  await two.page.screenshot({ path: `${out}/quiet-end.png` })
  for (const d of ds) ok(`quiet: ${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
  for (const d of ds) await d.ctx.close()
}

/**
 * A flying ship's whole attitude (store/shipAttitude.ts), as the watcher draws it: upside down, rolled, nose straight up,
 * through a loop, and held in a parking orbit round a well with its belly to the core; never laid level or flipped.
 */
async function attitude() {
  const r = relay(true), pilot = await device('pilot', r, { width: 390, height: 844 }, true, `${url}/?ship=1`), watcher = await device('watcher', r, { width: 390, height: 844 })
  if (process.env.SMALL === '1') for (const d of [pilot, watcher]) await d.page.setViewportSize({ width: 130, height: 282 })
  await pilot.page.evaluate(async () => {
    ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true })
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  })
  await until(() => pilot.page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession), 90_000)
  await pilot.page.evaluate(async () => {
    window.__walk.getState().setGravity(false)
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkLimits: false })
    // Open air: the pilot's own ground cleared, never saved or sent.
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    if (s) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
  })
  await pilot.page.keyboard.down('KeyW'); await sleep(1_500); await pilot.page.keyboard.up('KeyW')
  const p = await until(async () => { const v = await place(pilot); return v.genesis && r.log.some((e) => e.kind === 3333 && e.pubkey === pilot.pk) ? v : null })
  ok('attitude: the pilot is on the chain', !!p)
  if (!p) return
  await inView(watcher)
  await stand(watcher, p, 4, 6)
  if (!(await until(async () => (await drawn(watcher, pilot.pk)).known, 40_000))) await introduce(watcher, pilot.pk, p)
  const seat = await pilot.page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { SAILFIN } = await import('/src/lib/ships/shipDef.ts'), H = await import('/src/terrain/Hotbar.tsx')
    let i = t.getState().inventory.hotbar.indexOf(SAILFIN.itemId)
    if (i < 0) { t.getState().assignSlot(SAILFIN.itemId, 7); i = t.getState().inventory.hotbar.indexOf(SAILFIN.itemId) }
    H.pressSlot(i)
    await new Promise((r) => setTimeout(r, 2_500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  })
  ok('attitude: seated in the Sailfin', seat === 'sailfin', String(seat))
  const near = async () => { const at = await place(pilot); await introduce(pilot, watcher.pk, { ...at, x: String(BigInt(at.x) + 4n) }) }
  const flownTo = () => pilot.page.evaluate(() => { const s = window.__store.getState(), p = s.walking ? s.cursor : s.standing ?? s.position; return [p.x, p.y, p.z].map(String) })
  const follow = async (off = [4, 0, 6], far = 24) => {
    const at = await flownTo(), w = await place(watcher)
    if (Math.hypot(Number(BigInt(at[0]) - BigInt(w.x)), Number(BigInt(at[1]) - BigInt(w.y)), Number(BigInt(at[2]) - BigInt(w.z))) <= far) return
    await stand(watcher, { ...w, x: at[0], y: String(BigInt(at[1]) + BigInt(off[1])), z: at[2] }, off[0], off[2])
  }
  /** The watcher's drawn turn of the pilot's ship (front and top, cyberspace axes) beside the pilot's own attitude. */
  const look = async () => {
    const seen = await watcher.page.evaluate(async (pk) => {
      const v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk], T = await import('/src/lib/live/turn.ts')
      if (!v) return null
      return { source: v.source, ship: v.ship, front: [...T.frontOf(v.turn, [0, 0, 0])], top: [...T.topOf(v.turn, [0, 0, 0])] }
    }, pilot.pk)
    const own = await pilot.page.evaluate(async () => {
      const a = (await import('/src/store/shipAttitude.ts')).shipAtt, o = await import('/src/store/shipOrbit.ts')
      return { on: a.on, nose: [...a.nose], up: [...a.up], held: o.orbitHeld() }
    })
    return { seen, own }
  }
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0)
  const matches = (l, k = 0.97) => l.seen?.source === 'live' && l.seen.ship?.[0] === 'sailfin' && dot(l.seen.front, l.own.nose) > k && dot(l.seen.top, l.own.up) > k
  const wait = async (what, test, ms = 45_000) => {
    let last = null
    const got = await until(async () => { await near(); await follow(); last = await look(); return test(last) ? last : null }, ms)
    ok(`attitude: ${what}`, !!got, got ? { front: got.seen.front.map((n) => +n.toFixed(2)), top: got.seen.top.map((n) => +n.toFixed(2)), nose: got.own.nose.map((n) => +n.toFixed(2)), up: got.own.up.map((n) => +n.toFixed(2)) } : last)
    return got
  }
  const set = (nose, up) => pilot.page.evaluate(async ([n, u]) => { const S = await import('/src/store/shipAttitude.ts'); S.shipAttSet(n, u); S.face() }, [nose, up])
  /** The watcher, beside the pilot and looking at the ship: phone and desktop. */
  const shoot = async (name) => {
    for (const [on, width, height] of [['phone', 412, 915], ['desktop', 1440, 900]]) {
      await watcher.page.setViewportSize({ width, height })
      await follow([3, 0, 3], 0)
      await watcher.page.evaluate(async (pk) => {
        ;(await import('/src/store/hudSwitches.ts')).noHud.set(true)
        ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); window.__walk.getState().setGravity(false); window.__walk.getState().enter()
        const t = await import('/src/store/useTerrain.ts')
        for (let i = 0; i < 40 && !t.terrainSession; i++) await new Promise((r) => setTimeout(r, 250))
        if (t.terrainSession) { const w = t.terrainSession.world; for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) } t.terrainSession.version++ }
        let v = null
        for (let i = 0; i < 40 && !(v = (await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn[pk]); i++) await new Promise((r) => setTimeout(r, 250))
        if (!v) return
        // Kept on the ship as it is drawn, which goes on moving round an orbit.
        const L = (await import('/src/store/liveState.ts')).useLiveDrawn, W = await import('/src/lib/walkLook.ts'), M = (await import('/src/store/walkFluid.ts')).fluidMotion
        for (let i = 0; i < 20; i++) {
          const v = L.getState().drawn[pk], m = M()
          if (v && m.anchor) {
            const e = ['x', 'y', 'z'].map((k) => Number(v.origin[k] - m.anchor[k]) + v[k] - 0.5 - m.offset[k] * m.stepGibsons), n = Math.hypot(...e) || 1
            W.faceWalkToward({ x: e[0] / n, y: e[1] / n, z: e[2] / n })
          }
          await new Promise((r) => setTimeout(r, 200))
        }
      }, pilot.pk)
      await sleep(200); await watcher.page.screenshot({ path: `${out}/attitude-${name}-${on}.png` })
      await watcher.page.setViewportSize({ width: 390, height: 844 })
    }
  }
  await pilot.page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(0))
  const s = Math.SQRT1_2
  // Held still in each: upside down, rolled onto its side, nose straight up, nose straight down and upside down.
  for (const [name, nose, up] of [['upside down', [0, 0, 1], [0, -1, 0]], ['rolled onto its side', [s, 0, s], [-s, 0, s]], ['nose straight up', [0, 1, 0], [0, 0, -1]], ['nose straight down, its top toward +Z', [0, -1, 0], [0, 0, 1]]]) {
    await set(nose, up)
    await wait(name, (l) => l.own.on && matches(l))
    if (name === 'upside down') await shoot('upside-down')
    if (name === 'rolled onto its side') await shoot('rolled')
  }
  // A loop: nose up through the top, upside down, and on round, at 45 degrees a second, the throttle on. The watcher's
  // page notes what it draws every 50 ms, so no part of the loop falls between two looks.
  await set([0, 0, 1], [0, 1, 0])
  await pilot.page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(1))
  await watcher.page.evaluate(async (pk) => {
    const L = (await import('/src/store/liveState.ts')).useLiveDrawn, T = await import('/src/lib/live/turn.ts')
    window.__seen = []
    clearInterval(window.__note)
    window.__note = setInterval(() => { const v = L.getState().drawn[pk]; if (v?.source === 'live') { const f = T.frontOf(v.turn, [0, 0, 0]), u = T.topOf(v.turn, [0, 0, 0]); window.__seen.push([u[1], f[0] * u[0] + f[1] * u[1] + f[2] * u[2]]) } }, 50)
  }, pilot.pk)
  await pilot.page.evaluate(async () => {
    const S = await import('/src/store/shipAttitude.ts')
    clearInterval(window.__loop)
    window.__loop = setInterval(() => { S.shipTurn(0, -0.05 * 45 * Math.PI / 180); S.face() }, 50)
  })
  const end = Date.now() + 18_000
  while (Date.now() < end) { await near(); await follow(); await sleep(500) }
  const seen = await watcher.page.evaluate(() => { clearInterval(window.__note); return window.__seen })
  const inverted = seen.filter(([y]) => y < -0.9).length
  const square = seen.every(([, d]) => Math.abs(d) < 0.02)
  ok('attitude: the loop is drawn upside down over its top, the turn square all the way', seen.length > 50 && inverted > 0 && square, { seen: seen.length, inverted, lowest: Math.min(...seen.map(([y]) => y)).toFixed(2) })
  // Paused upside down at the top of the loop, for the picture.
  await pilot.page.evaluate(async () => { clearInterval(window.__loop); (await import('/src/store/useShip.ts')).setThrottle(0) })
  await set([0, 0, -1], [0, -1, 0])
  await sleep(6_000)
  await wait('stopped at the top of the loop, upside down', (l) => matches(l))
  await shoot('loop-top')
  await pilot.page.evaluate(async () => (await import('/src/store/useShip.ts')).setThrottle(0))
  await sleep(5_000)
  // Docked: a well ahead and a ring's radius below, flown into, held with its belly to the core.
  await set([0, 0, 1], [0, 1, 0])
  await pilot.page.evaluate(async () => {
    const { walkLookDirection } = await import('/src/store/walkFluid.ts'), O = await import('/src/lib/ships/orbit.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts'), { wellField } = await import('/src/store/wellHold.ts')
    const G = (await import('/src/store/useGravityWells.ts')).useGravityWells, cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const CORES = 8, ring = O.ringRadius(CORES), ahead = O.tubeShowAt(CORES) - 4, f = walkLookDirection().forward
    const at = { x: cs.cursor.x + BigInt(Math.round(f.x * ahead)), y: cs.cursor.y + BigInt(Math.round(f.y * ahead - ring)), z: cs.cursor.z + BigInt(Math.round(f.z * ahead)) }
    const w = { at, plane: cs.plane, cores: CORES, strength: '1', placed: 1, createdAt: 1, out: false, owner: 'live-attitude', id: 'live-attitude' }
    const keep = () => {
      wellField.set([{ key: `${placementKey(w)}|1`, at, plane: cs.plane, cores: CORES, strength: 1, instant: true }], performance.now())
      if (G.getState().owners[0]?.wells[0] !== w) G.setState((s) => ({ owners: [{ owner: 'live-attitude', wells: [w] }], version: s.version + 1 }))
    }
    clearInterval(window.__keep); keep(); window.__keep = setInterval(keep, 50)
    ;(await import('/src/store/useShip.ts')).setThrottle(1)
  })
  const orbit = () => pilot.page.evaluate(async () => {
    const o = await import('/src/store/shipOrbit.ts'), w = (await import('/src/store/walkFluid.ts')).fluidMotion(), a = window.__wellAt
    return { held: o.orbitHeld(), fade: +o.orbitTube.fade.toFixed(2), edge: +o.orbitTube.edge.toFixed(1), R: o.orbitTube.R, speed: +(Math.hypot(w.velocity.x, w.velocity.y, w.velocity.z) * w.stepGibsons).toFixed(1), seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null, walking: window.__store.getState().walking }
  })
  const trail = []
  const held = await until(async () => { await near(); await follow(); const o = await orbit(); if (trail.length < 40) trail.push(o); return o.held }, 90_000)
  ok('attitude: held in a parking orbit', !!held, held ? '' : trail.filter((_, i) => i % 4 === 0))
  if (held) {
    await sleep(3_000)
    await wait('docked: drawn as it is held, belly to the core', (l) => l.own.held && matches(l, 0.95))
    await shoot('docked')
  }
  await pilot.page.evaluate(() => { clearInterval(window.__keep); clearInterval(window.__loop) })
  const live = r.log.filter((e) => e.kind === LIVE)
  ok('attitude: no live message names a player', live.length > 0 && live.every((e) => e.pubkey !== pilot.pk && e.pubkey !== watcher.pk), live.length)
  for (const d of [pilot, watcher]) ok(`attitude: ${d.name}: no errors in the console`, d.errors.length === 0, [...new Set(d.errors)].slice(0, 4))
  await pilot.ctx.close(); await watcher.ctx.close()
}

const only = process.env.ONLY
if (process.env.OLD && (!only || only === 'old')) await beside(process.env.OLD.replace(/\/$/, ''))
if (!only || only === 'ships') await ships()
if (!only || only === 'attitude') await attitude()
if (!only || only === 'wall') await wall()
if (!only || only === 'quiet') await quiet()
if (!only || only === 'settings') await settings()
if (!only || only === 'takes') await meet(true)
if (!only || only === 'refuses') await meet(false)
await browser.close()
process.exit(bad ? 1 : 0)
