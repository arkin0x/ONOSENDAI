/**
 * town-speed.mjs: how long a made-up town takes to stand, two versions of the app side by side on one machine.
 *
 * The versions are whole copies of the app in one/ and two/ (the names of what they are: ONE, TWO). Each is served by its own dev
 * server, and walked into three times in a fresh browser, by turns: a step every third of a second, whatever has been found
 * by then. Everything is made here with throwaway keys and answered by an in-memory relay: nothing reaches a relay.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { finalizeEvent, getPublicKey, matchFilter } from 'nostr-tools'
import { createServer } from 'vite'
import { launch } from './smoke-lib.mjs'

const OUT = process.argv[3] ?? 'shots'
const WALKS = Number(process.env.WALKS ?? 3)
mkdirSync(OUT, { recursive: true })

/** Counts calls, the same in both copies: how often a bag was opened, an entry that refers to an object read, and something decrypted. */
const COUNTED = [['/src/lib/hidden.ts', /export async function unbag\([^\n]*\{\n/, 'bags'], ['/src/lib/hidden.ts', /\nasync function fromReference\([^\n]*\{\n/, 'entries'], ['/src/lib/shardCrypto.ts', /export async function decryptForRegion\([^{]*\{\n/, 'decrypts']]
const counter = () => ({
  name: 'count-calls', enforce: 'pre',
  transform(code, id) {
    let out = code
    for (const [file, line, name] of COUNTED) if (id.split('?')[0].endsWith(file)) {
      if (!line.test(out)) throw new Error(`nothing to count for ${name}`)
      out = out.replace(line, (m) => `${m}  ;(globalThis.__calls ??= {})['${name}'] = (globalThis.__calls['${name}'] ?? 0) + 1\n`)
    }
    return out === code ? null : { code: out, map: null }
  },
})
async function serve(dir, port) {
  // The app names files of this package by their path from its own folder.
  mkdirSync(resolve(dir, 'node_modules'), { recursive: true })
  try { symlinkSync(resolve('node_modules/cyberspace-core'), resolve(dir, 'node_modules/cyberspace-core')) } catch { /* there */ }
  const server = await createServer({ configFile: resolve(dir, 'vite.config.ts'), root: resolve(dir), logLevel: 'error', plugins: [counter()], server: { port, strictPort: true, hmr: false, fs: { strict: false } } })
  await server.listen()
  return server
}
const versions = [{ name: process.env.ONE ?? 'one', dir: 'one', port: 5191 }, { name: process.env.TWO ?? 'two', dir: 'two', port: 5192 }]
for (const v of versions) { v.server = await serve(v.dir, v.port); v.url = `http://localhost:${v.port}/`; v.runs = [] }
for (const v of versions) for (const f of ['src/lib/hidden.ts', 'src/lib/shardCrypto.ts']) { const t = await (await fetch(v.url + f)).text(); if (!t.includes('__calls')) throw new Error(`${v.name}: ${f} is not counted`) }
if (process.env.SERVE_ONLY) {
  for (const v of versions) {
    let bad = 0, n = 0
    for (const f of readdirSync(join(v.dir, 'src'), { recursive: true }).map(String)) {
      if (!/\.tsx?$/.test(f) || /__tests__|(^|\/)test\/|\.d\.ts$/.test(f)) continue
      n++
      try { await v.server.transformRequest(`/src/${f}`) } catch (e) { bad++; console.log(v.name, f, String(e.message).slice(0, 160)) }
    }
    console.log(`${v.name}: ${n} files served, ${bad} not`)
  }
  process.exit(0)
}

// The app's own code for writing bags, bundled for node.
const lib = join(mkdtempSync(join(tmpdir(), 'town-bags-')), 'lib.mjs')
await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'ts', contents: `
      export { bagTemplate, messageInnerTemplate, referenceTo, shardInnerTemplate } from './src/lib/hidden'
      export { regionKeyAt, encryptForRegion } from './src/lib/shardCrypto'
      export { positionHex } from './src/lib/events'
      export { coordToXyz } from 'cyberspace-core'
      export { newShard, toPayload } from 'sno-core/shards'`,
  },
  bundle: true, platform: 'node', format: 'esm', outfile: lib, logLevel: 'error',
  define: { 'import.meta.env': '{}', __ONOSENDAI_BUILD__: '"probe"', __ONOSENDAI_VERSION__: '"probe"' },
})
const { bagTemplate, messageInnerTemplate, referenceTo, shardInnerTemplate, regionKeyAt, encryptForRegion, positionHex, coordToXyz, newShard, toPayload } = await import(pathToFileURL(lib).href)

const keyOf = (name) => new Uint8Array(createHash('sha256').update(`town-bags-probe ${name}`).digest())
const [builder, neighbour, third] = ['builder', 'neighbour', 'third'].map(keyOf)
let visitor = keyOf('visitor')
const NOW = Math.floor(Date.now() / 1000) - 3600
let plane = 1
let centre = { x: (1n << 84n) + 2048n, y: (1n << 84n) + 2048n, z: (1n << 84n) + 2048n }
// To walk in: someone whose spawn (their key read as a coordinate) stands ten steps short of the side of a cube of height 11, and the town past it.
for (let i = 0; ; i++) {
  const sk = keyOf(`visitor ${i}`)
  const at = coordToXyz(BigInt(`0x${getPublicKey(sk)}`))
  if (at.z % 2048n !== 2038n) continue
  visitor = sk
  plane = at.plane
  centre = { x: at.x, y: at.y, z: at.z + 40n }
  break
}
const near = (dx, dy, dz) => ({ x: centre.x + BigInt(dx), y: centre.y + BigInt(dy), z: centre.z + BigInt(dz) })

/** A solid tower of `points` corners in all, stacked in floors, each floor its own colour. */
function tower(name, points, k = 0) {
  const vertices = [], faces = []
  for (let f = 0; vertices.length + 8 <= points; f++) {
    const base = vertices.length, w = 3 + ((f * 7 + k) % 5), y = (f % 160) * 0.25
    for (const x of [-w, w]) for (const dy of [0, 0.25]) for (const z of [-w, w]) vertices.push({ p: [x, y + dy, z], c: [((f + k) % 7) / 7, ((f * 3 + k) % 5) / 5, 0.6] })
    for (const t of [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]) faces.push(t.map((i) => i + base))
  }
  return { ...newShard(name), name, mode: 'solid', unit: 0, vertices, faces }
}
const publicObject = (d, shard, by) => finalizeEvent({ kind: 33331, created_at: NOW, tags: [['d', d]], content: JSON.stringify(toPayload(shard)) }, by)
const sealedEntry = async (d, inner, key, by) => finalizeEvent({ kind: 33335, created_at: NOW, tags: [['d', d], ['encrypted', 'aes-256-gcm', await encryptForRegion(key, JSON.stringify(inner)), 'cyberspace:region']], content: '' }, by)
const bagOf = async (entries, h, by) => { const k = regionKeyAt(centre, h, 20); return finalizeEvent(await bagTemplate(entries, k.key, k.lookupId, h, NOW + 10), by) }

const seed = []
// Ahead of where the picture is taken from, which looks along +Z, and a little under it: over the roofs.
const ahead = (dx, dy, dz) => near(dx, dy - 52, dz + 380)
const pieces = Array.from({ length: 40 }, (_, i) => publicObject(`tower-${i}`, tower(`tower ${i}`, 2400, i), i % 3 ? builder : neighbour))
const key = regionKeyAt(centre, 11, 20).key
const placed = Array.from({ length: 850 }, (_, i) => referenceTo(pieces[i % 40], ahead(((i % 34) - 17) * 24, 0, (Math.floor(i / 34) - 12) * 24), plane, ''))
const lanterns = await Promise.all(Array.from({ length: 24 }, async (_, i) => sealedEntry(`lantern-${i}`, finalizeEvent(shardInnerTemplate(tower(`lantern ${i}`, 80, i), ahead(i * 12 - 144, 30, 12), plane, NOW), builder), key, builder)))
const signs = Array.from({ length: 12 }, (_, i) => finalizeEvent(messageInnerTemplate(`Street ${i}`, ahead(i * 20 - 120, 2, -6), plane, NOW), builder))
seed.push(...pieces, ...lanterns,
  await bagOf([...signs, ...placed.slice(0, 600), ...lanterns.map((e, i) => ['a', `33335:${e.pubkey}:lantern-${i}`, '', positionHex(ahead(i * 12 - 144, 30, 12), plane)])], 11, builder),
  await bagOf(placed.slice(600), 12, builder),
  await bagOf(pieces.slice(0, 5).map((p, i) => referenceTo(p, ahead(i * 8 - 16, 0, 8), plane, '')), 11, neighbour),
  await bagOf(pieces.slice(5, 9).map((p, i) => referenceTo(p, ahead(i * 8 - 16, 0, 24), plane, '')), 11, third))


const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** The largest page process of this machine's browser, MB: only one browser is open at a time. */
function pageProcessMB() {
  let most = 0
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue
    try { if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('--type=renderer')) most = Math.max(most, Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024) } catch { /* gone */ }
  }
  return Math.round(most)
}

async function open(v, path = '') {
  const l = await launch({ phone: false, url: v.url, sk: visitor, seed: [] })
  const sent = { bytes: 0, objects: 0, asks: 0 }
  const store = [...seed]
  await l.page.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        sent.asks++
        for (const f of m.slice(2)) for (const e of store.filter((x) => matchFilter(f, x)).slice(0, f.limit ?? 500)) { const line = JSON.stringify(['EVENT', m[1], e]); sent.bytes += line.length; sent.objects++; ws.send(line) }
        ws.send(JSON.stringify(['EOSE', m[1]]))
      } else if (m[0] === 'EVENT') { store.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }
      else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  await l.page.setViewportSize({ width: 800, height: 450 })
  await l.page.addInitScript(() => {
    window.__long = []
    new PerformanceObserver((x) => { for (const e of x.getEntries()) window.__long.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true })
  })
  await l.page.goto(v.url + path)
  return { ...l, sent }
}

/** Found by the app now, as rows, without what differs from run to run. */
const list = (page) => page.evaluate(async () => {
  const s = (await import('/src/store/useShards.ts')).useShards.getState()
  return { found: Object.values(s.discovered).map((h) => [h.type, h.shard?.name ?? h.text ?? '', String(h.at.x), String(h.at.y), String(h.at.z), h.plane, h.author, h.shard ? h.shard.vertices.length : 0].join(' ')).sort(), drawn: s.drawnItems().length }
}).catch(() => null)

async function walk(v) {
  const { browser, page, sent } = await open(v)
  try {
    const enter = (name) => page.evaluate(async (n) => {
      const { useWalk } = await import('/src/store/useWalk.ts')
      const s = window.__store
      if (!s.getState().walking) { s.setState({ scaleExp: 0 }); useWalk.getState().setGravity(false); useWalk.getState().enter() }
      if (n) useWalk.getState().press(n)
      return s.getState().walking ? String(s.getState().anchor.z) : null
    }, name).catch(() => null)
    for (let i = 0, stood = 0; i < 90 && stood < 5; i++) { stood = (await enter(null)) ? stood + 1 : 0; await sleep(2000) }
    let way = null
    for (const name of ['away', 'right', 'left', 'toward', 'up', 'down']) {
      const was = await enter(null)
      let z = await enter(name)
      for (let n = 0; n < 40 && z === was; n++) { await sleep(500); z = await enter(null) }
      if (z !== null && BigInt(z) > BigInt(was)) { way = name; break }
    }
    if (!way) throw new Error('no way in')
    const cdp = await page.context().newCDPSession(page)
    const before = { ...sent }
    // The steps and the clock are the page's own, so looking on costs the walk nothing.
    await page.evaluate(async (name) => {
      const { useWalk } = await import('/src/store/useWalk.ts')
      const { useShards } = await import('/src/store/useShards.ts')
      const s = window.__store
      const T = window.__t = { in: 0, first: 0, last: 0, count: 0, calls: { ...globalThis.__calls }, steps: 0, done: false }
      const cube = (z) => z >> 11n
      const from = s.getState().anchor.z
      const crossed = () => { if (!T.in && cube(s.getState().anchor.z) !== cube(from)) T.in = performance.now() }
      s.subscribe(crossed)
      useShards.subscribe((n, was) => {
        if (n.discovered === was.discovered) return
        const c = Object.keys(n.discovered).length
        if (c === T.count) return
        T.count = c; T.last = performance.now(); T.first ||= T.last
      })
      const t = setInterval(() => {
        if (s.getState().anchor.z >= from + 40n || T.steps > 200) { clearInterval(t); T.done = true; return }
        T.steps++
        useWalk.getState().press(name)
      }, 333)
    }, way)
    let peak = 0
    let clock = null
    for (const until = Date.now() + 150_000; Date.now() < until;) {
      await sleep(1000)
      peak = Math.max(peak, pageProcessMB())
      clock = await page.evaluate(() => ({ ...window.__t, now: performance.now() }))
      if (clock.done && clock.count > 0 && clock.now - clock.last > 20_000) break
    }
    const long = (await page.evaluate(() => window.__long)).filter(([at, ms]) => at + ms > clock.in && at < clock.last + 10_000)
    const calls = await page.evaluate(() => globalThis.__calls)
    const loaded = { bytes: sent.bytes - before.bytes, objects: sent.objects - before.objects }
    for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(1500) }
    const heap = await cdp.send('Runtime.getHeapUsage')
    const got = await list(page)
    return {
      firstS: (clock.first - clock.in) / 1000, allS: (clock.last - clock.in) / 1000,
      longestMs: Math.round(Math.max(0, ...long.map((x) => x[1]))), heldS: long.reduce((n, x) => n + x[1], 0) / 1000,
      bags: calls.bags - (clock.calls.bags ?? 0), entries: (calls.entries ?? 0) - (clock.calls.entries ?? 0), decrypts: (calls.decrypts ?? 0) - (clock.calls.decrypts ?? 0),
      loadedMB: loaded.bytes / 1e6, objects: loaded.objects,
      heapMB: Math.round(heap.usedSize / 1048576), buffersMB: Math.round((heap.backingStorageSize ?? 0) / 1048576), processMB: pageProcessMB(), peakMB: peak,
      found: got?.found.length ?? -1, drawn: got?.drawn ?? -1, list: createHash('sha256').update(JSON.stringify(got?.found)).digest('hex').slice(0, 12), steps: clock.steps,
    }
  } finally { await browser.close() }
}

console.log(`${cpus().length} cores, ${cpus()[0].model}`)
let bad = 0
for (const v of versions) {
  // Not counted: the dev server meets every module, so no page is loaded twice in a walk.
  const { browser, page, errors } = await open(v, `C/${positionHex(centre, plane)}?mode=view`)
  let n = 0
  for (let i = 0; i < 60 && n < 895; i++) { await sleep(2000); n = (await list(page))?.found.length ?? 0 }
  console.log(`${v.name}: standing in it, ${n} found`)
  await browser.close()
  if (n < 895) { console.log(errors.slice(0, 8).join('\n')); process.exit(1) }
}
for (let n = 0; n < WALKS; n++) for (const v of n % 2 ? [...versions].reverse() : versions) {
  try { const r = await walk(v); v.runs.push(r); console.log(`${v.name} walk ${n + 1}: ${JSON.stringify(r, (k, x) => (typeof x === 'number' && !Number.isInteger(x) ? Number(x.toFixed(2)) : x))}`) } catch (e) { bad++; console.log(`${v.name} walk ${n + 1} stopped: ${String(e.message).split('\n')[0]}`) }
}
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
for (const v of versions) if (v.runs.length) console.log(`${v.name} middle: ${Object.keys(v.runs[0]).filter((k) => typeof v.runs[0][k] === 'number').map((k) => `${k} ${Number(mid(v.runs.map((r) => r[k])).toFixed(2))}`).join(', ')}`)
writeFileSync(`${OUT}/speed.json`, JSON.stringify(versions.map(({ name, runs }) => ({ name, runs })), null, 1))
process.exit(bad ? 1 : 0)
