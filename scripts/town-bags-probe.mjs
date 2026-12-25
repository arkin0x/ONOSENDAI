/**
 * town-bags-probe.mjs: a made-up place, opened from its bags in a fresh browser: the list of what is found and drawn,
 * and a picture.
 *
 * The place is a town: 40 pieces of some 60 KB placed 850 times by reference, a lantern sealed as an entry of
 * its own in each of 24 places, and signs inline, over three bags by two builders. It prints the count and a digest of
 * the list, writes the list to <out>/<label>-town.json and shoots the place as a view link shows it.
 *
 * Everything is made here with throwaway keys and answered by the in-memory relay of smoke-lib.mjs: nothing reaches a
 * relay.
 *
 * WALK=1: you walk into the town, a step at a time, from just outside its cube, and stop in it; the pieces are larger and
 * two other builders have bags there. You follow nobody, as always here.
 *
 * Usage, on GitHub's runners: onosendai-shots <branch> town-bags-probe.mjs <out folder> [label]
 * Or: node scripts/town-bags-probe.mjs http://localhost:5173/ <out dir> [label]
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { finalizeEvent, getPublicKey } from 'nostr-tools'
import { launch } from './smoke-lib.mjs'

const BASE = process.argv[2] ?? 'http://localhost:5173/'
const OUT = process.argv[3] ?? 'town-bags'
const LABEL = process.argv[4] ?? 'run'
const WAIT_S = Number(process.env.WAIT_S ?? 90)
const WALK = process.env.WALK === '1'
mkdirSync(OUT, { recursive: true })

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
if (WALK) for (let i = 0; ; i++) {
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
const pieces = Array.from({ length: 40 }, (_, i) => publicObject(`tower-${i}`, tower(`tower ${i}`, WALK ? 2400 : 1200, i), i % 3 ? builder : neighbour))
const key = regionKeyAt(centre, 11, 20).key
const placed = Array.from({ length: 850 }, (_, i) => referenceTo(pieces[i % 40], ahead(((i % 34) - 17) * 24, 0, (Math.floor(i / 34) - 12) * 24), plane, ''))
const lanterns = await Promise.all(Array.from({ length: 24 }, async (_, i) => sealedEntry(`lantern-${i}`, finalizeEvent(shardInnerTemplate(tower(`lantern ${i}`, 80, i), ahead(i * 12 - 144, 30, 12), plane, NOW), builder), key, builder)))
const signs = Array.from({ length: 12 }, (_, i) => finalizeEvent(messageInnerTemplate(`Street ${i}`, ahead(i * 20 - 120, 2, -6), plane, NOW), builder))
seed.push(...pieces, ...lanterns,
  await bagOf([...signs, ...placed.slice(0, 600), ...lanterns.map((e, i) => ['a', `33335:${e.pubkey}:lantern-${i}`, '', positionHex(ahead(i * 12 - 144, 30, 12), plane)])], 11, builder),
  await bagOf(placed.slice(600), 12, builder),
  await bagOf(pieces.slice(0, 5).map((p, i) => referenceTo(p, ahead(i * 8 - 16, 0, 8), plane, '')), WALK ? 11 : 7, neighbour),
  ...(WALK ? [await bagOf(pieces.slice(5, 9).map((p, i) => referenceTo(p, ahead(i * 8 - 16, 0, 24), plane, '')), 11, third)] : []))

let { browser, page, errors } = await launch({ phone: false, url: BASE, sk: visitor, seed })
const found = () => page.evaluate(async () => {
  const s = (await import('/src/store/useShards.ts')).useShards.getState()
  const row = (h) => [h.eventId, h.type, h.shard?.name ?? h.text ?? '', String(h.at.x), String(h.at.y), String(h.at.z), h.plane, h.author, h.bagId, h.shard ? [h.shard.vertices.length, h.shard.faces.length] : null]
  return { found: Object.values(s.discovered).map(row), drawn: s.drawnItems().map((h) => [h.key ?? h.eventId, h.shard?.name ?? '', h.at ? [String(h.at.x), String(h.at.y), String(h.at.z)] : null]), scanning: s.scanning }
})
let last = { found: [], drawn: [], scanning: true }
const where = () => page.evaluate(() => { const s = window.__store?.getState(); return s?.anchor ? { z: String(s.anchor.z), walking: s.walking } : null }).catch(() => null)
/** Walk in, a step every third of a second whatever has been found by then, until 40 steps are done. */
async function walkIn() {
  const met = []
  const walk = (name) => page.evaluate(async (n) => {
    const { useWalk } = await import('/src/store/useWalk.ts')
    if (!window.__store.getState().walking) { window.__store.setState({ scaleExp: 0 }); useWalk.getState().setGravity(false); useWalk.getState().enter() }
    if (n) useWalk.getState().press(n)
    return window.__store.getState().walking
  }, name).catch(() => false)
  // Until it stands in WALK for a while: the dev server reloads the page under it when it first meets a module.
  for (let i = 0, stood = 0; i < 90 && stood < 5; i++) { stood = (await where()) && (await walk(null)) ? stood + 1 : 0; await page.waitForTimeout(2000) }
  const press = walk
  // What was found and went away again on the way, and by whom.
  await page.evaluate(async () => {
    const { useShards } = await import('/src/store/useShards.ts')
    window.__went = []
    useShards.subscribe((s, was) => {
      const [a, b] = [Object.keys(was.discovered).length, Object.keys(s.discovered).length]
      if (b < a) window.__went.push(`${a} to ${b}: ${(new Error().stack ?? '').split('\n').slice(2, 9).map((l) => l.trim().replace(/https?:\/\/[^/]*\/src\//, '').replace(/\?[^:)]*/, '')).join(' < ')}`)
    })
  })
  const zNow = async () => { let w; while (!(w = await where())) await page.waitForTimeout(500); return BigInt(w.z) }
  const from = await zNow()
  // Whichever way leads on.
  for (const name of ['away', 'right', 'left', 'toward', 'up', 'down']) {
    const was = await zNow()
    await press(name)
    // The first step also lays the spawn, on a slow machine.
    for (let n = 0; n < 40 && (await zNow()) === was; n++) await page.waitForTimeout(500)
    if ((await zNow()) <= was) continue
    for (let n = 0; n < 200 && (await zNow()) < from + 40n; n++) {
      await press(name)
      await page.waitForTimeout(330)
      met.push((await found().catch(() => null))?.found.length ?? -1)
    }
    break
  }
  console.log(`[${LABEL}] walked ${(await zNow()) - from} steps in (${JSON.stringify(await where())}); found at each step: ${met.join(' ')}`)
  for (const l of (await page.evaluate(() => window.__went ?? ['the page was loaded again'])).slice(0, 8)) console.log(`[${LABEL}] went away: ${l}`)
}
/** Look until the count has stood still for a while. */
async function settle() {
  last = { found: [], drawn: [], scanning: true }
  const until = Date.now() + WAIT_S * 1000
  for (let same = 0; Date.now() < until && same < 4;) {
    await page.waitForTimeout(3000)
    // Null: the dev server reloaded the page under it.
    const now = await found().catch(() => null)
    if (!now) { same = 0; continue }
    same = now.found.length > 0 && now.found.length === last.found.length && !now.scanning ? same + 1 : 0
    last = now
  }
}
// Without the ids: what is sealed is sealed anew in every run, so they never match between two.
const digest = (x) => createHash('sha256').update(JSON.stringify(x.map((r) => r.filter((v) => !/^[0-9a-f]{64}/.test(String(v)) || v === r[7])).map((r) => JSON.stringify(r)).sort())).digest('hex').slice(0, 16)
const say = () => console.log(`[${LABEL}] found ${last.found.length} (${digest(last.found)}), drawn ${last.drawn.length} (${digest(last.drawn)})`)
try {
  await page.goto(`${BASE}C/${positionHex(centre, plane)}?mode=view`)
  await settle()
  // That one only had the dev server meet every module, so it reloads no page on the way: each walk is a fresh browser.
  if (WALK) console.log(`[${LABEL}] standing in it: ${last.found.length}`)
  for (let n = 0; WALK && n < Number(process.env.WALKS ?? 3); n++) {
    await browser.close()
    ;({ browser, page, errors } = await launch({ phone: false, url: BASE, sk: visitor, seed }))
    await page.goto(BASE)
    await walkIn()
    await settle()
    say()
  }
  // Small, since the runner draws in software.
  await page.setViewportSize({ width: 1000, height: 600 })
  await page.waitForTimeout(8000)
  await page.screenshot({ path: `${OUT}/${LABEL}-town.png`, timeout: 480000 })
} catch (e) { console.log(`[${LABEL}] the page stopped: ${String(e.message).split('\n')[0]}`) }
if (!WALK) say()
writeFileSync(`${OUT}/${LABEL}-town.json`, JSON.stringify({ found: last.found, drawn: last.drawn }))
for (const e of errors.slice(0, 5)) console.log(`[${LABEL}] ${e}`)
await browser.close()
process.exit(last.found.length > 0 ? 0 : 1)
