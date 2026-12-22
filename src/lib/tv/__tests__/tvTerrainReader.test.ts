/**
 * tvTerrainReader.test.ts - Cyberspace TV's TERRAIN reader
 * (lib/tv/terrainReader.ts) and TERRAIN beats (lib/tv/terrainShot.ts),
 * against a mock canonical relay. Every key is a throwaway made here;
 * nothing reaches a real relay.
 *
 * - As of tape time: a layer published at or before it counts whole; one
 *   published after counts only for its surveys dated by then, its cells left
 *   out (kept as `later` for the ghost to come); nothing surveyed yet shows
 *   nothing.
 * - Region keys: derived from the chunk's public corner into TV's own cache,
 *   never the keyring (no secrets database opened, no keyring module used).
 * - No-broadcast: a layer published while its author's newest move carried
 *   the tag (the tutorial), or tagged itself, is skipped; a relay that cannot
 *   say leaves it out and the chunk is read again later.
 * - TERRAIN beats: a small step into a chunk surveyed by then.
 * - Per-chunk caching: a chunk read once, its ground made once, its blocks
 *   stacked once per signature.
 * - Privacy: only public data, asked of the relay as kinds 33339 and 3333.
 */

import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { CELLS, chunkKey, type ChunkBase } from '../../terrain/coords'
import { generate, type GroundRevision } from '../../terrain/generate'
import { EMPTY } from '../../terrain/blocks'
import { LAYER_KIND, encodePlane, layerTags, plaintextJson } from '../../terrain/blockLayer'
import { encryptForRegion, regionKeyAt } from '../../shardCrypto'
import { NO_BROADCAST } from '../../noBroadcast'
import type { NostrEvent } from '../../events'
import type { KeyStatus } from '../../terrain/layerReader'
import { BACK_EVERY_MS, BACK_SPREAD_MS, NB_LOOKBACK_S, NB_WINDOW_PAGES, REREAD_FIRST_MS, REREAD_MOST_MS, TV_FIRST_USE_OPENS, TV_READ_AGAIN_MS, TV_RELAY_CAP, TV_UNKNOWN_FRESH_MS, TvTerrainReader, chunkRegionKeyOf, cutOff, farReaderLimits, layerBytes, layersAsOf, rereadPause, tvStackView, type TvTerrainDeps } from '../terrainReader'
import { flagTerrainBeats, isTerrainShot, neighbourhood, terrainStep, TERRAIN_STEP_GIBSONS } from '../terrainShot'
import type { Beat, Shot } from '../director'

const BASE: ChunkBase = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 }
const ground2 = generate(BASE, null, 2).blocks
const airCells: number[] = []
const solidCells: number[] = []
for (let i = CELLS - 1; i >= 0 && (airCells.length < 4 || solidCells.length < 2); i--) {
  if (ground2[i] === EMPTY && airCells.length < 4) airCells.push(i)
}
for (let i = 0; i < CELLS && solidCells.length < 2; i++) if (ground2[i] !== EMPTY) solidCells.push(i)

interface Who { sk: Uint8Array; pk: string; builder: Uint8Array; builderPk: string }
function who(): Who {
  const sk = generateSecretKey()
  const builder = generateSecretKey()
  return { sk, pk: getPublicKey(sk), builder, builderPk: getPublicKey(builder) }
}

/** A layer by `w` in `base`: surveyed (first at `surveyed`) or not, with `set` cells changed. */
async function layerOf(w: Who, o: { createdAt: number; survey?: boolean; surveyed?: number; revision?: GroundRevision; set?: Array<[number, number]>; tags?: string[][]; base?: ChunkBase }): Promise<NostrEvent> {
  const base = o.base ?? BASE
  const revision = o.revision ?? 2
  const g = base === BASE && revision === 2 ? ground2 : generate(base, null, revision).blocks
  const survey = o.survey ?? true
  const values = survey ? g.slice() : new Uint8Array(CELLS)
  for (const [c, v] of o.set ?? []) values[c] = v
  const plane = encodePlane(base.plane as 0 | 1, survey, values, g, { revision, surveyed: o.surveyed ?? o.createdAt })
  const { key, lookupId } = chunkRegionKeyOf(base)
  const encrypted = await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] }))
  return finalizeEvent({ kind: LAYER_KIND, created_at: o.createdAt, tags: [...layerTags({ lookupId, author: w.pk, encrypted }), ...(o.tags ?? [])], content: '' }, w.builder) as unknown as NostrEvent
}

/** A movement action by `w` at `t`, tagged no-broadcast or not. */
function moveOf(w: Who, t: number, hidden = false): NostrEvent {
  return finalizeEvent({ kind: 3333, created_at: t, tags: [['A', 'hop'], ...(hidden ? [[NO_BROADCAST]] : [])], content: '' }, w.sk) as unknown as NostrEvent
}

/** The mock canonical relay: NIP-01 matching of kinds, authors, #d, until and limit, newest first. */
function relay(events: NostrEvent[], o: { failMoves?: boolean } = {}) {
  const asked: Filter[] = []
  const grounds: string[] = []
  const valid = new Set<string>()
  const deps: TvTerrainDeps = {
    query: async (f) => {
      asked.push(f)
      if (o.failMoves && f.kinds?.includes(3333)) throw new Error('not heard')
      const d = (f as { '#d'?: string[] })['#d']
      return events
        .filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (f.since === undefined || e.created_at >= f.since) && (f.until === undefined || e.created_at <= f.until))
        .filter((e) => !d || e.tags.some((t) => t[0] === 'd' && d.includes(t[1])))
        .sort((a, b) => b.created_at - a.created_at)
        // As the canonical relay answers: the limit asked, never more than its max_limit of 500.
        .slice(0, Math.min(f.limit ?? TV_RELAY_CAP, TV_RELAY_CAP))
    },
    keyStatus: async (_author, keys) => new Map(keys.map((k): [string, KeyStatus] => [k, valid.has(k) ? 'valid' : 'void'])),
    ground: async (b, r) => { grounds.push(`${chunkKey(b)}|${r}`); return generate(b, null, r).blocks },
    verify: (e) => verifyEvent(e as Parameters<typeof verifyEvent>[0]),
    muted: () => new Set(),
    now: () => 1_800_000_000_000,
  }
  return { deps, asked, grounds, valid }
}

describe('as of tape time', () => {
  it('counts a layer published by then whole, only the surveys of one published later, and nothing before the first survey', async () => {
    const a = who(), b = who()
    const A = await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8]] })
    // B was first surveyed at 900 and last published at 3000: its cells at 950 or 2000 are not known.
    const B = await layerOf(b, { createdAt: 3000, surveyed: 900, set: [[airCells[1], 8], [solidCells[0], EMPTY]] })
    const r = relay([A, B, moveOf(a, 950), moveOf(b, 850)])
    r.valid.add(a.builderPk).add(b.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])

    expect(reader.surveyedAsOf(BASE, 800)).toBe(false)
    expect(await reader.blocksAsOf(BASE, 800)).toBeNull()

    const at950 = reader.asOf(BASE, 950)!
    expect(at950.surveyed).toBe(true)
    expect(at950.layers).toHaveLength(0)
    expect(at950.later.map((l) => l.id).sort()).toEqual([A.id, B.id].sort())
    const g950 = (await reader.blocksAsOf(BASE, 950))!
    expect(g950[airCells[0]]).toBe(EMPTY)
    expect(g950[airCells[1]]).toBe(EMPTY)
    expect(g950[solidCells[0]]).toBe(ground2[solidCells[0]])

    const at2000 = reader.asOf(BASE, 2000)!
    expect(at2000.layers.map((l) => l.id)).toEqual([A.id])
    expect(at2000.later.map((l) => l.id)).toEqual([B.id])
    const g2000 = (await reader.blocksAsOf(BASE, 2000))!
    expect(g2000[airCells[0]]).toBe(8)
    expect(g2000[airCells[1]]).toBe(EMPTY)
    expect(g2000[solidCells[0]]).toBe(ground2[solidCells[0]])

    const g3000 = (await reader.blocksAsOf(BASE, 3000))!
    expect(g3000[airCells[0]]).toBe(8)
    expect(g3000[airCells[1]]).toBe(8)
    expect(g3000[solidCells[0]]).toBe(EMPTY)
    expect(reader.asOf(BASE, 3000)!.later).toHaveLength(0)
  })

  it('a later layer never lends its cells or its date as of an earlier time (layersAsOf)', async () => {
    const a = who()
    const L = await layerOf(a, { createdAt: 3000, surveyed: 900, set: [[airCells[2], 8]] })
    const r = relay([L, moveOf(a, 800)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    const layer = reader.asOf(BASE, 4000)!.layers[0]
    const split = layersAsOf([layer], 0, 1000)
    expect(split.counted).toHaveLength(0)
    expect(split.stack).toHaveLength(1)
    expect(split.stack[0].planes[0].changed).toHaveLength(0)
    expect(split.stack[0].createdAt).toBe(-1)
    expect(layersAsOf([layer], 0, 800).stack).toHaveLength(0)
  })

  it('drops a layer whose builder key is not valid for its author (layerReader §4.4)', async () => {
    const a = who()
    const A = await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8]] })
    const r = relay([A, moveOf(a, 900)])
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(false)
  })

  it('leaves out an author the viewer blocked, as TV leaves out their moves', async () => {
    const a = who()
    const A = await layerOf(a, { createdAt: 1000 })
    const r = relay([A, moveOf(a, 900)])
    r.valid.add(a.builderPk)
    let muted = new Set<string>()
    const reader = new TvTerrainReader({ ...r.deps, muted: () => muted })
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(true)
    muted = new Set([a.pk])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(false)
  })
})

describe('region keys stay out of the keyring', () => {
  it('derives each chunk key from its public corner into the reader\'s own cache, opens no secrets database, and lets them go with the reader', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000 }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    const other = new TvTerrainReader(r.deps)
    await reader.prepare(neighbourhood(BASE))
    expect(reader.keysHeld()).toBe(27)
    expect(other.keysHeld()).toBe(0)
    // The same key any reader derives from the coordinate: public, held nowhere else.
    const rk = regionKeyAt(BASE, 5, 5)
    expect(reader.regionKey(BASE).lookupId).toBe(rk.lookupId)
    const dbs = await indexedDB.databases()
    expect(dbs.map((d) => d.name)).not.toContain('onosendai:secrets')
    reader.end()
    expect(reader.keysHeld()).toBe(0)
    expect(() => reader.regionKey(BASE)).toThrow()
  })

  it('stopped mid-batch: no key is left and no further question goes out', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000 }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    let release: () => void = () => {}
    const held = new Promise<void>((res) => { release = res })
    let asked = 0
    const reader = new TvTerrainReader({ ...r.deps, query: async (f) => { asked++; await held; return r.deps.query(f) } })
    const job = reader.prepare(neighbourhood(BASE))
    await new Promise((res) => setTimeout(res, 10))
    const before = asked
    expect(before).toBeGreaterThan(0)
    expect(reader.keysHeld()).toBeGreaterThan(0)
    reader.end()
    release()
    await job
    await reader.prepare([BASE])
    expect(asked).toBe(before)
    expect(reader.keysHeld()).toBe(0)
    expect(reader.has(BASE)).toBe(false)
  })

  it('never imports the keyring, the secrets store or the viewer\'s own TERRAIN reader', () => {
    for (const f of ['src/lib/tv/terrainReader.ts', 'src/store/useTvTerrain.ts', 'src/lib/tv/terrainShot.ts']) {
      const src = readFileSync(f, 'utf8')
      const imports = src.split('\n').filter((l) => /^import /.test(l)).join('\n')
      expect(imports, f).not.toMatch(/secrets|useSecrets|useKeyring|terrainShare|foundCache|useShards/)
    }
  })
})

describe('no-broadcast stretches', () => {
  it('skips a layer published while its author\'s newest move carried the tag, and one tagged itself', async () => {
    const tutorial = who(), later = who(), self = who()
    const T1 = await layerOf(tutorial, { createdAt: 1000, set: [[airCells[0], 8]] })
    const L = await layerOf(later, { createdAt: 1000, survey: false, set: [[airCells[1], 9]] })
    const S = await layerOf(self, { createdAt: 1000, survey: false, set: [[airCells[2], 10]], tags: [[NO_BROADCAST]] })
    // The tutorial's player: tagged at 990, just before the publish. The other: tagged long before the look-back, untagged since.
    const r = relay([T1, L, S, moveOf(tutorial, 400), moveOf(tutorial, 990, true), moveOf(later, 50, true), moveOf(later, 990), moveOf(self, 990)])
    r.valid.add(tutorial.builderPk).add(later.builderPk).add(self.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    const at = reader.asOf(BASE, 2000)!
    expect(at.layers.map((l) => l.author)).toEqual([later.pk])
    // The tutorial's survey does not count either: nothing surveyed here on TV.
    expect(at.surveyed).toBe(false)
    const g = (await reader.blocksAsOf(BASE, 2000))!
    expect(g[airCells[0]]).toBe(0)
    expect(g[airCells[1]]).toBe(9)
    expect(g[airCells[2]]).toBe(0)
  })

  it('hides a layer when ANY action in its look-back carries the tag, not only the newest', async () => {
    const a = who()
    const L = await layerOf(a, { createdAt: 5000, survey: false, set: [[airCells[0], 9]] })
    const r = relay([L, moveOf(a, 5000 - 600, true), moveOf(a, 4999)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(reader.asOf(BASE, 6000)!.layers).toHaveLength(0)
  })

  it('hides a layer when a tagged action is dated just after its publish (clocks differ: the reviewer\'s skew probe)', async () => {
    const a = who()
    const L = await layerOf(a, { createdAt: 5000, survey: false, set: [[airCells[0], 9]] })
    const r = relay([L, moveOf(a, 4800), moveOf(a, 4900), moveOf(a, 5030, true), moveOf(a, 5090, true)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(reader.asOf(BASE, 6000)!.layers).toHaveLength(0)
  })

  it('leaves a layer out when its author has no action at all to judge it by, and reads it again later', async () => {
    const a = who()
    const L = await layerOf(a, { createdAt: 5000 })
    const events = [L]
    let now = 1_800_000_000_000
    const r = relay(events)
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader({ ...r.deps, now: () => now })
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 6000)).toBe(false)
    // The action comes in later (a long build without a move falls back to the newest few before the publish).
    events.push(moveOf(a, 5000 - NB_LOOKBACK_S - 100))
    now += TV_READ_AGAIN_MS
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 6000)).toBe(true)
  })

  it('asks for the actions once per author for a whole batch of chunks', async () => {
    const a = who()
    const other = { ...BASE, x: BASE.x + 32n }
    const r = relay([await layerOf(a, { createdAt: 1000 }), await layerOf(a, { createdAt: 1100, base: other }), moveOf(a, 950)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE, other])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(true)
    expect(reader.surveyedAsOf(other, 2000)).toBe(true)
    expect(r.asked.filter((f) => f.kinds?.[0] === 3333)).toHaveLength(1)
  })

  it('leaves a layer out when the relay cannot say, and reads the chunk again later', async () => {
    const a = who()
    const A = await layerOf(a, { createdAt: 1000 })
    let now = 1_800_000_000_000
    let fail = true
    const ok = relay([A, moveOf(a, 900)])
    ok.valid.add(a.builderPk)
    const r = { ...ok.deps, now: () => now, query: async (f: Filter) => { if (fail && f.kinds?.includes(3333)) throw new Error('not heard'); return ok.deps.query(f) } }
    const reader = new TvTerrainReader(r)
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(false)
    fail = false
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(false)
    now += TV_READ_AGAIN_MS
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(true)
  })
})

/** A beat from `from` to `to` (offsets in gibsons from BASE) at `t`. */
function beat(t: number, from: [number, number, number], to: [number, number, number], type = 'hop'): Beat {
  const p = (o: [number, number, number]) => ({ x: BASE.x + BigInt(o[0]), y: BASE.y + BigInt(o[1]), z: BASE.z + BigInt(o[2]) })
  return { id: `b${t}`.padEnd(64, '0'), pubkey: 'a'.repeat(64), at: t, action: { type, position: p(to), plane: 0 } as unknown as Beat['action'], from: { position: p(from), plane: 0 } }
}

describe('TERRAIN beats', () => {
  it('flags a small step into a chunk surveyed by its tape time; not a long hop, not before the survey, not a spawn', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000, surveyed: 1000 }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    const step = Number(TERRAIN_STEP_GIBSONS)
    const beats = [
      beat(900, [4, 4, 4], [5, 4, 4]),          // before the survey
      beat(1100, [5, 4, 4], [5 + step, 4, 4]),  // a step of 16: TERRAIN
      beat(1200, [5, 4, 4], [6 + step, 4, 4]),  // 17: too far
      beat(1300, [5, 4, 4], [5, 4, 4], 'spawn'),
    ]
    expect(terrainStep(beats[1])).toBe(true)
    expect(terrainStep(beats[2])).toBe(false)
    expect(flagTerrainBeats(beats, (b, t) => reader.surveyedAsOf(b, t))).toBe(true)
    expect(beats.map((b) => !!b.terrain)).toEqual([false, true, false, false])
  })

  it('plays a shot as TERRAIN only with a TERRAIN beat and every move small', () => {
    const small = beat(1100, [1, 1, 1], [2, 1, 1])
    small.terrain = true
    const shot = (beats: Beat[]): Shot => ({ id: beats[0].id, kind: 'trip', pubkey: beats[0].pubkey, beats, start: beats[0].at, end: beats[beats.length - 1].at, offsets: beats.map((_, i) => i), length: beats.length + 3 })
    expect(isTerrainShot(shot([small, beat(1101, [2, 1, 1], [3, 1, 1])]))).toBe(true)
    expect(isTerrainShot(shot([small, beat(1101, [2, 1, 1], [400, 1, 1])]))).toBe(false)
    expect(isTerrainShot(shot([beat(1100, [1, 1, 1], [2, 1, 1])]))).toBe(false)
  })

  it('keeps the drawn ring to the chunk and its 26 neighbours, inside the axes', () => {
    expect(neighbourhood(BASE)).toHaveLength(27)
    expect(neighbourhood({ x: 0n, y: 0n, z: 0n, plane: 0 })).toHaveLength(8)
  })
})

describe('per-chunk caching', () => {
  it('reads a chunk once, makes its ground once, and stacks its blocks once per signature', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8]] }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    await reader.prepare([BASE, BASE])
    await Promise.all([reader.prepare([BASE]), reader.prepare([BASE])])
    expect(r.asked.filter((f) => f.kinds?.includes(LAYER_KIND))).toHaveLength(1)
    const one = await reader.blocksAsOf(BASE, 2000)
    const two = await reader.blocksAsOf(BASE, 2500)
    expect(two).toBe(one)
    expect(r.grounds.filter((g) => g === `${chunkKey(BASE)}|2`)).toHaveLength(1)
    // The 26 not read yet, in questions of 25 at most (the relay sends 500 a filter): two more.
    await reader.prepare(neighbourhood(BASE))
    expect(r.asked.filter((f) => f.kinds?.includes(LAYER_KIND))).toHaveLength(3)
  })
})

describe('a chunk a layer landed in, while the relay does not answer', () => {
  const START = 1_800_000_000_000
  /** A viewer drawing the 27 chunks round BASE, all read; then the relay goes `down`. Each `tick` is half a second, as the far focus's. */
  async function viewer() {
    const r = relay([])
    const s = { now: START, down: false, asked: [] as Array<{ at: number; chunks: number }>, held: null as Array<() => void> | null }
    const reader = new TvTerrainReader({
      ...r.deps, now: () => s.now,
      query: async (f) => {
        s.asked.push({ at: s.now - START, chunks: (f as { '#d': string[] })['#d'].length })
        if (s.held) await new Promise<void>((go) => s.held!.push(go))
        if (s.down) throw new Error('no answer')
        return []
      },
    }, farReaderLimits(false))
    const ring = neighbourhood(BASE)
    reader.pin(ring)
    await reader.prepare(ring)
    s.asked.length = 0
    const land = () => new Promise<void>((done) => setImmediate(done))
    const tick = async (skip?: (key: string) => boolean): Promise<void> => { s.now += 500; reader.readDue(skip); await land() }
    return { s, reader, ring, tick, land }
  }

  it('is asked for again after pauses that grow to five minutes, all of them in one question: in ten minutes 6 or 7 in all', async () => {
    for (const [luck, most] of [[0, 6], [0.999, 7]]) {
      const random = vi.spyOn(Math, 'random').mockImplementation(() => luck)
      try {
        const { s, reader, ring, tick } = await viewer()
        s.down = true
        await reader.readAgain(ring.slice(0, 20))
        for (let i = 0; i < 1_200; i++) await tick()
        const at = s.asked.map((a) => a.at)
        expect(at).toHaveLength(most)
        const gaps = at.slice(1).map((t, i) => t - at[i])
        for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(Math.min(gaps[i - 1], REREAD_MOST_MS * 0.7))
        // The relay is back: one question for them all, within the longest pause, and then no more.
        s.down = false
        const before = s.asked.length
        for (let i = 0; i < 700; i++) await tick()
        expect(s.asked.length).toBe(before + 1)
        expect(s.asked.at(-1)!.chunks).toBeGreaterThan(19)
        // And the next to land is read at once.
        await reader.readAgain([ring[0]])
        expect(s.asked.length).toBe(before + 2)
      } finally { random.mockRestore() }
    }
  }, 60_000)

  it('pauses twice as long each time, five minutes at most', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 40, 5_000].map((n) => rereadPause(n, () => 0) / 1000)).toEqual([12, 24, 48, 96, 192, 300, 300, 300, 300])
    expect(rereadPause(1, () => 0.999)).toBeLessThan(REREAD_FIRST_MS * 0.76)
    expect(new Set(Array.from({ length: 50 }, () => rereadPause(1))).size).toBeGreaterThan(30)
  })

  it('is not asked for while nobody looks at it, and is once somebody does again', async () => {
    const { s, reader, ring, tick } = await viewer()
    s.down = true
    await reader.readAgain([BASE])
    expect(s.asked).toHaveLength(1)
    reader.pin([])
    for (let i = 0; i < 400; i++) await tick()
    expect(s.asked).toHaveLength(1)
    s.down = false
    reader.pin(ring)
    // Nor one your own field draws.
    await tick(() => true)
    expect(s.asked).toHaveLength(1)
    await tick()
    expect(s.asked).toHaveLength(2)
    await tick()
    expect(s.asked).toHaveLength(2)
  })

  it('is asked for again when only the question about its author went unanswered, and holds up no other chunk meanwhile', async () => {
    const a = who()
    const next = (n: number, base = BASE) => layerOf(a, { createdAt: n, set: base === BASE ? [[airCells[0], 8]] : [], base })
    const events = [moveOf(a, 950)]
    const o = { failMoves: false }
    const r = relay(events, o)
    r.valid.add(a.builderPk)
    let now = START
    const reader = new TvTerrainReader({ ...r.deps, now: () => now }, farReaderLimits(false))
    const ring = neighbourhood(BASE)
    const other = ring.find((b) => b.x !== BASE.x)!
    reader.pin(ring)
    await reader.prepare([BASE, other])
    const layerAsks = (): number => r.asked.filter((f) => f.kinds?.includes(LAYER_KIND)).length
    const tick = async (): Promise<void> => { now += 500; reader.readDue(); do await new Promise<void>((go) => setImmediate(go)); while (reader.batchesInFlight().now > 0) }
    events.push(await next(1000))
    o.failMoves = true
    await reader.readAgain([BASE])
    expect(reader.asOf(BASE, 2000)!.layers).toHaveLength(0)
    const first = layerAsks()
    // Seven and a half minutes: five of its six tries, however the pauses fall.
    for (let i = 0; i < 900; i++) await tick()
    expect(layerAsks() - first).toBe(5)
    // One that lands next door is read at once, whatever this one waits for.
    const before = layerAsks()
    await reader.readAgain([other])
    expect(layerAsks()).toBe(before + 1)
    o.failMoves = false
    for (let i = 0; i < 650; i++) await tick()
    expect(reader.asOf(BASE, 2000)!.layers).toHaveLength(1)
    const done = layerAsks()
    for (let i = 0; i < 650; i++) await tick()
    expect(layerAsks()).toBe(done)
  }, 60_000)

  it('news of a chunk is read at once, whatever the others wait for, and once it is read they wait no more', async () => {
    const { s, reader, ring, tick } = await viewer()
    s.down = true
    await reader.readAgain(ring.slice(0, 5))
    for (let i = 0; i < 800; i++) await tick()
    const asked = s.asked.length
    // Still down: asked at once all the same, and the others wait on.
    await reader.readAgain([ring[7]])
    expect(s.asked).toHaveLength(asked + 1)
    expect(s.asked.at(-1)!.chunks).toBe(1)
    for (let i = 0; i < 10; i++) await tick()
    expect(s.asked).toHaveLength(asked + 1)
    s.down = false
    await reader.readAgain([ring[8]])
    expect(s.asked).toHaveLength(asked + 2)
    await tick()
    expect(s.asked).toHaveLength(asked + 3)
    expect(s.asked.at(-1)!.chunks).toBe(6)
    for (let i = 0; i < 800; i++) await tick()
    expect(s.asked).toHaveLength(asked + 3)
  })

  /** BASE drawn with a block by each of two builders, then a third may land whose answer is not complete. */
  async function undecidable() {
    const a = who(), b = who(), c = who()
    const events = [moveOf(a, 950), moveOf(b, 950), await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8]] }), await layerOf(b, { createdAt: 1001, set: [[airCells[1], 8]] })]
    const o = { failMoves: false }
    const r = relay(events, o)
    const s = { now: START, unknown: false }
    const reader = new TvTerrainReader({ ...r.deps, now: () => s.now, keyStatus: async (_a, ks) => new Map(s.unknown ? [] : ks.map((k): [string, KeyStatus] => [k, r.valid.has(k) ? 'valid' : 'void'])) }, farReaderLimits(false))
    for (const w of [a, b, c]) r.valid.add(w.builderPk)
    reader.pin([BASE])
    await reader.prepare([BASE])
    const ids = (): string[] => reader.asOf(BASE, 5000)!.layers.map((l) => l.id).sort()
    const asks = (): number => r.asked.filter((f) => f.kinds?.includes(LAYER_KIND)).length
    const tick = async (): Promise<void> => { s.now += 500; reader.readDue(); do await new Promise<void>((go) => setImmediate(go)); while (reader.batchesInFlight().now > 0) }
    return { a, b, c, events, o, r, s, reader, ids, asks, tick }
  }

  it('what is drawn stays while an answer is only half in, and goes when a whole one says so', async () => {
    const { a, b, events, o, r, s, reader, ids, tick } = await undecidable()
    const both = ids()
    expect(both).toHaveLength(2)
    // Long after, when what was known of their keys is asked anew, and not answered.
    s.now += 11 * 60_000
    s.unknown = true
    await reader.readAgain([BASE])
    expect(ids()).toEqual(both)
    // A newer version of one, not decided either, and the other missing from an answer that may be cut off: both stay.
    o.failMoves = true
    const newer = await layerOf(a, { createdAt: 1200, set: [[airCells[2], 8]] })
    const first = events.find((e) => e.kind === LAYER_KIND && e.pubkey === a.builderPk)!
    events.splice(2, 2, newer)
    const { lookupId } = chunkRegionKeyOf(BASE)
    const filler = Array.from({ length: TV_RELAY_CAP }, (_, i) => ({ ...newer, id: `f${i}`, pubkey: 'f'.repeat(64), created_at: 9_000, tags: [['d', lookupId]] }))
    events.push(...filler)
    await reader.readAgain([BASE])
    expect(ids()).toEqual(both)
    // Its list complete: the one no longer in it goes, the other stays as it was until its newer version is decided.
    events.splice(events.length - filler.length, filler.length)
    await reader.readAgain([BASE])
    expect(ids()).toEqual([first.id])
    // The whole answer: the newer one.
    o.failMoves = false
    s.unknown = false
    for (let i = 0; i < 100; i++) await tick()
    expect(ids()).toEqual([newer.id])
    // A key that is withdrawn takes its layer away at once, whatever else is open.
    const open = await layerOf(b, { createdAt: 1300 })
    events.push(open)
    r.valid.delete(a.builderPk)
    events.splice(events.findIndex((e) => e.kind === 3333 && e.pubkey === b.pk), 1)
    s.now += 11 * 60_000
    await reader.readAgain([BASE])
    expect(ids()).toEqual([])
  }, 60_000)

  it('one whose answer stays incomplete is asked for six times more, then only on news of it, drawn anew, or the relay back', async () => {
    const { c, events, reader, asks, ids, tick } = await undecidable()
    events.push(await layerOf(c, { createdAt: 1100 }))
    const many = async (n = 2_400): Promise<number> => { const was = asks(); for (let i = 0; i < n; i++) await tick(); return asks() - was }
    await reader.readAgain([BASE])
    expect(await many()).toBe(6)
    expect(await many()).toBe(0)
    await reader.readAgain([BASE])
    expect(await many()).toBe(6)
    reader.pin([])
    await tick()
    reader.pin([BASE])
    expect(await many()).toBe(7)
    expect(await many()).toBe(0)
    reader.relayBack()
    expect(await many(10)).toBe(1)
    expect(await many()).toBe(6)
    // Six tries last, however often there is news next door or the connection comes and goes.
    await reader.readAgain([BASE])
    const next = neighbourhood(BASE)[0]
    reader.pin([BASE, next])
    const was = asks()
    for (let i = 0; i < 12; i++) { await reader.readAgain([next]); await tick() }
    // News twelve times, and of the six tries one that it brought forward.
    expect(asks() - was).toBe(13)
    // The connection comes back a few times while it still has tries: they come sooner, and are no more.
    for (let i = 0; i < 300; i++) { if (i % 100 === 10) reader.relayBack(i === 10 ? [BASE] : []); await tick() }
    expect(asks() - was).toBeLessThan(18)
    expect(asks() - was).toBeGreaterThan(14)
    await many()
    expect(asks() - was).toBe(18)
    // Known at last, and then never asked for again.
    events.push(moveOf(c, 1050))
    await reader.readAgain([BASE])
    expect(ids()).toHaveLength(3)
    expect(await many()).toBe(0)
  }, 60_000)

  it('is asked for within seconds once the relay is back', async () => {
    const waited: number[] = []
    for (let n = 0; n < 20; n++) {
      const { s, reader, ring, tick } = await viewer()
      s.down = true
      await reader.readAgain(ring.slice(0, 20))
      for (let i = 0; i < 800; i++) await tick()
      const asked = s.asked.length
      s.down = false
      const back = s.now
      reader.relayBack()
      for (let i = 0; i < 20; i++) await tick()
      expect(s.asked).toHaveLength(asked + 1)
      waited.push(s.asked.at(-1)!.at + START - back)
    }
    expect(Math.max(...waited)).toBeLessThanOrEqual(BACK_SPREAD_MS + 500)
    expect(new Set(waited).size).toBeGreaterThan(2)
  }, 60_000)

  it('keeps a steady pace while the connection comes and goes', async () => {
    const { s, reader, tick } = await viewer()
    s.down = true
    await reader.readAgain([BASE])
    for (let i = 0; i < 1_200; i++) { if (i % 20 === 10) reader.relayBack(); await tick() }
    expect(s.asked.length).toBeLessThanOrEqual(3 + 2 * 600_000 / BACK_EVERY_MS)
  }, 60_000)

  it('a question out as the relay came back, and lost, does not start the long pause again', async () => {
    const { s, reader, tick, land } = await viewer()
    s.down = true
    await reader.readAgain([BASE])
    for (let i = 0; i < 400; i++) await tick()
    s.held = []
    while (s.held.length === 0) await tick()
    const asked = s.asked.length
    await tick()
    reader.relayBack()
    await tick()
    const held = s.held
    s.held = null
    held.forEach((go) => go())
    await land()
    s.down = false
    for (let i = 0; i < 10; i++) await tick()
    expect(s.asked).toHaveLength(asked + 1)
  })

  /** The far focus's tick for a viewer who arrives while the relay is down: what is not read is wanted, and what is due asked for. */
  async function arriving() {
    const r = relay([])
    const s = { now: START, down: true, asked: [] as number[] }
    const reader = new TvTerrainReader({ ...r.deps, now: () => s.now, query: async (f) => { s.asked.push(s.now - START); if (s.down) throw new Error('no answer'); return r.deps.query(f) } }, farReaderLimits(false))
    const ring = neighbourhood(BASE)
    reader.pin(ring)
    const unread = (): ChunkBase[] => ring.filter((b) => !reader.has(b))
    const tick = async (skip?: (key: string) => boolean): Promise<void> => {
      s.now += 500
      void reader.prepare(unread())
      reader.readDue(skip)
      await new Promise<void>((done) => setImmediate(done))
    }
    return { s, reader, unread, tick }
  }

  it('one never read follows the same pauses when its first read fails, and is read within seconds once the relay is back', async () => {
    for (const luck of [0, 0.999]) {
      const random = vi.spyOn(Math, 'random').mockImplementation(() => luck)
      try {
        const { s, reader, unread, tick } = await arriving()
        for (let i = 0; i < 1_200; i++) await tick()
        // Two questions for the 27 chunks as they arrive, then one after each pause.
        expect(s.asked.length).toBe(luck ? 8 : 7)
        s.down = false
        reader.relayBack()
        // Those your own field draws are read too: what is drawn beside them needs them.
        for (let i = 0; i < 10; i++) await tick(() => true)
        expect(unread()).toHaveLength(0)
        const done = s.asked.length
        for (let i = 0; i < 1_200; i++) await tick()
        expect(s.asked).toHaveLength(done)
      } finally { random.mockRestore() }
    }
  }, 60_000)

  it('one whose first read was only half answered is asked for again', async () => {
    const a = who()
    const events = [moveOf(a, 950), await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8]] })]
    const o = { failMoves: true }
    const r = relay(events, o)
    r.valid.add(a.builderPk)
    let now = START
    const reader = new TvTerrainReader({ ...r.deps, now: () => now }, farReaderLimits(false))
    reader.pin([BASE])
    await reader.prepare([BASE])
    expect(reader.asOf(BASE, 2000)!.layers).toHaveLength(0)
    o.failMoves = false
    for (let i = 0; i < 25; i++) { now += 500; reader.readDue(); do await new Promise<void>((go) => setImmediate(go)); while (reader.batchesInFlight().now > 0) }
    expect(reader.asOf(BASE, 2000)!.layers).toHaveLength(1)
  })

  it('what landed is known until its read was asked for, not until that read was done', async () => {
    const a = who()
    const r = relay([moveOf(a, 950), await layerOf(a, { createdAt: 1000 })])
    r.valid.add(a.builderPk)
    let now = START
    // The questions about its author take ten minutes.
    const reader = new TvTerrainReader({ ...r.deps, now: () => now, query: async (f) => { if (f.kinds?.includes(3333)) now += 600_000; return r.deps.query(f) } }, farReaderLimits(false))
    reader.pin([BASE])
    expect(reader.knownTo(BASE)).toBeNull()
    await reader.prepare([BASE])
    expect(now).toBeGreaterThan(START)
    expect(reader.knownTo(BASE)).toBe(START)
    reader.heard([BASE], now)
    expect(reader.knownTo(BASE)).toBe(now)
  })

  it('is never asked for twice at once, nor after the end', async () => {
    const { s, reader, ring, tick, land } = await viewer()
    s.down = true
    // More than one question holds.
    await reader.readAgain(ring)
    const first = s.asked.length
    s.held = []
    for (let i = 0; i < 200; i++) await tick()
    expect(s.asked).toHaveLength(first + 1)
    s.held.splice(0).forEach((go) => go())
    await land()
    reader.end()
    for (let i = 0; i < 700; i++) await tick()
    expect(s.asked).toHaveLength(first + 1)
  })
})

describe('ground revision 4 (release 1 reads it)', () => {
  it('draws a chunk first surveyed at revision 4 on revision 4\'s ground, never setting it aside', async () => {
    const a = who()
    const g4 = generate(BASE, null, 4).blocks
    const r = relay([await layerOf(a, { createdAt: 1000, revision: 4, set: [[airCells[0], 8]] }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    const at = reader.asOf(BASE, 2000)!
    expect(at.surveyed).toBe(true)
    expect(at.baseRevision).toBe(4)
    const blocks = (await reader.blocksAsOf(BASE, 2000))!
    expect(blocks[airCells[0]]).toBe(8)
    expect(blocks[solidCells[0]]).toBe(g4[solidCells[0]])
    expect(r.grounds).toContain(`${chunkKey(BASE)}|4`)
  })
})

describe('the relay\'s 500-event cap', () => {
  it('takes an answer for cut off when it fills the limit asked, or the relay\'s 500', () => {
    expect(cutOff(new Array(500))).toBe(true)
    expect(cutOff(new Array(5), 5)).toBe(true)
    expect(cutOff(new Array(4), 5)).toBe(false)
    expect(cutOff(new Array(500), 1000)).toBe(true)
    expect(cutOff(new Array(499), 1000)).toBe(false)
  })

  it('keeps a tutorial layer hidden when its author\'s actions for the batch are cut off (the reviewer\'s probe)', async () => {
    const a = who()
    const T = 1_790_000_000
    const other = { ...BASE, x: BASE.x + 32n }
    // The tutorial: a tagged move 5 minutes before the publish, then 6 untagged ones, then the publish.
    const L1 = await layerOf(a, { createdAt: T, set: [[airCells[0], 8]] })
    const moves = [moveOf(a, T - 300, true), ...Array.from({ length: 6 }, (_, i) => moveOf(a, T - 250 + 40 * i))]
    // A day later the same author builds in the next chunk, with 520 moves between.
    const day = 86_400
    for (let i = 1; i <= 520; i++) moves.push(moveOf(a, T + Math.floor((day * i) / 520)))
    const L2 = await layerOf(a, { createdAt: T + day, base: other, set: [[airCells[1], 8]] })
    const r = relay([L1, L2, ...moves])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE, other])
    expect(reader.asOf(BASE, T + 2 * day)!.layers).toHaveLength(0)
    expect(reader.surveyedAsOf(BASE, T + 2 * day)).toBe(false)
    expect(reader.asOf(other, T + 2 * day)!.layers.map((l) => l.id)).toEqual([L2.id])
  }, 60_000)

  it('leaves a layer undecided when its window cannot be read whole (a full page from one second)', async () => {
    const a = who()
    const T = 1_790_000_000
    const L = await layerOf(a, { createdAt: T })
    const moves = Array.from({ length: TV_RELAY_CAP + 1 }, () => moveOf(a, T - 1))
    const r = relay([L, ...moves])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(reader.surveyedAsOf(BASE, T + 10)).toBe(false)
  }, 60_000)

  it('reads a busy walker\'s window whole, page by page (701 moves for the owner on 2026-12-01), and decides', async () => {
    const a = who(), b = who()
    const T = 1_790_000_000
    const A = await layerOf(a, { createdAt: T, set: [[airCells[0], 8]] })
    const B = await layerOf(b, { createdAt: T, survey: false, set: [[airCells[1], 9]] })
    // 700 untagged moves in A's window; B's has a tagged one far back in its window, under 600 newer ones.
    const moves = [...Array.from({ length: 700 }, (_, i) => moveOf(a, T + 100 - i)), moveOf(b, T - 850, true), ...Array.from({ length: 600 }, (_, i) => moveOf(b, T + 100 - i))]
    const r = relay([A, B, ...moves])
    r.valid.add(a.builderPk).add(b.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(reader.asOf(BASE, T + 10)!.layers.map((l) => l.author)).toEqual([a.pk])
    // Paged with until, never more than NB_WINDOW_PAGES a window.
    expect(r.asked.filter((f) => f.kinds?.[0] === 3333 && f.authors?.[0] === a.pk).length).toBeLessThanOrEqual(NB_WINDOW_PAGES)
  }, 120_000)

  it('asks one window for a building session\'s layers, not one each', async () => {
    const a = who()
    const T = 1_790_000_000
    const chunks = [0, 1, 2, 3].map((i) => ({ ...BASE, x: BASE.x + 32n * BigInt(i) }))
    const layers = await Promise.all(chunks.map((base, i) => layerOf(a, { createdAt: T + 120 * i, base })))
    const r = relay([...layers, moveOf(a, T - 10), moveOf(a, T + 200)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare(chunks)
    for (const c of chunks) expect(reader.surveyedAsOf(c, T + 1000)).toBe(true)
    expect(r.asked.filter((f) => f.kinds?.[0] === 3333)).toHaveLength(1)
  })

  it('a relay that does not answer a session\'s window is not asked again for each of its layers', async () => {
    const a = who()
    const T = 1_790_000_000
    const chunks = [0, 1, 2, 3].map((i) => ({ ...BASE, x: BASE.x + 32n * BigInt(i) }))
    const layers = await Promise.all(chunks.map((base, i) => layerOf(a, { createdAt: T + 120 * i, base })))
    const r = relay([...layers, moveOf(a, T - 10)])
    r.valid.add(a.builderPk)
    let windows = 0
    const reader = new TvTerrainReader({ ...r.deps, query: async (f) => {
      if (f.kinds?.[0] === 3333 && f.since !== undefined) { windows++; throw new Error('not heard') }
      return r.deps.query(f)
    } })
    await reader.prepare(chunks)
    // Undecided (left out), and one question, not one a layer.
    for (const c of chunks) expect(reader.surveyedAsOf(c, T + 1000)).toBe(false)
    expect(windows).toBe(1)
  })

  it('asks a batch that may be cut off again in halves, and keeps a single chunk that still is as partial', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000 }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const flood = (n: number): NostrEvent[] => Array.from({ length: n }, (_, i) => ({ id: i.toString(16).padStart(64, '0'), pubkey: '0'.repeat(64), created_at: 1, kind: LAYER_KIND, tags: [], content: '', sig: '' }))
    const singles: number[] = []
    let now = 1_800_000_000_000
    const reader = new TvTerrainReader({ ...r.deps, now: () => now, query: async (f) => {
      const d = (f as { '#d'?: string[] })['#d']
      const got = await r.deps.query(f)
      if (!d) return got
      if (d.length > 1) return [...got, ...flood(TV_RELAY_CAP)]
      singles.push(1)
      return got
    } })
    const ring = neighbourhood(BASE)
    await reader.prepare(ring)
    expect(singles.length).toBe(ring.length)
    expect(reader.surveyedAsOf(BASE, 2000)).toBe(true)
    // One chunk alone still cut off: kept, but read again later.
    const capped = new TvTerrainReader({ ...r.deps, now: () => now, query: async (f) => [...await r.deps.query(f), ...((f as { '#d'?: string[] })['#d'] ? flood(TV_RELAY_CAP) : [])] })
    await capped.prepare([BASE])
    const asks = () => r.asked.filter((f) => f.kinds?.[0] === LAYER_KIND).length
    const n = asks()
    await capped.prepare([BASE])
    expect(asks()).toBe(n)
    now += TV_READ_AGAIN_MS
    await capped.prepare([BASE])
    expect(asks()).toBe(n + 1)
  })
})

describe('memory', () => {
  it('counts both planes and their changed cells', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000, set: [[airCells[0], 8], [airCells[1], 8]] }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    const l = reader.asOf(BASE, 2000)!.layers[0]
    const twoPlanes = { ...l, planes: [...l.planes, { ...l.planes[0], plane: 1 as const }] }
    expect(layerBytes([l])).toBe(CELLS * 4 + 8 * l.planes[0].changed.length)
    expect(layerBytes([twoPlanes])).toBe(2 * layerBytes([l]))
  })
})

describe('privacy: only public data', () => {
  it('asks the relay for block layers and movement actions alone, and reads from nobody\'s seat', async () => {
    const a = who()
    const r = relay([await layerOf(a, { createdAt: 1000 }), moveOf(a, 900)])
    r.valid.add(a.builderPk)
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare(neighbourhood(BASE))
    for (const f of r.asked) {
      expect(f.kinds?.length).toBe(1)
      expect([LAYER_KIND, 3333]).toContain(f.kinds![0])
      if (f.kinds![0] === 3333) expect(f.authors).toEqual([a.pk])
    }
    const view = tvStackView(BASE)
    expect(view.me).toBeNull()
    expect(view.follows.size).toBe(0)
  })

  it('makes no signature, publishes nothing and stores nothing', () => {
    for (const f of ['src/lib/tv/terrainReader.ts', 'src/store/useTvTerrain.ts', 'src/scene/TvTerrain.tsx']) {
      const code = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n')
      expect(code, f).not.toMatch(/publish|signEvent|finalizeEvent|localSigner|putMany|localStorage|indexedDB/)
    }
  })
})

describe('where a builder key was in use (the hint keyStatus looks from)', () => {
  it('hands keyStatus the earliest survey date its layers carry, not the date of their newest version', async () => {
    const a = who()
    // Surveyed on day one, edited a week later: the relay keeps only the edit's version.
    const L = await layerOf(a, { createdAt: 1_795_906_028, surveyed: 1_795_588_700, set: [[airCells[0], 8]] })
    const r = relay([L, moveOf(a, 1_795_906_000)])
    const hinted: Array<ReadonlyMap<string, number> | undefined> = []
    r.deps.keyStatus = async (_author, keys, hints) => { hinted.push(hints); return new Map(keys.map((k): [string, KeyStatus] => [k, 'valid'])) }
    const reader = new TvTerrainReader(r.deps)
    await reader.prepare([BASE])
    expect(hinted).toHaveLength(1)
    expect(hinted[0]?.get(a.builderPk)).toBe(1_795_588_700)
    expect(reader.asOf(BASE, 1_795_906_100)!.layers.map((l) => l.id)).toEqual([L.id])
  })

  it('opens TV_FIRST_USE_OPENS layers a batch at most, and a key it had no room for in a later read', async () => {
    const authors = Array.from({ length: TV_FIRST_USE_OPENS + 1 }, () => who())
    const layers = await Promise.all(authors.map((a) => layerOf(a, { createdAt: 1_795_906_028, surveyed: 1_795_588_700, set: [[airCells[0], 8]] })))
    const r = relay([...layers, ...authors.map((a) => moveOf(a, 1_795_906_000))])
    let now = 1_800_000_000_000
    const hinted = new Map<string, number>()
    const reader = new TvTerrainReader({ ...r.deps, now: () => now, keyStatus: async (_author, keys, hints) => {
      for (const [k, t] of hints ?? []) hinted.set(k, t)
      return new Map(keys.map((k): [string, KeyStatus] => [k, 'unknown']))
    } })
    await reader.prepare([BASE])
    expect([...hinted.values()].filter((t) => t === 1_795_588_700)).toHaveLength(TV_FIRST_USE_OPENS)
    // Read again once the unknown statuses are due: the one left out is opened now.
    now += Math.max(TV_READ_AGAIN_MS, TV_UNKNOWN_FRESH_MS)
    await reader.prepare([BASE])
    for (const a of authors) expect(hinted.get(a.builderPk)).toBe(1_795_588_700)
  }, 60_000)

  it('takes the newest version\'s date where no plane says an earlier survey', async () => {
    const a = who()
    const L = await layerOf(a, { createdAt: 1_795_906_028, survey: false, set: [[airCells[0], 8]] })
    const r = relay([L, moveOf(a, 1_795_906_000)])
    const hinted: Array<ReadonlyMap<string, number> | undefined> = []
    r.deps.keyStatus = async (_author, keys, hints) => { hinted.push(hints); return new Map(keys.map((k): [string, KeyStatus] => [k, 'valid'])) }
    await new TvTerrainReader(r.deps).prepare([BASE])
    expect(hinted[0]?.get(a.builderPk)).toBe(1_795_906_028)
  })
})
