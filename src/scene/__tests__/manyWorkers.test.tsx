/**
 * manyWorkers.test.tsx - three workers answering in any order while you fly
 * and mine: at the end every chunk on screen is what its blocks say, your own
 * changes included.
 *
 * The real scene layer (scene/TerrainLayer.tsx) in a real R3F root, over a
 * field surveyed round you, its workers stand-ins that run the real job and
 * answer after a delay of their own drawing, so answers cross. Blocks are
 * mined while chunks round them are being meshed and lit. Then, at rest, each
 * chunk's mesh and light are compared with ones worked out from its blocks
 * there and then, and its blocks with a field loaded again from what the
 * device kept. Nothing here reaches a relay, and the key is a throwaway.
 *
 * Then what comes and goes with the field: a chunk mined and left shows from
 * afar what was mined, another identity's field takes nothing of the last
 * one's, beginning and ending to walk never leaves a hole where land stood,
 * and the extra workers go with the view of the land.
 */
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Box3, Matrix4, Vector3, type InterleavedBufferAttribute, type Mesh, type ShaderMaterial } from 'three'

const w = vi.hoisted(() => {
  const m = new Map<string, string>()
  const g = globalThis as unknown as Record<string, unknown>
  g.localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8, deviceMemory: 8, userAgent: 'test' }, configurable: true })
  const w = { run: null as null | ((req: unknown) => unknown), alive: 0, peak: 0, order: [] as number[], seed: 11, hold: null as null | Array<() => void>, fines: null as null | Array<{ quads: Uint8Array; give: () => void }>, out: 0 }
  const rnd = (): number => { w.seed = (w.seed * 1103515245 + 12345) & 0x7fffffff; return w.seed / 0x7fffffff }
  // One job at a time, as a worker does; how long each takes is drawn, so two workers' answers cross.
  g.Worker = class {
    onmessage: ((e: unknown) => void) | null = null
    onerror: (() => void) | null = null
    last: Promise<unknown> = Promise.resolve()
    constructor(url: unknown) {
      // TERRAIN's alone; anything else does its work on the page, as where no worker starts.
      if (!String(url).includes('blocks.worker')) throw new Error('no worker here')
      w.alive++; w.peak = Math.max(w.peak, w.alive)
    }
    postMessage(req: { id: number; type: string }): void {
      // The first finer far copy alone, likewise: its worker waits with it, the others go on.
      if (w.fines?.length === 0 && req.type === 'fine') {
        const { answer } = w.run!(req) as { answer: { quads: Uint8Array } }
        w.fines.push({ quads: answer.quads, give: () => this.onmessage?.({ data: answer }) })
        return
      }
      // Held: answered when the test says, in the order it says.
      if (w.hold) { w.hold.push(() => this.onmessage?.({ data: (w.run!(req) as { answer: unknown }).answer })); return }
      w.out++
      this.last = this.last.then(() => new Promise<void>((done) => setTimeout(() => {
        w.order.push(req.id); w.out--
        this.onmessage?.({ data: (w.run!(req) as { answer: unknown }).answer })
        done()
      }, 1 + rnd() * 40)))
    }
    terminate(): void { w.alive--; this.onmessage = null }
  }
  return w
})
// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
// The Hammer falling out of the third block taken (scene/HammerPickup.tsx) and the stuck and loose blocks are drawn
// elsewhere (store/__tests__/hammerTake.test.ts, scene/__tests__/hammerTumble.test.ts): not this test's subject.
vi.mock('../HammerPickup', () => ({ HammerPickup: () => null }))
vi.mock('../LooseFx', () => ({ LooseFx: () => null }))
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { generateSecretKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { handleBlocks, type BlocksRequest } from '../../lib/terrain/blocksJob'
import { workersNow } from '../../lib/terrain/fieldWorkers'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { computeLight, lightTables, shadedColumns } from '../../lib/terrain/light'
import { openTerrainDb, writeSurveyed } from '../../lib/terrain/terrainDb'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { useCyberspace } from '../../store/useCyberspace'
import { useLayers } from '../../store/useLayers'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../../store/useTerrain'
import { ahead, chunkMode } from '../../terrain/ahead'
import { farCome, farLods, farStats, startFarTerrain } from '../../terrain/farTerrain'
import { setTvOn } from '../../store/tvOn'
import { fineQuads } from '../../lib/terrain/fineLod'
import { seeThroughTable } from '../../lib/terrain/blocks'
import { lodEmpty, lodOf } from '../../lib/terrain/farLod'
import { chunkWallItems } from '../../lib/terrain/walls'
import { wallItems } from '../../store/walkWalls'
import { bordersOf, TerrainLayer } from '../TerrainLayer'
import type { ViewAxes } from '../../lib/space'

w.run = (req) => handleBlocks(req as BlocksRequest)
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let r: R3fRoot | null = null
afterEach(async () => {
  await r?.unmount(); r = null
  // A worker still owing an answer never goes.
  w.hold = null; for (const f of w.fines ?? []) f.give()
  w.fines = null
  setTvOn(false)
  shipDrive.seated = false; shipFlight.speed = 0; chunkMode.old = false
  setTerrainSession(null)
  useTerrain.setState({ active: false })
})

const at = (x: bigint): void => {
  const p = { ...HEAD, x }
  useCyberspace.setState({ position: p, cursor: p, anchor: p, plane: 0, walking: true, spectate: null, exploreIndex: null, transit: null })
}

/** The nearest blocks in reach that are solid, some of them. */
function someInReach(n: number): Array<[number, number, number]> {
  const s = terrainSession!, o = s.world.origin, p = useCyberspace.getState().position
  const c = [Number(p.x - o.x), Number(p.y - o.y), Number(p.z - o.z)]
  const out: Array<[number, number, number]> = []
  for (let d = 0; d < 12 && out.length < n; d++) for (let y = -d; y <= d; y += 2) for (let z = -d; z <= d && out.length < n; z += 2) for (const x of [-d, d]) {
    const cell: [number, number, number] = [c[0] + x, c[1] + y, c[2] + z]
    if (s.world.blockCs(...cell) > 0) out.push(cell)
  }
  return out
}

for (const old of [false, true]) it(`ends with every chunk as its blocks are${old ? ', with ?chunks=old too' : ''}`, { timeout: 240_000 }, async () => {
  chunkMode.old = old
  startFarTerrain(true, '?far=8')
  farLods.clear()
  w.order.length = 0; w.peak = w.alive
  await useCyberspace.getState().useNsec(nip19.nsecEncode(generateSecretKey()))
  useCyberspace.setState({ events: [], signerKind: 'local' })
  useLayers.setState({ blockShading: true })
  const me = useCyberspace.getState().identity.pubkey
  const db = await openTerrainDb()
  const here = chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)
  for (let x = -2; x <= 6; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    await writeSurveyed(db, me, chunkKey({ x: here.x + 32n * BigInt(x), y: here.y + 32n * BigInt(y), z: here.z + 32n * BigInt(z), plane: 0 }), Date.now(), { revision: 2, surveyed: 1_790_000_000 })
  }
  db.close()
  at(HEAD.x)
  shipDrive.seated = true; shipFlight.speed = 64
  useTerrain.setState({ active: true })
  r = await r3fRoot()
  await r.render(createElement(TerrainLayer, { axes: AXES }))
  r.state().camera.lookAt(100, 0, 10)
  await r.frame()
  void syncTerrain()

  // Two chunks' flight, mining all the way.
  const mined: Array<{ key: string; cell: number }> = []
  let touched = 0, bare = 0
  for (let i = 0; i < 130; i++) {
    if (i % 2 === 0) at(HEAD.x + BigInt(i >> 1))
    await r.frame()
    await settle(8)
    if (terrainSession) {
      const solid = new Set(wallItems(0).map((it) => it.key)), o = terrainSession.world.origin, p = useCyberspace.getState().position
      const c = [Number(p.x - o.x), Number(p.y - o.y), Number(p.z - o.z)]
      for (const sl of terrainSession.world.slots) {
        if (!sl.blocks || sl.off.some((v, k) => c[k] < 32 * v - 5 || c[k] > 32 * v + 36)) continue
        touched++
        if (chunkWallItems(terrainSession.world, sl).some((it) => !solid.has(it.key))) bare++
      }
    }
    if (i > 10 && i % 5 === 0 && terrainSession) for (const cell of someInReach(3)) {
      const where = terrainSession.world.locate(...cell)
      if (useTerrain.getState().mine({ cell } as never)) mined.push({ key: where.slot!.key, cell: where.cell })
    }
  }
  // What you could touch held you all the way, while others waited their turn.
  expect(touched).toBeGreaterThan(100)
  expect(bare).toBe(0)
  if (!old) {
    expect(ahead.on).toBe(true)
    expect(workersNow()).toBe(3)
    expect(w.peak).toBe(3)
    // Answers did cross: a job asked later was done sooner.
    expect(w.order.some((id, i) => i > 0 && id < w.order[i - 1])).toBe(true)
  } else expect(workersNow()).toBe(1)
  expect(mined.length).toBeGreaterThan(20)

  // The last change of all falls while its chunk is being built from the one before: a block mined, a frame (its mesh and
  // light are asked for), another mined in the same chunk, two frames more, and only then the answers, the last asked first.
  const pairs = someInReach(40), first = pairs[0], key = terrainSession!.world.locate(...first).slot!.key
  const second = pairs.slice(1).reverse().find((c) => terrainSession!.world.locate(...c).slot!.key === key)!
  // Nothing of this chunk is out any more, so the frame does ask for it.
  for (let i = 0, quiet = 0; i < 1500 && quiet < 12; i++) { await r.frame(); await settle(8); quiet = w.out ? 0 : quiet + 1 }
  expect(w.out).toBe(0)
  w.hold = []
  for (const cell of [first, second]) {
    const where = terrainSession!.world.locate(...cell)
    expect(useTerrain.getState().mine({ cell } as never)).toBe(true)
    mined.push({ key: where.slot!.key, cell: where.cell })
    await r.frame()
  }
  await r.frame()
  const late = w.hold
  w.hold = null
  expect(late.length).toBeGreaterThan(1)
  for (const answer of late.reverse()) { answer(); await settle(1) }

  // The ship stops: the extra workers go, and what is owed is still made.
  shipFlight.speed = 0
  const s = terrainSession!
  for (let i = 0; i < 600; i++) {
    await r.frame()
    await settle(8)
    if (i > 100 && !w.out && !s.building.size && !s.world.dirtySlots().length && !s.world.lightDirtySlots().length) break
  }
  for (let i = 0; i < 60; i++) { await r.frame(); await settle(8) }
  expect(workersNow()).toBe(1)

  const tables = lightTables()
  const you = useCyberspace.getState().position, o = s.world.origin
  const mid = [you.x - o.x, you.y - o.y, you.z - o.z].map((v) => Math.floor(Number(v) / 32))
  let checked = 0, beside = 0
  for (const slot of s.world.slots) {
    if (!slot.blocks) continue
    const near = slot.off.every((v, i) => Math.abs(v - mid[i]) <= 1)
    if (!near && (slot.dirty || slot.lightDirty)) continue
    const mesh = r.state().scene.getObjectByName(`terrain-chunk-${slot.key}`) as Mesh | undefined
    if (!mesh && !near) continue
    const answer = handleBlocks({ type: 'mesh', id: 0, blocks: slot.blocks.slice(), borders: bordersOf(s.world, slot), edges: !old }).answer
    if (answer.type !== 'mesh') throw new Error('no mesh')
    if (answer.mesh.quads === 0) { expect(mesh).toBeUndefined(); continue }
    // Beside you nothing is left waiting: every one drawn, in full.
    if (near) { expect([slot.key, mesh?.visible, (mesh!.material as ShaderMaterial[])[0].uniforms.appear.value]).toEqual([slot.key, true, 1]); beside++ }
    if (!mesh) continue
    expect((mesh.geometry.getAttribute('position') as InterleavedBufferAttribute).data.array).toEqual(answer.mesh.vertices)
    const { around, skyTop } = s.world.lightInputs(slot, (n) => shadedColumns(n.blocks!, tables.pass))
    const light = ((mesh.material as ShaderMaterial[])[0].uniforms.light.value as { image: { data: Uint8Array } }).image.data
    expect(Buffer.compare(Buffer.from(light), Buffer.from(computeLight(around, skyTop, tables)))).toBe(0)
    checked++
  }
  expect(checked).toBeGreaterThan(8)
  expect(beside).toBeGreaterThan(8)
  // The copies too: each that says it is of these blocks is.
  let copies = 0, fines = 0
  for (const slot of s.world.slots) {
    const k = farLods.get(slot.key)
    if (!slot.blocks || !k || k.version !== slot.version) continue
    const lod = lodOf(slot.blocks)
    expect(k.lod).toEqual(lodEmpty(lod) ? null : lod)
    copies++
    if (k.fine) { expect(k.fine).toEqual(fineQuads(slot.blocks)); fines++ }
  }
  expect(copies).toBeGreaterThan(8)
  if (!old) expect(fines).toBeGreaterThan(0)
  for (const m of mined) { const slot = s.world.slotByKey(m.key); if (slot?.blocks) expect(slot.blocks[m.cell]).toBe(0) }

  // Loaded again from what the device kept: the same blocks.
  const were = new Map(s.world.slots.filter((sl) => sl.blocks).map((sl) => [sl.key, sl.blocks!.slice()]))
  await settle(200)
  setTerrainSession(null)
  await syncTerrain()
  for (let i = 0; i < 400 && terrainSession!.world.slots.some((sl) => sl.inSpace && terrainSession!.surveyedKeys.has(sl.key) && !sl.blocks); i++) await settle(20)
  let same = 0
  for (const sl of terrainSession!.world.slots) { const b = were.get(sl.key); if (sl.blocks && b) { expect(Buffer.compare(Buffer.from(sl.blocks), Buffer.from(b))).toBe(0); same++ } }
  expect(same).toBeGreaterThan(8)

  // See-through blocks on both sides of a border show no face between them; one taken out, the other's shows.
  // The field counts from where you were when it was loaded: this one from elsewhere than the last.
  const now = terrainSession!, from = now.world.origin
  const my = [you.x - from.x, you.y - from.y, you.z - from.z].map((v) => Math.floor(Number(v) / 32))
  const a = now.world.slotAt(my[0], my[1], my[2])!, b = now.world.slotAt(my[0] + 1, my[1], my[2])!
  expect([!!a?.blocks, !!b?.blocks]).toEqual([true, true])
  const x = 32 * a.off[0] + 31, y = 32 * a.off[1] + 16, z = 32 * a.off[2] + 16
  const glass = seeThroughTable().findIndex((v) => v === 1)
  const idle = async (): Promise<void> => {
    for (let i = 0, quiet = 0; i < 1500 && quiet < 12; i++) { await r!.frame(); await settle(8); quiet = w.out || now.building.size || a.dirty || b.dirty ? 0 : quiet + 1 }
    expect([w.out, a.dirty, b.dirty]).toEqual([0, false, false])
  }
  /** What is drawn of its see-through blocks: that of the very blocks there are now. How many corners. */
  const shown = (): number => {
    const answer = handleBlocks({ type: 'mesh', id: 0, blocks: a.blocks!.slice(), borders: bordersOf(now.world, a), edges: !old }).answer
    if (answer.type !== 'mesh') throw new Error('no mesh')
    const mesh = r!.state().scene.getObjectByName(`terrain-chunk-${a.key}-clear`) as Mesh | undefined
    const drawn = mesh ? (mesh.geometry.getAttribute('position') as InterleavedBufferAttribute).data.array : new Float32Array()
    expect(drawn).toEqual(answer.mesh.clearVertices)
    return drawn.length
  }
  await idle()
  // Rock round both, so the one face between them is all there can be.
  for (let dx = -1; dx <= 2; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) now.world.setCs(x + dx, y + dy, z + dz, 1)
  now.world.setCs(x, y, z, glass); now.world.setCs(x + 1, y, z, glass); now.version++
  await idle()
  const joined = shown()
  expect(now.world.setCs(x + 1, y, z, 0)).not.toBeNull()
  now.version++
  await idle()
  expect(shown()).toBeGreaterThan(joined)
})

/** The chunks from `from` to `to` along x surveyed, by an identity made for it. */
async function someone(from: number, to: number): Promise<void> {
  await useCyberspace.getState().useNsec(nip19.nsecEncode(generateSecretKey()))
  useCyberspace.setState({ events: [], signerKind: 'local' })
  const db = await openTerrainDb(), here = chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)
  for (let x = from; x <= to; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    await writeSurveyed(db, useCyberspace.getState().identity.pubkey, chunkKey({ x: here.x + 32n * BigInt(x), y: here.y + 32n * BigInt(y), z: here.z + 32n * BigInt(z), plane: 0 }), Date.now(), { revision: 2, surveyed: 1_790_000_000 })
  }
  db.close()
}
/** The land drawn round you at HEAD, looking along x: walking or not, on foot or in a ship going at `speed`. */
async function stand(from: number, to: number, walking: boolean, speed: number | null): Promise<void> {
  startFarTerrain(true, '?far=8')
  farLods.clear()
  await someone(from, to)
  useLayers.setState({ blockShading: false })
  at(HEAD.x); useCyberspace.setState({ walking })
  shipDrive.seated = speed !== null; shipFlight.speed = speed ?? 0
  useTerrain.setState({ active: walking })
  r = await r3fRoot()
  await r.render(createElement(TerrainLayer, { axes: AXES }))
  look(100)
  await r.frame()
  void syncTerrain()
  await rest(700); await rest(700)
}
const look = (x: number): void => { r!.state().camera.lookAt(x, 0, 0); r!.state().camera.updateMatrixWorld() }
const run = async (ms: number, each = (): void => {}): Promise<void> => { for (const t = Date.now(); Date.now() - t < ms;) { await r!.frame(); each(); await settle(12) } }
/** `ms`, and then until nothing is being made any more. */
const rest = async (ms: number, each = (): void => {}): Promise<void> => {
  await run(ms, each)
  for (let i = 0, quiet = 0; i < 1500 && quiet < 25; i++) { await r!.frame(); each(); await settle(8); quiet = w.out || terrainSession?.building.size ? 0 : quiet + 1 }
}
const keyAt = (chunks: number): string => chunkKey(chunkOf(HEAD.x + BigInt(32 * chunks), HEAD.y, HEAD.z, 0))
const same = (a: Uint8Array | undefined, b: Uint8Array): boolean => !!a && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

it('a chunk seen from afar, mined, left and looked back at shows what was mined', { timeout: 170_000 }, async () => {
  await stand(-3, 7, true, null)
  const key = keyAt(5), before = farLods.get(key)?.fine
  expect(before?.length).toBeGreaterThan(0)
  const walk = async (from: number, to: number): Promise<void> => { for (let d = from; d !== to; d += Math.sign(to - from) * 4) { at(HEAD.x + BigInt(d)); await run(30) } at(HEAD.x + BigInt(to)); await rest(800) }
  await walk(0, 160)
  const s = terrainSession!
  let mined = 0
  for (const cell of someInReach(60)) if (s.world.locate(...cell).slot!.key === key && useTerrain.getState().mine({ cell } as never)) mined++
  expect(mined).toBeGreaterThan(20)
  await rest(500)
  const now = fineQuads(s.world.slotByKey(key)!.blocks!)
  expect(same(before, now)).toBe(false)
  look(-100); await run(600)
  // Back past where it is drawn in full (terrain/ahead.ts keepRank), where its finer copy is drawn.
  await walk(160, -32)
  expect([terrainSession === s, !!s.world.slotByKey(key)?.blocks]).toEqual([true, false])
  // From the first frame it is looked at again: the finer copy of what stands there, or none.
  let old = 0
  look(100)
  await rest(1200, () => { const f = farLods.get(key)?.fine; if (f && !same(f, now)) old++ })
  await rest(2500)
  expect(old).toBe(0)
  expect(same(farLods.get(key)!.fine, now)).toBe(true)
  expect(farStats.fine).toBeGreaterThan(0)
})

it('another identity\'s field takes no finer copy that was asked for in the last one\'s', { timeout: 120_000 }, async () => {
  w.fines = []
  await stand(-2, 7, true, 64)
  const late = w.fines
  expect(late.length).toBe(1)
  const first = terrainSession
  await someone(-2, 7)
  // A new key is a new place: back to this one.
  at(HEAD.x)
  setTerrainSession(null); void syncTerrain()
  await rest(1500); await rest(1500)
  expect(terrainSession).not.toBe(first)
  // This field knows its chunks by now, and has finer copies of its own; the last one's answer comes.
  const all = (): string[] => [...terrainSession!.surveyedKeys].filter((key) => farLods.get(key)?.lod)
  expect(all().length).toBeGreaterThan(20)
  expect(all().some((key) => farLods.get(key)!.fine)).toBe(true)
  w.fines = null
  late[0].give()
  await run(300)
  expect(all().filter((key) => farLods.get(key)!.fine === late[0].quads)).toEqual([])
})

/** How solidly a chunk's far copy is drawn now, 0 to 1: that of the most solid of its copies in the draw (scene/FarCopies.tsx). */
function copyThere(mesh: Mesh): number {
  const holder = r!.state().scene.getObjectByName('terrain-far-holder')!
  const box = new Box3(new Vector3(0.05, 0.05, 0.05), new Vector3(31.95, 31.95, 31.95)), into = new Matrix4(), v = new Vector3()
  const sec = performance.now() / 1000
  let most = 0
  holder.updateMatrixWorld(true); mesh.updateMatrixWorld(true)
  for (const name of ['terrain-far', 'terrain-far-fading']) {
    const m = holder.getObjectByName(name) as Mesh, g = m.geometry, index = g.index!.array, P = g.getAttribute('position'), T = g.getAttribute('aTime'), H = g.getAttribute('aHash')
    into.copy(mesh.matrixWorld).invert().multiply(m.matrixWorld)
    for (let i = 0; i < Math.min(index.length, g.drawRange.count); i += 6) {
      // One drawn cell by cell stands in only for blocks past the ring's edge: none of these.
      if (H.getX(index[i]) >= 0) continue
      v.set(0, 0, 0)
      for (let k = 0; k < 4; k++) { v.x += P.getX(index[i] + k) / 4; v.y += P.getY(index[i] + k) / 4; v.z += P.getZ(index[i] + k) / 4 }
      if (!box.containsPoint(v.applyMatrix4(into))) continue
      most = Math.max(most, farCome(T.getX(index[i]), sec))
    }
  }
  return most
}

it('beginning to walk, and ending, leaves no hole where land stood', { timeout: 170_000 }, async () => {
  await stand(-4, 7, false, null)
  expect(ahead.on).toBe(false)
  /** The least of each chunk seen in any frame: its real blocks, and its copy where they are not. */
  const least = new Map<string, number>()
  const shown = new Map<string, number>()
  let gone = 0, came = 0, dipped = 0
  const watched = (): Array<[string, Mesh]> => terrainSession!.world.slots.flatMap((sl): Array<[string, Mesh]> => { const m = r!.state().scene.getObjectByName(`terrain-chunk-${sl.key}`) as Mesh | undefined; return sl.blocks && m ? [[sl.key, m]] : [] })
  const real = (m: Mesh): number => (m.visible ? (m.material as ShaderMaterial[])[0].uniforms.appear.value as number : 0)
  const turn = async (walking: boolean): Promise<void> => {
    least.clear(); shown.clear(); gone = came = dipped = 0
    // Those drawn, in real blocks, and with a copy to stand in for them.
    const on = watched().filter(([, m]) => real(m) === 1)
    expect(on.length).toBeGreaterThan(8)
    useCyberspace.setState({ walking })
    for (const t = Date.now(); Date.now() - t < 1800;) {
      await r!.frame()
      for (const [key, m] of on) shown.set(key, Math.min(shown.get(key) ?? 1, real(m)))
      for (const [key, m] of on) if (m.parent && farLods.get(key)?.lod) least.set(key, Math.min(least.get(key) ?? 1, real(m) < 1 ? real(m) + (1 - real(m)) * copyThere(m) : 1))
      await settle(20)
    }
    // One that ends in real blocks was in them all the while.
    for (const [key, m] of on) if (!m.visible) gone++; else { came++; if (shown.get(key)! < 1) dipped++ }
    await rest(300)
  }
  await turn(true)
  expect(ahead.on).toBe(true)
  expect(least.size).toBeGreaterThan(8)
  expect(Math.min(...least.values())).toBeGreaterThan(0.4)
  // Walking draws in full every chunk within its radius, wider than the ring standing still: all of them stay (owner,
  // 2026-12-30: only the draw distance makes a chunk coarse).
  expect([dipped, gone, came > 0]).toEqual([0, 0, true])
  await turn(false)
  expect(ahead.on).toBe(false)
  expect(Math.min(...least.values())).toBeGreaterThan(0.4)
  expect([dipped, gone > 0, came > 0]).toEqual([0, true, true])
})

it('the extra workers go when the land is no longer drawn, though the ship flies on', { timeout: 90_000 }, async () => {
  await stand(-2, 4, true, 64)
  expect(workersNow()).toBe(3)
  // Cyberspace TV, with the layer still there.
  setTvOn(true)
  await run(1500)
  expect([workersNow(), w.alive]).toEqual([1, 1])
  setTvOn(false)
  await run(300)
  expect(workersNow()).toBe(3)
  await rest(200)
  // The layer gone, with no frame to say so.
  await r!.unmount(); r = null
  await settle(300)
  expect([workersNow(), w.alive]).toEqual([1, 1])
})
