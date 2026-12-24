// Throwaway: how long after mining the block's change and its count are both stored, and what is left when the page
// goes in between. Two devices of one throwaway key, the relay is this script (nothing leaves the machine).
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { finalizeEvent, getPublicKey, nip19, matchFilters } from 'nostr-tools'
const URL0 = process.argv[2], OUT = process.argv[3] ?? 'shots', KILLS = Number(process.env.KILLS ?? 0), RATE = Number(process.env.RATE ?? 1), N = Number(process.env.N ?? 24)
mkdirSync(OUT, { recursive: true })
const lines = [], say = (...a) => { const l = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); lines.push(l); writeFileSync(`${OUT}/close.txt`, lines.join('\n') + '\n') }
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sk = new Uint8Array(32).fill(11), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk), GLOW = 42
const limit = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms} ms`)), ms))])
const events = []
const address = (e) => (e.kind >= 30000 && e.kind < 40000 ? `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : e.kind >= 10000 && e.kind < 20000 || e.kind === 0 || e.kind === 3 ? `${e.kind}:${e.pubkey}` : e.id)
const take = (e) => { const i = events.findIndex((x) => address(x) === address(e)); if (i >= 0) { if (events[i].created_at > e.created_at) return; events.splice(i, 1) } events.push(e) }
async function device(name) {
  const dir = `/tmp/close-${name}-${process.pid}`
  const ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 390, height: 844 }, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') { for (const e of events.filter((e) => matchFilters(m.slice(2), e))) ws.send(JSON.stringify(['EVENT', m[1], e])); ws.send(JSON.stringify(['EOSE', m[1]])) }
      else if (m[0] === 'EVENT') { take(m[1]); ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }
    })
  })
  await ctx.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '1'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* not this page */ }
    const w = window
    w.__at = {}; w.__freeze = null
    w.__net = (raw) => { try { const l = JSON.parse(raw), d = l.rec.devices[l.device] ?? {}; return (d.a?.[42] ?? 0) - (d.s?.[42] ?? 0) } catch { return NaN } }
    const real = IDBDatabase.prototype.transaction
    const put = IDBObjectStore.prototype.put, what = new WeakMap()
    IDBObjectStore.prototype.put = function (v, k) {
      const l = what.get(this.transaction)
      if (l) { const key = String(v?.key ?? ''); if (this.name === 'ops') l.add('change'); else if (key.startsWith('onosendai:inventory:')) l.add(w.__want !== undefined && w.__net(v.value) === w.__want ? 'count' : 'other'); else if (/\|(inventory|bag|counts)/.test(key)) l.add('row') }
      return k === undefined ? put.call(this, v) : put.call(this, v, k)
    }
    IDBDatabase.prototype.transaction = function (...a) {
      const tx = real.apply(this, a)
      if (a[1] === 'readwrite') {
        what.set(tx, new Set())
        tx.addEventListener('complete', () => { for (const x of what.get(tx)) { w.__at[x] ??= performance.now(); if (w.__freeze === x && (x === 'count' ? !w.__at.change : x === 'change' ? !w.__at.count : !w.__at.count)) for (;;); } })
      }
      return tx
    }
    const raf = w.requestAnimationFrame.bind(w)
    w.requestAnimationFrame = (f) => raf((t) => { if (w.__still) setTimeout(() => w.requestAnimationFrame(f), 300); else f(t) })
  }, [pk, ns])
  return { name, ctx, dir }
}
async function open(d) {
  const page = await d.ctx.newPage()
  page.setDefaultTimeout(240_000)
  page.on('pageerror', (e) => say(d.name, 'page error', e.message.slice(0, 200)))
  await page.goto(URL0, { waitUntil: 'load' }); await page.waitForTimeout(6000)
  if (!events.some((e) => e.kind === 3333)) {
    const tpl = await limit(page.evaluate(async ([pk, t]) => (await import('/src/lib/events.ts')).spawnTemplate(pk, t), [pk, Math.floor(Date.now() / 1000) - 60]), 60_000, 'spawn')
    take(finalizeEvent(tpl, sk))
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(6000)
  }
  for (let i = 0; i < 40; i++) {
    const ok = await limit(page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const t = await import('/src/store/useTerrain.ts'), share = await import('/src/store/terrainShare.ts')
      if (!t.terrainSession) { (await import('/src/store/padMode.ts')).enterTerrainMode(); (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false) }
      const s = t.terrainSession
      if (!s) return 'no session'
      if (s.kept !== 'ready' || !s.world.slots.length) return `kept ${s.kept}`
      const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts'), h = t.headNow(), key = chunkKey(chunkOf(h.x, h.y, h.z, s.plane))
      window.__t = t; window.__share = share; window.__key = key
      if (!s.world.slotByKey(key)?.surveyed) { await t.useTerrain.getState().survey(key); return 'surveying' }
      if (!s.world.slotByKey(key)?.blocks) return 'no blocks'
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      if (!cs.getState().live) cs.setState({ live: true })
      if (!window.__named) {
        const { spawnTemplate } = await import('/src/lib/events.ts')
        window.__named = await cs.getState().signEvent(spawnTemplate(cs.getState().identity.pubkey, Math.floor(Date.now() / 1000)))
        return { ev: window.__named }
      }
      await share.confirmTags?.()
      return share.shownFromCopy(key) ? 'only the copy' : true
    }), 60_000, 'ready').catch((e) => String(e.message).slice(0, 160))
    if (ok === true) return page
    if (ok?.ev) { events.push(ok.ev); say(d.name, 'named', ok.ev.tags.map((t) => t[0]).join(',')); continue }
    if (i % 4 === 0) say(d.name, 'waiting:', ok)
    await page.waitForTimeout(2500)
  }
  await page.screenshot({ path: `${OUT}/${d.name}-not-ready.png` })
  throw new Error(`${d.name} not ready`)
}
/** Air cells in reach, the same on both devices: in whole coordinates. */
const airCells = (page, n) => page.evaluate((n) => {
  const s = __t.terrainSession, [hx, hy, hz] = __t.offsetOf(s, __t.headNow()), out = [], o = s.world.origin
  for (let r = 2; r <= 5; r++) for (let x = -r; x <= r; x++) for (let y = -2; y <= 4; y++) for (let z = -r; z <= r; z++) {
    if (Math.max(Math.abs(x), Math.abs(z)) !== r || out.length >= n) continue
    const c = [hx + x, hy + y, hz + z]
    if (s.world.locate(...c)?.slot?.key === __key && s.world.blockCs(...c) === 0) out.push([String(o.x + BigInt(c[0])), String(o.y + BigInt(c[1])), String(o.z + BigInt(c[2]))])
  }
  return out
}, n)
const put = (page, cells) => page.evaluate(async ([cells, id]) => {
  const T = __t.useTerrain.getState, s = __t.terrainSession, o = s.world.origin, no = []
  T().carry(id, cells.length)
  if (!T().inventory.hotbar.includes(id)) T().assignSlot(id, 8)
  for (const a of cells) { T().selectSlot(T().inventory.hotbar.indexOf(id)); const c = a.map((v, i) => Number(BigInt(v) - [o.x, o.y, o.z][i])); if (!T().place(null, { cell: c, eye: null })) no.push(T().message) }
  await new Promise((r) => setTimeout(r, 1500)); await __share.flush('test'); await new Promise((r) => setTimeout(r, 2500))
  return no
}, [cells, GLOW])
const at = (page, a) => page.evaluate((a) => { const o = __t.terrainSession.world.origin; return { block: __t.terrainSession.world.blockCs(...a.map((v, i) => Number(BigInt(v) - [o.x, o.y, o.z][i]))), bag: __t.useTerrain.getState().inventory.counts[42] ?? 0 } }, a)
const hear = (page) => page.evaluate(async () => { for (let i = 0; i < 2; i++) { await __share.readNear(true); await new Promise((r) => setTimeout(r, 700)) } })
/** Mine or place one, and when each part was stored (ms after the tap). `load`: nothing, a real blast just before, or the terrain database held busy that many ms. */
const doOne = (page, a, how, load, freeze = null) => page.evaluate(async ([a, how, load, freeze]) => {
  const s = __t.terrainSession, o = s.world.origin, c = a.map((v, i) => Number(BigInt(v) - [o.x, o.y, o.z][i])), T = __t.useTerrain.getState
  if (how === 'place') T().selectSlot(T().inventory.hotbar.indexOf(42))
  let blasted = 0
  if (load === 'blast') {
    const [hx, hy, hz] = __t.offsetOf(s, __t.headNow()), cells = []
    window.__d = (window.__d ?? 1) + 1
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = -8; y <= -1; y++) cells.push([hx + x, hy + y, hz + z])
    const want = cells.filter((p) => s.world.blockCs(...p) > 0).slice(0, 343)
    blasted = T().blast(want).length
  } else if (load > 0) {
    const tx = s.db.transaction(['ops', 'layers', 'meta'], 'readwrite'), st = tx.objectStore('meta'), end = performance.now() + load
    const again = () => { if (performance.now() < end) st.get('nothing').onsuccess = again }
    again()
  }
  const sync = await import('/src/store/inventorySync.ts'), me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  window.__want = undefined; window.__at = {}; window.__freeze = freeze
  // The load's own change is not the one asked for: only what is stored once this one was made.
  const seen = window.__at, t0 = performance.now()
  const did = how === 'place' ? T().place(null, { cell: c, eye: null }) : T().mine({ cell: c, normal: [0, 1, 0], distance: 1 })
  window.__want = window.__net(JSON.stringify(sync.localFor(me)))
  const done = performance.now(), k = s.world.locate(...c).cell
  const p = [...s.pending.values()].flat().find((q) => q.change.cell === k && q.state)
  let hole = null
  for (let i = 0; i < 900 && !((hole !== null || !p) && (seen.count || performance.now() - t0 > 4000)); i++) { await new Promise((r) => setTimeout(r, 1)); if (p && !p.state && hole === null) hole = performance.now() }
  const n = (x) => (x ? +(x - t0).toFixed(1) : null)
  return { did, said: did ? '' : T().message, blasted, tap: +(done - t0).toFixed(1), hole: n(hole), count: n(seen.count), other: n(seen.other) }
}, [a, how, load, freeze])
const pct = (l, q) => { const s = l.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null }
const sum = (l) => `median ${pct(l, 0.5)}, 90% ${pct(l, 0.9)}, most ${pct(l, 1)} (${l.filter((x) => x !== null).length} of ${l.length})`

setTimeout(() => { say('out of time'); process.exit(3) }, 31 * 60_000).unref()
process.on('unhandledRejection', (e) => { say('failed', String(e?.stack ?? e).slice(0, 400)); process.exit(2) })
const two = await device('two')
let p2 = await open(two)
const cells = await airCells(p2, N * 6 + 40)
say('cells', cells.length)
const placed = cells.slice(0, cells.length / 2 | 0), air = cells.slice(cells.length / 2 | 0)
say('placed, refused:', await put(p2, placed))
await p2.evaluate(async (n) => { __t.useTerrain.getState().carry(42, n) ; await new Promise((r) => setTimeout(r, 1500)) }, air.length + 5)
if (RATE > 1) await (await two.ctx.newCDPSession(p2)).send('Emulation.setCPUThrottlingRate', { rate: RATE })
const list = { mine: placed, place: air }, next = { mine: 0, place: 0 }
if (!KILLS) for (const load of [0, 'blast', 300]) for (const how of ['mine', 'place']) {
  const got = []
  for (let i = 0; i < (load === 'blast' ? 1 : N) && next[how] < list[how].length; i++) { got.push(await doOne(p2, list[how][next[how]++], how, load)); await p2.waitForTimeout(700) }
  const first = got.filter((g) => g.hole !== null && g.count !== null && g.count < g.hole).length
  say(`TIMES ${how}, load ${load}, cpu ${RATE}x: done ${got.filter((g) => g.did).length}/${got.length}, blasted ${got[0]?.blasted} | block stored ${sum(got.map((g) => g.hole))} | count stored ${sum(got.map((g) => g.count))} | COUNT FIRST ${first} times`)
  say('  each', got.map((g) => [g.tap, g.hole, g.count, g.other, g.said]))
}
for (let k = 0; k < KILLS; k++) for (const how of ['mine', 'place']) {
  const a = list[how][next[how]++]
  if (!a) continue
  const was = await at(p2, a)
  const mode = process.env.FREEZE ?? 'count'
  // held: closed while the database is still busy. count, change: closed the moment that is stored and the other is not.
  const went = doOne(p2, a, how, mode === 'held' ? 1500 : 300, mode === 'held' ? null : mode).then((r) => r, () => 'gone')
  if (mode === 'held') await new Promise((r) => setTimeout(r, 900))
  const answered = mode === 'held' ? 'held' : await Promise.race([went, new Promise((r) => setTimeout(() => r('frozen'), 12_000))])
  const cdp = await two.ctx.newCDPSession(p2).catch(() => null)
  cdp?.send('Page.crash').catch(() => {}); await new Promise((r) => setTimeout(r, 1500)); await Promise.race([p2.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))])
  p2 = await open(two)
  const now = await at(p2, a), off = now.bag + +(now.block === GLOW) - was.bag - +(was.block === GLOW)
  const moved = now.block !== was.block
  say(`GONE ${how}, ${mode}: ${typeof answered === 'string' ? answered : 'NEVER ONLY ONE STORED ' + JSON.stringify(answered)} | before ${JSON.stringify(was)} after ${JSON.stringify(now)} | the change ${moved ? 'stands' : 'is undone'} | ${off === 0 ? 'right' : off > 0 ? 'ONE TOO MANY' : 'LOST'}`)
}
await two.ctx.close()
process.exit(0)
