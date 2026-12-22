/**
 * live-crowd.mjs: what 1, 5 and 20 live people near you cost, and how they look.
 *
 * One page of the app, at a phone's shape with its processor slowed, and round it people who are not there: each a
 * throwaway key with the app's own link (src/lib/live/link.ts), its own seals and signatures, talking to a relay that is
 * this script. Nothing leaves this machine.
 *
 * | Case | The people near |
 * |---|---|
 * | today | in the presence list, moving with their chains alone: as they are drawn now |
 * | walk | live, walking in circles, turning their heads, a tool or a block in hand |
 * | bare | live, walking the same way with empty hands: what the tools cost is the difference |
 * | ships | live, half in a Skiff and half in a Sailfin, climbing and diving, the afterburner on and off |
 *
 * For each: the page's script time a frame and a second, the part of it that is live movement (from a profile), the draw
 * calls and triangles a frame. Every case is measured ROUNDS times, in turn, and the middle one is told.
 *
 *   node scripts/live-crowd.mjs http://localhost:5317 <out dir>     SLOW=4  ROUNDS=3  SECONDS=12  ONLY=pictures|cost
 *     NEAR=20  CASES=today,walk runs only those; WHERE=1 prints where the time goes, file by file; NAME=before names the pictures
 */
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { finalizeEvent, generateSecretKey, getPublicKey, matchFilter, nip19, verifyEvent } from 'nostr-tools'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const url = (process.argv[2] ?? 'http://localhost:5317').replace(/\/$/, ''), OUT = process.argv[3] ?? '/tmp/live-crowd'
const SLOW = Number(process.env.SLOW ?? 4), ROUNDS = Number(process.env.ROUNDS ?? 3), SECONDS = Number(process.env.SECONDS ?? 12), ONLY = process.env.ONLY, WHERE = process.env.WHERE === '1', NAME = process.env.NAME ? `-${process.env.NAME}` : ''
const NEARS = (process.env.NEAR ?? '1,5,20').split(',').map(Number), HOWS = (process.env.CASES ?? 'today,walk,ships').split(',')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//, LIVE = 23335
let bad = 0
const ok = (name, pass, detail) => { if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`) }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-crowd-'))
await build({ entryPoints: [new URL('./live-crowd.entry.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: path.join(dir, 'town.mjs'), logLevel: 'error', define: { 'import.meta.env': '{}' } })
const { LiveLink, regionKeyAt } = await import(path.join(dir, 'town.mjs'))

// ---------- The relay ----------
const store = [], subs = new Set()
let fromPage = 0, toPage = 0, toPageBytes = 0
const same = (f, e) => matchFilter(f, e)
function hand(ev) {
  for (const s of [...subs]) if (s.filters.some((f) => same(f, ev))) s.give(ev)
}
const serve = (ws) => {
  if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
  const mine = new Map(), end = (id) => { subs.delete(mine.get(id)); mine.delete(id) }
  ws.onClose(() => { for (const id of [...mine.keys()]) end(id) })
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') {
      const [, id, ...filters] = m
      end(id)
      for (const ev of store.filter((e) => filters.some((f) => same(f, e))).slice(0, 500)) ws.send(JSON.stringify(['EVENT', id, ev]))
      ws.send(JSON.stringify(['EOSE', id]))
      const s = { filters, give: (ev) => { const t = JSON.stringify(['EVENT', id, ev]); if (ev.kind === LIVE) { toPage++; toPageBytes += t.length } ws.send(t) } }
      mine.set(id, s); subs.add(s)
    } else if (m[0] === 'CLOSE') end(m[1])
    else if (m[0] === 'EVENT') { const ev = m[1]; if (ev.kind === LIVE) fromPage++; else if (ev.kind < 20_000 || ev.kind >= 30_000) store.push(ev); ws.send(JSON.stringify(['OK', ev.id, true, ''])); hand(ev) }
    else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
}

// ---------- The people ----------
const rooms = new Map()
const roomKey = async (b) => { const id = `${b.x},${b.y},${b.z}`; if (!rooms.has(id)) { const k = regionKeyAt(b, 12, 14); rooms.set(id, { lookupId: k.lookupId, key: k.key }) } return rooms.get(id) }
const HANDS = ['tool:compiler', 'tool:missile', 'block:5', '']
let centre = null, plane = 0, how = 'none', count = 0, close = false
/** Where person `i` is at `t` seconds, which way they look, and what they carry. */
function pose(i, t) {
  const ship = how === 'ships', r = close ? 4 + (i % 5) * 2.2 : 8 + (i % 7) * 4, at = i * 2.399, speed = ship ? 16 : 6
  const a = close ? at + Math.sin(t * 0.25 + i) * 0.35 : at + (t * speed) / r, out = close ? -1 : 1
  const climb = ship ? Math.sin(t * 0.6 + i) * 0.5 : 0
  const x = Math.cos(a) * r, z = Math.sin(a) * r * out - (close ? 6 : 0), y = ship ? 2 + (i % 4) * 1.7 + Math.sin(t * 0.6 + i) * 3 : 0
  const look = [-Math.sin(a) * Math.cos(climb), Math.sin(climb), Math.cos(a) * Math.cos(climb) * out]
  const step = 1 + (Math.floor(t / 4 + i) % 3), burn = Math.floor(t / 5 + i) % 3 === 0 ? 100 : 0
  return { x, y, z, look, mode: ship ? 3 : 0, item: ship || how === 'bare' ? '' : HANDS[(i + Math.floor(t / 7)) % HANDS.length], ship: ship ? [i % 2 ? 'skiff' : 'sailfin', step, burn] : null }
}
const people = Array.from({ length: 20 }, (_, i) => {
  const sk = generateSecretKey(), id = getPublicKey(sk), kept = {}, mine = { i, id }
  mine.link = new LiveLink({
    nowS: () => Date.now() / 1000, clock: () => 0, pause: () => true, here: () => true, stands: () => true, silent: () => true, may: () => i < count && how !== 'none' && how !== 'today',
    publish: async (ev) => { hand(ev); return 'ok' },
    subscribe: (ids, on) => { const s = { filters: [{ kinds: [LIVE], '#d': ids }], give: (ev) => on.event(ev) }; subs.add(s); queueMicrotask(on.ready); return () => subs.delete(s) },
    roomKey, store: { read: async () => kept, write: (who, k) => { if (k) kept[who] = k; else delete kept[who] } },
    sign: async (t) => finalizeEvent(t, sk), signSession: (t, secret) => finalizeEvent(t, secret), verify: verifyEvent, heard: () => {},
  })
  return mine
})
const T0 = Date.now()
const ticking = setInterval(() => {
  if (!centre) return
  const now = performance.now(), t = (Date.now() - T0) / 1000, here = how === 'none' || how === 'today' ? 0 : count
  // Somebody not in this case is a tab nobody looks at: it sleeps, and asks who is here when it is back.
  for (const p of people.slice(here)) p.link.sleep(now)
  for (const p of people.slice(0, here)) {
    const q = pose(p.i, t)
    p.link.frame(p.id, { t: Date.now(), origin: centre, x: q.x, y: q.y, z: q.z, mode: q.mode, plane, look: q.look, up: [0, 1, 0], item: q.item, ship: q.ship }, true, now)
  }
}, 50)

// ---------- The page ----------
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const mySk = generateSecretKey(), me = getPublicKey(mySk), nsec = nip19.nsecEncode(mySk)
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(blob|data):/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, serve)
await ctx.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '1'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  const n = window.__drawn = { draws: 0, tris: 0, frames: 0 }
  const G = window.WebGL2RenderingContext?.prototype
  if (G) for (const [name, at] of [['drawArrays', 2], ['drawElements', 1], ['drawArraysInstanced', 2], ['drawElementsInstanced', 1]]) {
    const real = G[name]
    G[name] = function (...a) { n.draws++; const t = a[0] === 4 ? (a[at] / 3) * (/Instanced/.test(name) ? a[a.length - 1] : 1) : 0; if (Number.isFinite(t)) n.tris += t; return real.apply(this, a) }
  }
  let was = 0; const f = () => { if (n.draws !== was) { was = n.draws; n.frames++ } requestAnimationFrame(f) }; requestAnimationFrame(f)
}, [me, nsec])
const page = await ctx.newPage()
page.setDefaultTimeout(180_000)
page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) ok('page error', false, e.message) })
page.on('console', (m) => { if (m.type() === 'error' && /live movement|shader|not a number/i.test(m.text())) ok('console', false, m.text().slice(0, 300)) })
try {
  await page.goto(`${url}/?ship=1`, { waitUntil: 'load', timeout: 180_000 })
  await page.waitForFunction(() => window.__store && window.__walk); await sleep(8_000)
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2_000 }).catch(() => {})
  centre = await page.evaluate(async () => {
    ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true })
    window.__walk.getState().setGravity(false)
    const s = window.__store.getState()
    if (!s.genesisId) window.__store.setState({ genesisId: 'f'.repeat(64) })
    window.__store.setState({ scaleExp: 0 }); window.__walk.getState().enter()
    const p = window.__store.getState().position
    return [p.x, p.y, p.z, window.__store.getState().headPlane].map(String)
  })
  plane = Number(centre[3])
  centre = { x: BigInt(centre[0]), y: BigInt(centre[1]), z: BigInt(centre[2]) }
  console.log('standing, walking:', await page.evaluate(() => ({ walking: window.__store.getState().walking, plane: window.__store.getState().headPlane, live: window.__store.getState().live })))

  /** The people's chains, as their moves would bring them: where each is now, once every 5 s. */
  let moved = 0
  const chains = async () => {
    const t = (Date.now() - T0) / 1000, list = people.slice(0, how === 'none' ? 0 : count).map((p) => { const q = pose(p.i, t); return [p.id, String(centre.x + BigInt(Math.floor(q.x))), String(centre.y + BigInt(Math.floor(q.y))), String(centre.z + BigInt(Math.floor(q.z)))] })
    moved++
    await page.evaluate(async ([list, n]) => {
      const P = (await import('/src/store/usePresence.ts')).usePresence, plane = window.__store.getState().headPlane
      P.setState({ people: Object.fromEntries(list.map(([pk, x, y, z], i) => [pk, { pubkey: pk, position: { x: BigInt(x), y: BigInt(y), z: BigInt(z) }, plane, lastActive: Math.floor(Date.now() / 1000), type: 'hop', checkedAt: Date.now(), actionId: (n * 100 + i).toString(16).padStart(64, '0') }])) })
    }, [list, moved])
  }
  const shown = () => page.evaluate(async () => {
    const d = Object.values((await import('/src/store/liveState.ts')).useLiveDrawn.getState().drawn), L = (await import('/src/store/liveState.ts')).liveNow().link
    let ships = 0; window.__scene?.traverse((o) => { if (o.isMesh && o.material?.uniforms?.uLen) { let v = true; for (let p = o; p; p = p.parent) v &&= p.visible; if (v) ships++ } })
    return { live: d.filter((v) => v.source === 'live').length, ships: d.filter((v) => v.ship).map((v) => v.ship[0]).sort().join(' '), fires: ships, held: d.map((v) => v.item).filter(Boolean).length, link: L && { state: L.state, near: L.nearCount, ...L.counts } }
  })
  const set = async (h, n) => { how = h; count = n; await chains(); for (let i = 0; i < 2; i++) { await sleep(4_000); await chains() } }
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  /** The time of a profile under any function of live movement, in frames and out of them, ms. */
  const liveOf = (p) => {
    const by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map(); for (const n of p.nodes) for (const c of n.children ?? []) up.set(c, n.id)
    const self = new Map(); p.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (p.timeDeltas[i] ?? 0) / 1000))
    let frame = 0, rest = 0, all = 0; const top = new Map()
    for (const [id, ms] of self) {
      const names = []; let live = null
      for (let n = id; n; n = up.get(n)) { const f = by.get(n).callFrame; names.push(f.functionName); if (/\/src\/(lib\/live|scene\/live|store\/liveState|lib\/fastVerify)/.test(f.url)) live = `${f.functionName || '(anonymous)'} ${f.url.replace(/.*\/src\//, '').replace(/\?.*/, '')}` }
      if (by.get(id).callFrame.functionName === '(idle)') continue
      all += ms
      if (!live) continue
      top.set(live, (top.get(live) ?? 0) + ms)
      // Drawn, or in the scene's frame; everything else came from a message, a timer or a promise.
      if (/^(LiveStep|LiveSelf|LiveCarried|Carried|ShipBody|BuiltBody|PlainBody|HeldThing|stepLive|useBodyFrame)/.test(live) || /scene\/live/.test(live) || names.some((f) => f === 'stepLivePeople' || f === 'stepLiveSelf')) frame += ms; else rest += ms
    }
    return { frame, rest, all, top: [...top].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${v.toFixed(0)} ${k}`) }
  }

  /** Where a profile's time goes, ms a frame: by the app's file nearest the work, and by the function doing it. */
  const where = (title, p, frames) => {
    const by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map(); for (const n of p.nodes) for (const c of n.children ?? []) up.set(c, n.id)
    const files = new Map(), selfs = new Map(), whole = new Map()
    const short = (f) => `${f.functionName || '(anonymous)'} ${f.url.replace(/.*\/(src|deps)\//, '').replace(/\?.*/, '')}:${f.lineNumber + 1}`
    const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v)
    p.samples.forEach((id, i) => {
      const ms = (p.timeDeltas[i] ?? 0) / 1000 / frames, leaf = by.get(id).callFrame
      if (leaf.functionName === '(idle)' || leaf.functionName === '(program)') return
      add(selfs, short(leaf), ms)
      let file = null; const met = new Set()
      for (let n = id; n; n = up.get(n)) { const f = by.get(n).callFrame, k = short(f); if (!met.has(k)) { met.add(k); add(whole, k, ms) } if (!file && /\/src\//.test(f.url)) file = f.url.replace(/.*\/src\//, '').replace(/\?.*/, '') }
      add(files, file ?? (leaf.url ? leaf.url.replace(/.*\//, '').replace(/\?.*/, '') : leaf.functionName), ms)
    })
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(3)} ${k}`).join('\n      ')
    console.log(`WHERE ${title}\n   files\n      ${top(files, 28)}\n   itself\n      ${top(selfs, 40)}\n   with all it calls\n      ${top(whole, 60)}`)
  }
  if (ONLY !== 'pictures') {
    await page.setViewportSize({ width: 130, height: 282 })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
    const CASES = [['none', 0], ...HOWS.flatMap((h) => NEARS.map((n) => [h, n]))], got = new Map()
    for (let r = 0; r < ROUNDS; r++) for (const [h, n] of r % 2 ? [...CASES].reverse() : CASES) {
      await set(h, n)
      const s = await shown()
      if (r === 0 || s.live !== (h === 'none' || h === 'today' ? 0 : n)) ok(`round ${r + 1} ${h} ${n}: as many drawn live as there are`, s.live === (h === 'none' || h === 'today' ? 0 : n) && (h !== 'ships' || (s.ships.split(' ').length === n && s.fires === n)), s)
      const a = await metric(), d0 = await page.evaluate(() => ({ ...window.__drawn })), m0 = toPage, b0 = toPageBytes, t0 = Date.now()
      await cdp.send('Profiler.start')
      while (Date.now() - t0 < SECONDS * 1000) { await sleep(5_000); await chains() }
      const { profile } = await cdp.send('Profiler.stop')
      const b = await metric(), d1 = await page.evaluate(() => ({ ...window.__drawn })), s1 = (b.Timestamp - a.Timestamp), f = Math.max(1, d1.frames - d0.frames), l = liveOf(profile)
      const row = { frames: f, seconds: s1, scriptPerFrame: ((b.ScriptDuration - a.ScriptDuration) * 1000) / f, liveFrame: l.frame / f, livePerS: l.rest / s1, draws: (d1.draws - d0.draws) / f, tris: (d1.tris - d0.tris) / f, msgs: (toPage - m0) / s1, kB: (toPageBytes - b0) / s1 / 1024, heap: b.JSHeapUsedSize / 1e6 }
      if (WHERE) where(`round ${r + 1} ${h} ${n}`, profile, f)
      const k = `${h} ${n}`; got.set(k, [...(got.get(k) ?? []), row])
      console.log(`round ${r + 1} ${k}: ${Object.entries(row).map(([a, v]) => `${a} ${v.toFixed(2)}`).join('  ')}${r === 0 && l.top.length ? `\n    ${l.top.join(' | ')}` : ''}`)
    }
    const mid = (rows, k) => { const v = rows.map((r) => r[k]).sort((a, b) => a - b); return v[v.length >> 1] }
    console.log(`\nMIDDLE OF ${ROUNDS}, processor ${SLOW}x slowed\ncase        script/frame  live/frame  live messages/s(ms)  draws  triangles  msgs/s  kB/s`)
    for (const [k, rows] of got) console.log(`${k.padEnd(10)}  ${mid(rows, 'scriptPerFrame').toFixed(2).padStart(10)}  ${mid(rows, 'liveFrame').toFixed(3).padStart(9)}  ${mid(rows, 'livePerS').toFixed(2).padStart(14)}  ${mid(rows, 'draws').toFixed(1).padStart(8)}  ${mid(rows, 'tris').toFixed(0).padStart(8)}  ${mid(rows, 'msgs').toFixed(1).padStart(6)}  ${mid(rows, 'kB').toFixed(1).padStart(5)}`)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await page.screenshot({ path: `${OUT}/cost-view.png`, timeout: 120_000 })
  }
  if (ONLY !== 'cost') {
    close = true
    await page.evaluate(async () => { (await import('/src/store/hudSwitches.ts')).noHud.set(true); (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0.12, z: -1 }) })
    for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
      await page.setViewportSize({ width, height })
      for (const [h, n] of [['walk', 5], ['walk', 20], ['ships', 5], ['ships', 20]]) { await set(h, n); const s = await shown(); ok(`${name} ${h} ${n}: drawn live`, s.live === n, s); await page.screenshot({ path: `${OUT}/${name}-${h}-${n}${NAME}.png`, timeout: 120_000 }) }
    }
  }
  ok('the page told of itself', fromPage > 0, fromPage)
} catch (e) { ok('the run', false, e.message.split('\n')[0]); await page.screenshot({ path: `${OUT}/failed.png` }).catch(() => {}) }
clearInterval(ticking)
await browser.close()
fs.rmSync(dir, { recursive: true })
console.log(bad ? `${bad} FAILED` : 'all ok')
process.exit(bad ? 1 : 0)
