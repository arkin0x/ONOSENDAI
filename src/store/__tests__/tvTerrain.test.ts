/**
 * tvTerrain.test.ts - TERRAIN on Cyberspace TV, the engine
 * (store/useTvTerrain.ts) and where it is drawn, against a mock canonical
 * relay (throwaway keys; nothing reaches a real relay; no worker in Node, so
 * the blocks jobs run on the page, the same code).
 *
 * - A shot coming is read ahead: its beats flagged TERRAIN, the chunks round
 *   them read.
 * - On screen, a TERRAIN shot draws its avatar's chunk and neighbours (27 at
 *   most) with their meshes; asked again, nothing is meshed twice; off
 *   TERRAIN, nothing is drawn; TV's region keys go when TV ends.
 * - Block shading: the site's /tv lights each chunk by the viewer's Block
 *   shading setting (its light worked out and cached, the chunk drawn once
 *   it is in); the stream never does, and no light job runs there.
 * - The viewer's own field is never drawn during TV: the TV scene does not
 *   mount it, and it stays hidden while TV is on however it is mounted.
 */

import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.test',
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: 'not in tests' })),
  queryAnyUnverified: vi.fn(async () => ({ events: [], trouble: 'not in tests' })),
  query: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  subscribe: vi.fn(() => () => {}),
}))

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { chunkKey, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { LAYER_KIND, encodePlane, layerTags, plaintextJson } from '../../lib/terrain/blockLayer'
import { encryptForRegion } from '../../lib/shardCrypto'
import type { NostrEvent } from '../../lib/events'
import { chunkRegionKeyOf, type TvTerrainDeps } from '../../lib/tv/terrainReader'
import { shotOpensAt, stayBeat, type Beat, type Shot } from '../../lib/tv/director'
import { afterBeat, stayPlays } from '../useTv'
import { MAX_DRAWN, TV_TERRAIN_ON_STREAM, setTvTerrainSearchForTest, tvTerrainOn, liveTvTerrainDepsForTest, readRing, tvRegionKeysHeld, tvTerrainReader, setTvTerrainDeps, startTvTerrain, stopTvTerrain, terrainOn, tvLighting, tvTerrainIdle, tvTerrainLightsKept, tvTerrainMeshesKept, meshKeyOf, setTvGhostRule, tvTerrainEdits, tvTerrainHasMesh, tvTerrainTick, tvTerrainVoxels, useTvTerrain, type TvTerrainFrame } from '../useTvTerrain'
import { setBroadcastForTest } from '../../lib/tv/broadcast'
import { useLayers } from '../useLayers'
import { LIGHT_BYTES } from '../../lib/terrain/light'
import { fieldVisible } from '../../scene/TerrainLayer'
import { stayLabel } from '../../scene/tvPainter'

const BASE: ChunkBase = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 }
const settle = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function until(ok: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out')
    await settle()
  }
}

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const builder = generateSecretKey()
const builderPk = getPublicKey(builder)

async function surveyLayer(base: ChunkBase, createdAt: number): Promise<NostrEvent> {
  const g = generate(base, null, 2).blocks
  const plane = encodePlane(0, true, g, g, { revision: 2, surveyed: createdAt })
  const { key, lookupId } = chunkRegionKeyOf(base)
  return finalizeEvent({ kind: LAYER_KIND, created_at: createdAt, tags: layerTags({ lookupId, author: pk, encrypted: await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] })) }), content: '' }, builder) as unknown as NostrEvent
}

function mockDeps(events: NostrEvent[]): { deps: Partial<TvTerrainDeps>; asked: Filter[] } {
  const asked: Filter[] = []
  return {
    asked,
    deps: {
      query: async (f) => {
        asked.push(f)
        const d = (f as { '#d'?: string[] })['#d']
        return events
          .filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (f.until === undefined || e.created_at <= f.until))
          .filter((e) => !d || e.tags.some((t) => t[0] === 'd' && d.includes(t[1])))
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, f.limit ?? Infinity)
      },
      keyStatus: async (_a, keys) => new Map(keys.map((k) => [k, k === builderPk ? 'valid' as const : 'void' as const])),
      ground: async (b, r) => generate(b, null, r).blocks,
      verify: (e) => verifyEvent(e as Parameters<typeof verifyEvent>[0]),
      muted: () => new Set(),
      now: () => 1_800_000_000_000,
    },
  }
}

function beat(t: number, from: number, to: number): Beat {
  const p = (dx: number) => ({ x: BASE.x + BigInt(dx), y: BASE.y + 20n, z: BASE.z + 10n })
  return { id: `${t.toString(16)}`.padStart(64, 'c'), pubkey: pk, at: t, action: { type: 'hop', position: p(to), plane: 0 } as unknown as Beat['action'], from: { position: p(from), plane: 0 } }
}

function tripOf(beats: Beat[]): Shot {
  return { id: beats[0].id, kind: 'trip', pubkey: pk, beats, start: beats[0].at, end: beats[beats.length - 1].at, offsets: beats.map((_, i) => 1.2 + i), length: beats.length + 4 }
}

afterEach(() => {
  stopTvTerrain()
  setTvTerrainDeps(null)
  setBroadcastForTest(null)
  setTvTerrainSearchForTest(null)
  useLayers.setState({ blockShading: true })
})

/** A TERRAIN shot over BASE read ahead and put on screen at 1101; resolves once its chunks are drawn and nothing is left to do. */
async function onScreen(): Promise<TvTerrainFrame> {
  const m = mockDeps([await surveyLayer(BASE, 1000), finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent])
  setTvTerrainDeps(m.deps)
  startTvTerrain()
  const shot = tripOf([beat(1100, 4, 5), beat(1101, 5, 6)])
  tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
  await until(() => shot.beats.every((b) => b.terrain) && tvTerrainIdle())
  const frame: TvTerrainFrame = { shot, tapeTime: 1101, avatars: { [pk]: { position: shot.beats[1].action.position, plane: 0 } }, terrain: { mode: 'orbit', shot: shot.id } }
  await until(() => { tvTerrainTick(frame, []); return useTvTerrain.getState().drawn.length > 0 && tvTerrainIdle() })
  return frame
}

describe('block lighting: the site\'s /tv lights its blocks, the stream never does', () => {
  it('on the site, with Block shading on, each chunk is drawn with its light, worked out once', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: true })
    expect(tvLighting()).toBe(true)
    const frame = await onScreen()
    const d = useTvTerrain.getState().drawn[0]
    expect(d.light).not.toBeNull()
    expect(d.light!.length).toBe(LIGHT_BYTES)
    const kept = tvTerrainLightsKept()
    expect(kept).toBeGreaterThan(0)
    tvTerrainTick({ ...frame, tapeTime: 1100 }, [])
    expect(tvTerrainIdle()).toBe(true)
    expect(tvTerrainLightsKept()).toBe(kept)
  }, 30_000)

  it('on the site, with Block shading off, no light', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    expect(tvLighting()).toBe(false)
    await onScreen()
    expect(useTvTerrain.getState().drawn[0].light).toBeNull()
    expect(tvTerrainLightsKept()).toBe(0)
  }, 30_000)

  it('on the stream (TERRAIN let on there by tvTerrain=1), never: no light job runs even with Block shading on', async () => {
    setBroadcastForTest(true)
    setTvTerrainSearchForTest('?broadcast=1&tvTerrain=1')
    useLayers.setState({ blockShading: true })
    expect(tvLighting()).toBe(false)
    await onScreen()
    const d = useTvTerrain.getState().drawn[0]
    expect(d.light).toBeNull()
    expect(d.lightKey).toBeNull()
    expect(tvTerrainLightsKept()).toBe(0)
  }, 30_000)
})

describe('the TV terrain engine', () => {
  it('reads a shot ahead, flags its TERRAIN beats, draws its avatar\'s chunks with meshes, and meshes nothing twice', async () => {
    const m = mockDeps([await surveyLayer(BASE, 1000), finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent])
    setTvTerrainDeps(m.deps)
    startTvTerrain()
    const shot = tripOf([beat(1100, 4, 5), beat(1101, 5, 6), beat(1102, 6, 7)])
    const empty: TvTerrainFrame = { shot: null, tapeTime: null, avatars: {}, terrain: null }
    tvTerrainTick(empty, [shot])
    await until(() => shot.beats.every((b) => b.terrain) && tvTerrainIdle())
    // The ring beyond was read for the borders: 125 chunks in batches of 25 at most.
    const layerAsks = m.asked.filter((f) => f.kinds?.[0] === LAYER_KIND)
    expect(layerAsks.length).toBeGreaterThan(1)
    expect(layerAsks.every((f) => ((f as { '#d': string[] })['#d']).length <= 25)).toBe(true)

    const frame: TvTerrainFrame = { shot, tapeTime: 1101, avatars: { [pk]: { position: shot.beats[1].action.position, plane: 0 } }, terrain: { mode: 'orbit', shot: shot.id } }
    expect(terrainOn(frame)).toBe(true)
    await until(() => { tvTerrainTick(frame, []); return useTvTerrain.getState().drawn.length > 0 && tvTerrainIdle() })
    const drawn = useTvTerrain.getState().drawn
    expect(drawn.length).toBeLessThanOrEqual(MAX_DRAWN)
    expect(drawn.map((d) => d.key)).toEqual([chunkKey(BASE)])
    expect(drawn[0].mesh.quads).toBeGreaterThan(0)
    const kept = tvTerrainMeshesKept()
    // Asked again, at another moment with the same blocks: the same mesh, nothing made.
    tvTerrainTick({ ...frame, tapeTime: 1102 }, [])
    expect(tvTerrainIdle()).toBe(true)
    expect(tvTerrainMeshesKept()).toBe(kept)
    expect(useTvTerrain.getState().drawn[0].meshKey).toBe(drawn[0].meshKey)
    // Before the survey on tape: nothing to draw.
    tvTerrainTick({ ...frame, tapeTime: 900 }, [])
    expect(useTvTerrain.getState().drawn).toHaveLength(0)
    // Not a TERRAIN shot: nothing drawn.
    tvTerrainTick({ ...frame, terrain: null }, [])
    expect(useTvTerrain.getState().drawn).toHaveLength(0)
    expect(tvRegionKeysHeld()).toBeGreaterThan(0)
    stopTvTerrain()
    expect(tvRegionKeysHeld()).toBe(0)
  }, 30_000)

  it('keeps the blocks round the avatar for TV\'s camera, and lets them go off TERRAIN', async () => {
    const frame = await onScreen()
    await until(() => { tvTerrainTick(frame, []); return tvTerrainVoxels.cells[13] instanceof Uint8Array })
    expect(tvTerrainVoxels.corner).toEqual({ x: BASE.x - 32n, y: BASE.y - 32n, z: BASE.z - 32n, plane: 0 })
    // The surveyed chunk's blocks; its unsurveyed neighbours hold nothing.
    expect((tvTerrainVoxels.cells[13] as Uint8Array).some((b) => b !== 0)).toBe(true)
    expect(tvTerrainVoxels.cells.filter((c) => c === null).length).toBe(26)
    tvTerrainTick({ ...frame, terrain: null }, [])
    expect(tvTerrainVoxels.corner).toBeNull()
    expect(tvTerrainVoxels.cells.every((c) => c === undefined)).toBe(true)
  }, 30_000)

  it('reads nothing for a trip of long hops', async () => {
    const m = mockDeps([])
    setTvTerrainDeps(m.deps)
    startTvTerrain()
    const far = tripOf([beat(1100, 0, 4000), beat(1101, 4000, 8000)])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [far])
    await settle(50)
    expect(m.asked).toHaveLength(0)
  })

  it('a TERRAIN camera named for another shot is not on', () => {
    const shot = tripOf([beat(1100, 1, 2)])
    expect(terrainOn({ shot, terrain: { mode: 'orbit', shot: 'another' } })).toBe(false)
    expect(terrainOn({ shot: null, terrain: { mode: 'orbit', shot: shot.id } })).toBe(false)
  })
})

describe('TERRAIN on the stream: off until the box is measured', () => {
  it('is off by default on the stream and on on the site; tvTerrain=1 lets it on for the stream', () => {
    expect(TV_TERRAIN_ON_STREAM).toBe(false)
    setBroadcastForTest(false)
    expect(tvTerrainOn('')).toBe(true)
    setBroadcastForTest(true)
    expect(tvTerrainOn('?broadcast=1')).toBe(false)
    expect(tvTerrainOn('?broadcast=1&tvTerrain=1')).toBe(true)
  })

  it('on the stream without the flag, reads no layers and draws no chunks', async () => {
    setBroadcastForTest(true)
    setTvTerrainSearchForTest('?broadcast=1')
    const m = mockDeps([await surveyLayer(BASE, 1000), finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent])
    setTvTerrainDeps(m.deps)
    startTvTerrain()
    expect(tvTerrainReader()).toBeNull()
    const shot = tripOf([beat(1100, 4, 5), beat(1101, 5, 6)])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    const frame: TvTerrainFrame = { shot, tapeTime: 1101, avatars: { [pk]: { position: shot.beats[1].action.position, plane: 0 } }, terrain: { mode: 'orbit', shot: shot.id } }
    for (let i = 0; i < 5; i++) { tvTerrainTick(frame, []); await settle(20) }
    expect(m.asked).toHaveLength(0)
    expect(shot.beats.some((b) => b.terrain)).toBe(false)
    expect(useTvTerrain.getState().drawn).toHaveLength(0)
    expect(tvRegionKeysHeld()).toBe(0)
  })
})

describe('what is read round a TERRAIN shot', () => {
  it('on the stream, the drawn ring and every neighbour, whose crafted pieces join (125); on the site, lit, the rows over the sky too (175)', () => {
    expect(readRing(BASE, false)).toHaveLength(125)
    expect(readRing(BASE, true)).toHaveLength(175)
  })

  it('stopping TV mid-read leaves no region key and asks nothing more', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((res) => { release = res })
    let asked = 0
    const m = mockDeps([await surveyLayer(BASE, 1000)])
    setTvTerrainDeps({ ...m.deps, query: async (f) => { asked++; await held; return m.deps.query!(f) } })
    startTvTerrain()
    const reader = tvTerrainReader()!
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [tripOf([beat(1100, 4, 5)])])
    await settle(10)
    const before = asked
    expect(before).toBeGreaterThan(0)
    stopTvTerrain()
    release()
    await settle(50)
    expect(asked).toBe(before)
    expect(reader.keysHeld()).toBe(0)
    expect(tvRegionKeysHeld()).toBe(0)
  })
})

describe('the live deps once TV has ended', () => {
  it('a builder key\'s status asks no relay once TV has ended', async () => {
    const relay = await import('../../lib/relay')
    const calls = (relay.queryAnyChecked as unknown as { mock: { calls: unknown[] } }).mock.calls
    const pageCalls = (relay.queryAnyUnverified as unknown as { mock: { calls: unknown[] } }).mock.calls
    const before = calls.length
    const pagesBefore = pageCalls.length
    const deps = liveTvTerrainDepsForTest({ ended: true })
    await expect(deps.keyStatus(pk, [builderPk])).rejects.toThrow('TV ended')
    await expect(deps.query({ kinds: [LAYER_KIND] })).rejects.toThrow('TV ended')
    expect(calls.length).toBe(before)
    expect(pageCalls.length).toBe(pagesBefore)
  })
})

describe('the viewer\'s own field during TV', () => {
  it('is never drawn while TV is on', () => {
    const s = { plane: 0 }
    expect(fieldVisible(s, 0, 0, false)).toBe(true)
    expect(fieldVisible(s, 0, 0, true)).toBe(false)
    expect(fieldVisible(s, 1, 0, false)).toBe(false)
    expect(fieldVisible(null, 0, 0, false)).toBe(false)
  })

  it('is not mounted in the TV scene, which draws the tape\'s blocks instead', () => {
    const scene = readFileSync('src/scene/Scene.tsx', 'utf8')
    const start = scene.indexOf('if (tv) {')
    expect(start).toBeGreaterThan(0)
    const tvBranch = scene.slice(start, scene.indexOf('\n  }\n', start))
    expect(tvBranch).toContain('<TvLayer')
    expect(tvBranch).not.toContain('<TerrainLayer')
    expect(readFileSync('src/scene/TvLayer.tsx', 'utf8')).toContain('<TvTerrain axes={axes} />')
  })
})


describe('BUILDING beats play only for a layer the TV terrain reader accepted (lib/tv/director.ts Beat stay)', () => {
  /** A layer by `signer` naming the avatar's key as author, for BASE at `t`: one block placed over the ground, no survey. */
  async function editLayer(signer: Uint8Array, t: number): Promise<NostrEvent> {
    const g = generate(BASE, null, 2).blocks
    const values = g.slice()
    for (let c = values.length - 1; c >= 0; c--) if (values[c] === 0) { values[c] = 1; break }
    const plane = encodePlane(0, false, values, g, { revision: 2, surveyed: 1000 })
    const { key, lookupId } = chunkRegionKeyOf(BASE)
    return finalizeEvent({ kind: LAYER_KIND, created_at: t, tags: layerTags({ lookupId, author: pk, encrypted: await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] })) }), content: '' }, signer) as unknown as NostrEvent
  }

  /** Read a walk and a BUILDING beat for `layer` ahead, as TV does, with `extra` events on the relay and these builder keys valid; resolves to the stay beat once read. */
  async function readAhead(layer: NostrEvent, extra: NostrEvent[], valid: string[]): Promise<Beat> {
    const m = mockDeps([await surveyLayer(BASE, 1000), layer, finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent, ...extra])
    setTvTerrainDeps({ ...m.deps, keyStatus: async (_a, keys) => new Map(keys.map((k) => [k, valid.includes(k) ? 'valid' as const : 'void' as const])) })
    startTvTerrain()
    const walkBeats = [beat(1100, 4, 5), beat(1101, 5, 6)]
    const stay = stayBeat(walkBeats[1], { id: layer.id, pubkey: pk, at: layer.created_at, lookupId: chunkRegionKeyOf(BASE).lookupId }, BASE)
    const shot = tripOf([...walkBeats, stay])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    await until(() => shot.beats.slice(0, 2).every((b) => b.terrain) && tvTerrainIdle())
    await settle(50)
    return stay
  }

  it('a layer by a valid builder key of its author: accepted', async () => {
    const second = generateSecretKey()
    const stay = await readAhead(await editLayer(second, 1105), [], [builderPk, getPublicKey(second)])
    expect(stay.accepted).toBe(true)
  }, 30_000)

  it('a layer naming the avatar as author, signed by a key the avatar never named (forged p): no beat', async () => {
    const forger = generateSecretKey()
    const stay = await readAhead(await editLayer(forger, 1105), [], [builderPk])
    expect(stay.accepted).toBeUndefined()
  }, 30_000)

  it('a move tagged no-broadcast within the reader\'s skew after the layer: no beat', async () => {
    const second = generateSecretKey()
    const layer = await editLayer(second, 1105)
    const tagged = finalizeEvent({ kind: 3333, created_at: 1105 + 60, tags: [['A', 'hop'], ['no-broadcast']], content: '' }, sk) as unknown as NostrEvent
    const stay = await readAhead(layer, [tagged], [builderPk, getPublicKey(second)])
    expect(stay.accepted).toBeUndefined()
  }, 30_000)

  it('plays only accepted, in the TERRAIN scene; the avatar keeps facing the way it last went', () => {
    const walkBeats = [beat(1100, 4, 5), beat(1101, 5, 6)]
    const stay = stayBeat(walkBeats[1], { id: 'e'.repeat(64), pubkey: pk, at: 1105, lookupId: 'x' }, BASE)
    expect(stayPlays(stay, true)).toBe(false)
    stay.accepted = true
    expect(stayPlays(stay, false)).toBe(false)
    expect(stayPlays(stay, true)).toBe(true)
    const was = afterBeat(afterBeat(undefined, walkBeats[0], 0), walkBeats[1], 0)
    expect(was.from).toEqual(walkBeats[0].action.position)
    const after = afterBeat(was, stay, 0)
    // Where it was, and the same move behind it: never a step of no length, which faces the black sun.
    expect(after.position).toEqual(was.position)
    expect(after.from).toEqual(was.from)
    expect(after.path).toBe(was.path)
    expect(after.at).toBe(1105)
  })
})

describe('TERRAIN edits on TV: a ghost before a layer reaches tape time, a burst when it does', () => {
  afterEach(() => { setTvGhostRule(null) })

  /** A walk over BASE and a layer by the avatar's second builder key at 1200 placing one block (tagged no-broadcast or not), read ahead; resolves once its shot's chunks are read. */
  async function setup(o: { tags?: string[][]; muted?: Set<string> } = {}): Promise<{ shot: Shot; frame: TvTerrainFrame; cell: number; edit: NostrEvent }> {
    const second = generateSecretKey()
    const g = generate(BASE, null, 2).blocks
    const values = g.slice()
    let cell = -1
    for (let c = values.length - 1; c >= 0; c--) if (values[c] === 0) { values[c] = 3; cell = c; break }
    const plane = encodePlane(0, false, values, g, { revision: 2, surveyed: 1000 })
    const { key, lookupId } = chunkRegionKeyOf(BASE)
    const edit = finalizeEvent({ kind: LAYER_KIND, created_at: 1200, tags: [...layerTags({ lookupId, author: pk, encrypted: await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] })) }), ...(o.tags ?? [])], content: '' }, second) as unknown as NostrEvent
    const m = mockDeps([await surveyLayer(BASE, 1000), edit, finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent])
    const valid = [builderPk, getPublicKey(second)]
    setTvTerrainDeps({ ...m.deps, ...(o.muted ? { muted: () => o.muted! } : {}), keyStatus: async (_a, keys) => new Map(keys.map((k) => [k, valid.includes(k) ? 'valid' as const : 'void' as const])) })
    startTvTerrain()
    const shot = tripOf([beat(1100, 4, 5), beat(1101, 5, 6)])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    await until(() => shot.beats.every((b) => b.terrain) && tvTerrainIdle())
    const frame: TvTerrainFrame = { shot, tapeTime: 1101, avatars: { [pk]: { position: shot.beats[1].action.position, plane: 0 } }, terrain: { mode: 'orbit', shot: shot.id } }
    return { shot, frame, cell, edit }
  }

  /** Draw `frame` until it is drawn and nothing is left to do. */
  async function drawn(frame: TvTerrainFrame): Promise<void> {
    await until(() => { tvTerrainTick(frame, []); return useTvTerrain.getState().drawn.length > 0 && tvTerrainIdle() })
    await settle(50)
    tvTerrainTick({ ...frame, tapeTime: frame.tapeTime! + 0.5 }, [])
    await settle(50)
  }

  it('ghosts the cell a layer published soon after will place; at its time, holds the old mesh, plays the burst, then shows the new one', async () => {
    setTvGhostRule((author) => author === pk)
    const { frame, cell } = await setup()
    await until(() => { tvTerrainTick(frame, []); return useTvTerrain.getState().drawn.length > 0 && tvTerrainIdle() && tvTerrainEdits.ghosts.size > 0 })
    const ghost = tvTerrainEdits.ghosts.get(chunkKey(BASE))!
    expect(ghost.cells.count).toBe(1)
    expect([ghost.cells.cells[0], ghost.cells.cells[1]]).toEqual([cell, 3])
    const before = useTvTerrain.getState().drawn[0]
    // Tape time reaches the layer: the old mesh held while the burst plays, its placed block dropping in.
    const at = { ...frame, tapeTime: 1201 }
    await until(() => { tvTerrainTick(at, []); return tvTerrainEdits.bursts.length > 0 })
    const burst = tvTerrainEdits.bursts[0]
    expect(burst.diff.placedAll).toBe(1)
    expect(burst.swapAt).toBeGreaterThan(burst.start)
    expect(useTvTerrain.getState().drawn[0].meshKey).toBe(before.meshKey)
    // The ghost is gone: the layer is no longer to come.
    expect(tvTerrainEdits.ghosts.size).toBe(0)
    // Once the block has landed, the new mesh.
    await until(() => { tvTerrainTick(at, []); return useTvTerrain.getState().drawn[0]?.meshKey !== before.meshKey })
    expect(performance.now()).toBeGreaterThanOrEqual(burst.swapAt)
    // Back in time (a cut to earlier tape): no burst, the old blocks at once.
    const bursts = tvTerrainEdits.bursts.length
    await until(() => { tvTerrainTick({ ...frame, tapeTime: 1102 }, []); return useTvTerrain.getState().drawn[0]?.meshKey === before.meshKey })
    expect(tvTerrainEdits.bursts.length).toBe(bursts)
    stopTvTerrain()
    expect(tvTerrainEdits.bursts).toHaveLength(0)
    expect(tvTerrainEdits.ghosts.size).toBe(0)
  }, 30_000)

  it('no ghost for an author the tape has not shown (or shown only before a move left off it): the director\'s rule', async () => {
    setTvGhostRule(() => false)
    const { frame } = await setup()
    await drawn(frame)
    expect(tvTerrainEdits.ghosts.size).toBe(0)
    // And none with no rule at all.
    setTvGhostRule(null)
    tvTerrainTick({ ...frame, tapeTime: 1102 }, [])
    await settle(50)
    expect(tvTerrainEdits.ghosts.size).toBe(0)
  }, 30_000)

  it('no ghost for a layer tagged no-broadcast', async () => {
    setTvGhostRule((author) => author === pk)
    const { frame } = await setup({ tags: [['no-broadcast']] })
    await drawn(frame)
    expect(tvTerrainEdits.ghosts.size).toBe(0)
  }, 30_000)

  it('no ghost for an author the viewer muted (the reader leaves all their layers out)', async () => {
    setTvGhostRule((author) => author === pk)
    const muted = new Set<string>()
    const { frame } = await setup({ muted })
    await until(() => { tvTerrainTick(frame, []); return tvTerrainEdits.ghosts.size > 0 })
    muted.add(pk)
    await until(() => { tvTerrainTick({ ...frame, tapeTime: 1102 }, []); return tvTerrainEdits.ghosts.size === 0 })
    expect(tvTerrainEdits.ghosts.size).toBe(0)
  }, 30_000)

  it('says what a BUILDING beat\'s layer did: one block placed (BUILDING), or a first survey with its ground (SURVEYING)', async () => {
    const { shot: walk, edit } = await setup()
    const lookupId = chunkRegionKeyOf(BASE).lookupId
    const build = stayBeat(walk.beats[1], { id: edit.id, pubkey: pk, at: 1200, lookupId }, BASE)
    const shot = tripOf([build])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    await until(() => build.edit !== undefined)
    expect(build.edit).toMatchObject({ kind: 'build', placed: 1, removed: 0 })
    expect(build.edit!.survey).toBeUndefined()
    // The survey by the avatar's first builder key at 1000: a first survey, its ground as the generator makes it.
    const r = tvTerrainReader()!
    const surveyId = r.asOf(BASE, 1000)!.layers.find((l) => l.createdAt === 1000)!.id
    const survey = stayBeat(walk.beats[1], { id: surveyId, pubkey: pk, at: 1000, lookupId }, BASE)
    const shot2 = tripOf([survey])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot2])
    await until(() => survey.edit !== undefined)
    expect(survey.edit!.kind).toBe('survey')
    expect(survey.edit!.survey).toMatchObject({ developed: false, surveyed: 1000 })
    expect(survey.edit!.survey!.hardness).toBeGreaterThanOrEqual(0)
    expect(survey.edit!.survey!.ground.length).toBeGreaterThan(0)
  }, 30_000)

  it('says MINING with the count when a layer takes more than it places', async () => {
    const { shot: walk } = await setup()
    const g = generate(BASE, null, 2).blocks
    const values = g.slice()
    const taken = new Set<number>()
    for (let c = 0; c < values.length && taken.size < 5; c++) if (values[c] !== 0) { values[c] = 0; taken.add(c) }
    const plane = encodePlane(0, false, values, g, { revision: 2, surveyed: 1000 }, taken)
    const { key, lookupId } = chunkRegionKeyOf(BASE)
    const miner = generateSecretKey()
    const dig = finalizeEvent({ kind: LAYER_KIND, created_at: 1250, tags: layerTags({ lookupId, author: pk, encrypted: await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] })) }), content: '' }, miner) as unknown as NostrEvent
    // The relay has it, its builder key valid for the avatar: read again with it.
    const m = mockDeps([await surveyLayer(BASE, 1000), dig, finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent])
    const valid = [builderPk, getPublicKey(miner)]
    stopTvTerrain()
    setTvTerrainDeps({ ...m.deps, keyStatus: async (_a, keys) => new Map(keys.map((k) => [k, valid.includes(k) ? 'valid' as const : 'void' as const])) })
    startTvTerrain()
    const mine = stayBeat(walk.beats[1], { id: dig.id, pubkey: pk, at: 1250, lookupId }, BASE)
    const shot = tripOf([mine])
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    await until(() => mine.edit !== undefined)
    expect(mine.edit).toMatchObject({ kind: 'mine', removed: 5, placed: 0 })
    expect(stayLabel(mine)).toBe('MINING · 5 BLOCKS')
  }, 30_000)

  it('a shot opening on a BUILDING beat is meshed ahead as it opens, a second before its layer (shotOpensAt)', async () => {
    const { shot: walk, edit } = await setup()
    const stay = stayBeat(walk.beats[1], { id: edit.id, pubkey: pk, at: 1200, lookupId: chunkRegionKeyOf(BASE).lookupId }, BASE)
    const shot = tripOf([stay])
    expect(shotOpensAt(shot)).toBe(1199)
    // Every mesh the walk made let go (TV terrain stopped and started again, the same relay): the opening's mesh can only come from this shot's own read-ahead.
    stopTvTerrain()
    startTvTerrain()
    expect(tvTerrainMeshesKept()).toBe(0)
    tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
    await until(() => shot.beats.every((b) => b.terrain) && tvTerrainIdle())
    await settle(50)
    expect(stay.accepted).toBe(true)
    const r = tvTerrainReader()!
    const opening = r.asOf(BASE, 1199)!
    const atLayer = r.asOf(BASE, 1200)!
    // The opening's blocks (before the layer) are meshed, not the layer's.
    expect(opening.signature).not.toBe(atLayer.signature)
    expect(tvTerrainHasMesh(meshKeyOf(r, opening, 1199))).toBe(true)
  }, 30_000)
})
