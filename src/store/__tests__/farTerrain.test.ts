/**
 * farTerrain.test.ts - the blocks round the avatar you spectate, as of
 * now (store/useTvTerrain.ts farTerrainTick, scene/FarTerrain.tsx;
 * owner, 2026-12-11: "clicking on the flair chip should spectate that user,
 * so then everything loads as expected"), against a mock canonical relay
 * (throwaway keys; nothing reaches a real relay; no worker in Node, so the
 * blocks jobs run on the page, the same code).
 *
 * - Spectating someone far from you: the chunk they stand in and its
 *   neighbours are read and drawn as of now, with TV's reader.
 * - A chunk your own field already draws is never drawn twice.
 * - A layer landing in one of those chunks (the live subscription for kind
 *   33339) reads it again, and the new blocks are drawn.
 * - VIEW far from your field draws the same way; one subscription at a
 *   time; no focus closes it and clears the drawing.
 * - The relay is never flooded (review of #1257): however fast the focus
 *   moves, one live subscription at most and FAR_BATCHES_IN_FLIGHT
 *   batches asked at once at most.
 * - It all goes when the spectation ends, and never while TV is on; TV
 *   coming on takes the module over and the spectation's end leaves TV be.
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.test',
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: 'not in tests' })),
  queryAnyUnverified: vi.fn(async () => ({ events: [], trouble: 'not in tests' })),
  query: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  subscribe: vi.fn(() => () => {}),
  subscribeOne: vi.fn(() => ({ close: () => {} })),
  relayConnected: () => true,
}))

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { chunkKey, idx, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { LAYER_KIND, encodePlane, layerTags, plaintextJson } from '../../lib/terrain/blockLayer'
import { encryptForRegion } from '../../lib/shardCrypto'
import type { NostrEvent } from '../../lib/events'
import { FAR_BATCHES_IN_FLIGHT, TV_RELAY_CAP, chunkRegionKeyOf, type TvTerrainDeps } from '../../lib/tv/terrainReader'
import {
  FAR_LIVE_SINCE_S, farReaderForTest, setFarSubscribeForTest, setTvTerrainDeps, farTerrainOn, farTerrainTick, startFarTerrain, startTvTerrain, stopFarTerrain,
  stopTvTerrain, tvRegionKeysHeld, tvTerrainIdle, tvTerrainReader, useTvTerrain,
} from '../useTvTerrain'
import { DROP_MS } from '../../lib/tv/terrainEdits'
import { setTvOn } from '../tvOn'
import { setBroadcastForTest } from '../../lib/tv/broadcast'
import { useLayers } from '../useLayers'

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
const WATCHED = 'e'.repeat(64)

/** A layer surveying `base` with one block of `kind` set at its centre column's top (or the plain ground with none). */
async function layer(base: ChunkBase, createdAt: number, kind = 0): Promise<NostrEvent> {
  const g = generate(base, null, 2).blocks
  const own = new Uint8Array(g)
  if (kind) own[idx(16, 31, 16)] = kind
  const plane = encodePlane(0, true, own, g, { revision: 2, surveyed: 1000 })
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

const at = { x: BASE.x + 16n, y: BASE.y + 20n, z: BASE.z + 10n }
/** The builder's own movement action before the layers: what the reader reads their no-broadcast stretches from. */
const moved = (): NostrEvent => finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent
const drawnKeys = (): string[] => useTvTerrain.getState().drawn.map((d) => d.key)
const tick = (now: number, ownDraws?: (k: string) => boolean): void => farTerrainTick({ id: WATCHED, position: at, plane: 0, now, ownDraws })

afterEach(() => {
  stopFarTerrain()
  stopTvTerrain()
  setTvTerrainDeps(null)
  setFarSubscribeForTest(null)
  setTvOn(false)
  setBroadcastForTest(null)
  useLayers.setState({ blockShading: true })
})

describe('spectating someone far from you', () => {
  it('draws the chunk they stand in, as of now, with TV\'s reader; all of it goes when the spectation ends', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    setTvTerrainDeps(mockDeps([await layer(BASE, 1000), moved()]).deps)
    startFarTerrain()
    expect(farTerrainOn()).toBe(true)
    await until(() => { tick(1100); return drawnKeys().includes(chunkKey(BASE)) && tvTerrainIdle() })
    expect(tvRegionKeysHeld()).toBeGreaterThan(0)
    stopFarTerrain()
    expect(farTerrainOn()).toBe(false)
    expect(tvTerrainReader()).toBeNull()
    expect(tvRegionKeysHeld()).toBe(0)
    expect(useTvTerrain.getState().drawn).toHaveLength(0)
  }, 30_000)

  it('never draws a chunk your own field draws', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    setTvTerrainDeps(mockDeps([await layer(BASE, 1000), moved()]).deps)
    startFarTerrain()
    const mine = (k: string): boolean => k === chunkKey(BASE)
    // Read and settled with your field holding the chunk: never drawn.
    for (let i = 0; i < 40; i++) { tick(1100, mine); await settle(25) }
    await until(() => tvTerrainIdle())
    tick(1100, mine)
    expect(drawnKeys()).not.toContain(chunkKey(BASE))
    // Your field let it go: now it is drawn.
    await until(() => { tick(1100); return drawnKeys().includes(chunkKey(BASE)) })
  }, 30_000)

  it('a layer landing in a chunk drawn is read again within a moment (the live subscription for 33339, from about now, layers heard together), and its new blocks drawn', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    setTvTerrainDeps(m.deps)
    const subs: Array<{ filter: Filter; onEvent: (ev: NostrEvent) => void; closed: boolean }> = []
    setFarSubscribeForTest((filters, onEvent) => { const s = { filter: filters.at(-1)!, onEvent, closed: false }; subs.push(s); return () => { s.closed = true } })
    startFarTerrain()
    await until(() => { tick(1100); return drawnKeys().includes(chunkKey(BASE)) && tvTerrainIdle() })
    // One subscription, for layers in the 27 chunks round them, from about now.
    expect(subs).toHaveLength(1)
    expect(subs[0].filter.kinds).toEqual([LAYER_KIND])
    expect((subs[0].filter as { '#d': string[] })['#d']).toContain(chunkRegionKeyOf(BASE).lookupId)
    expect((subs[0].filter as { '#d': string[] })['#d'].length).toBeLessThanOrEqual(27)
    expect(subs[0].filter.since).toBe(1100 - FAR_LIVE_SINCE_S)
    const sigBefore = useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))!.sig
    const askedBefore = m.asked.length
    // A block placed there: the new layer lands on the relay and on the subscription.
    const next = await layer(BASE, 1105, 7)
    events.splice(0, 1, next)
    subs[0].onEvent(next)
    await until(() => { tick(1106); const d = useTvTerrain.getState().drawn.find((x) => x.key === chunkKey(BASE)); return !!d && d.sig !== sigBefore && tvTerrainIdle() })
    expect(m.asked.length).toBeGreaterThan(askedBefore)
    // The same chunks: the subscription stays; the spectation's end closes it.
    tick(1107)
    expect(subs).toHaveLength(1)
    stopFarTerrain()
    expect(subs[0].closed).toBe(true)
  }, 30_000)

  it('a block placed there shows, and not before it has dropped in, though the timer for that comes early', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    setTvTerrainDeps(mockDeps(events).deps)
    let heard: (ev: NostrEvent) => void = () => {}
    setFarSubscribeForTest((_filter, onEvent) => { heard = onEvent; return () => {} })
    startFarTerrain()
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { tick(1100); return sig() !== undefined && tvTerrainIdle() })
    const before = sig()
    // Timers fall a little before their time (a wait is cut to whole milliseconds): here by far more, so every look in between sees it.
    const real = globalThis.setTimeout
    let due = 0
    const early = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms = 0) => {
      if (ms <= DROP_MS - 150 || ms > DROP_MS) return real(f, ms)
      due = performance.now() + ms
      return real(f, ms - 100)
    }) as typeof setTimeout)
    try {
      const next = await layer(BASE, 1105, 7)
      events.splice(0, 1, next)
      heard(next)
      await until(() => { tick(1106); return sig() !== before })
      expect(due).toBeGreaterThan(0)
      expect(performance.now()).toBeGreaterThanOrEqual(due - 1)
    } finally { early.mockRestore() }
  }, 30_000)

  it('VIEW far from your field draws the same; a new chunk swaps the subscription, one at a time; no focus closes it and clears the drawing', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    setTvTerrainDeps(mockDeps([await layer(BASE, 1000), moved()]).deps)
    const subs: Array<{ filter: Filter; closed: boolean }> = []
    setFarSubscribeForTest((filters) => { const s = { filter: filters.at(-1)!, closed: false }; subs.push(s); return () => { s.closed = true } })
    startFarTerrain()
    const view = (p: typeof at, now: number): void => farTerrainTick({ id: 'view', position: p, plane: 0, now })
    await until(() => { view(at, 1100); return drawnKeys().includes(chunkKey(BASE)) && tvTerrainIdle() })
    expect(subs).toHaveLength(1)
    // Looking a chunk over: the old subscription closed before the new one opens.
    view({ ...at, x: at.x + 32n }, 1101)
    expect(subs).toHaveLength(2)
    expect(subs[0].closed).toBe(true)
    expect(subs[1].closed).toBe(false)
    // No focus: nothing drawn, nothing heard.
    farTerrainTick(null)
    expect(subs[1].closed).toBe(true)
    expect(useTvTerrain.getState().drawn).toHaveLength(0)
  }, 30_000)

  it('however fast the focus moves: never more than one live subscription, nor more than 3 batches asked at once', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const m = mockDeps([await layer(BASE, 1000), moved()])
    const pass = m.deps.query!
    // The relay holds each layer question until let go, so questions pile up if nothing bounds them.
    let out = 0
    let outPeak = 0
    let layerAsks = 0
    const held: Array<() => void> = []
    setTvTerrainDeps({
      ...m.deps,
      query: async (f) => {
        if (!f.kinds?.includes(LAYER_KIND)) return pass(f)
        layerAsks++
        out++
        outPeak = Math.max(outPeak, out)
        await new Promise<void>((go) => held.push(go))
        out--
        return pass(f)
      },
    })
    let open = 0
    let openPeak = 0
    let opened = 0
    setFarSubscribeForTest(() => {
      opened++
      open++
      openPeak = Math.max(openPeak, open)
      let closed = false
      return () => { if (!closed) { closed = true; open-- } }
    })
    startFarTerrain()
    // A new chunk every tick, faster than any question is answered.
    for (let i = 0; i < 40; i++) {
      farTerrainTick({ id: 'view', position: { ...at, x: at.x + BigInt(32 * i), y: at.y + BigInt(32 * (i % 3)) }, plane: 0, now: 1100 + i })
      expect(open).toBeLessThanOrEqual(1)
      expect(out).toBeLessThanOrEqual(FAR_BATCHES_IN_FLIGHT)
      await settle(5)
      if (i % 4 === 3) held.splice(0, 1).forEach((go) => go())
    }
    for (let i = 0; i < 400 && held.length; i++) { held.splice(0).forEach((go) => go()); await settle(10) }
    expect(opened).toBe(40)
    expect(openPeak).toBe(1)
    expect(outPeak).toBeGreaterThan(0)
    expect(outPeak).toBeLessThanOrEqual(FAR_BATCHES_IN_FLIGHT)
    expect(farReaderForTest()!.batchesInFlight().peak).toBeLessThanOrEqual(FAR_BATCHES_IN_FLIGHT)
    // The rings looked past were dropped while they waited: far fewer questions than 40 rings of 27 chunks and more.
    expect(layerAsks).toBeLessThan(40)
  }, 60_000)

  it('a block placed there shows once the relay answers again, when it did not as the block was read', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_800_000_000_000
    let down = false
    let failed = 0
    setTvTerrainDeps({ ...m.deps, now: () => clock, query: async (f) => { if (down) { failed++; throw new Error('no answer') } return m.deps.query!(f) } })
    let heard: (ev: NostrEvent) => void = () => {}
    setFarSubscribeForTest((_filter, onEvent) => { heard = onEvent; return () => {} })
    startFarTerrain()
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { tick(1100); return sig() !== undefined && tvTerrainIdle() })
    const before = sig()
    down = true
    const next = await layer(BASE, 1105, 7)
    events.splice(0, 1, next)
    heard(next)
    await until(() => { tick(1106); return failed > 0 })
    // Asked once, and not over and over while it is down.
    for (let i = 0; i < 10; i++) { tick(1106); await settle() }
    expect(failed).toBe(1)
    expect(sig()).toBe(before)
    down = false
    clock += 60_000
    // Its time moves on, so that this waits for the read alone, not for how the change is drawn.
    let t = 1166
    await until(() => { tick(t += 31); return sig() !== before })
  }, 30_000)

  it('a block placed as the relay went away shows within seconds of its connection coming back, however long the pause had grown', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_800_000_000_000
    let down = false
    const failed: number[] = []
    setTvTerrainDeps({ ...m.deps, now: () => clock, query: async (f) => { if (down) { failed.push(clock); throw new Error('no answer') } return m.deps.query!(f) } })
    const subs: Array<{ heard: (ev: NostrEvent) => void; lost: () => void; open: () => void }> = []
    setFarSubscribeForTest((_f, heard, lost, open) => { subs.push({ heard, lost, open }); return () => {} }, () => !down)
    startFarTerrain()
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { tick(1100); return sig() !== undefined && tvTerrainIdle() })
    subs[0].open()
    const before = sig()
    down = true
    events.splice(0, 1, await layer(BASE, 1105, 7))
    subs[0].heard(events[0])
    await until(() => { tick(1106); return failed.length > 0 })
    subs[0].lost()
    // Down until the pause is minutes long: 380 s in, the next question is not due before 504 s at the soonest.
    const from = clock
    while (clock < from + 380_000) { clock += 500; tick(1106); await settle(0) }
    const asked = failed.length
    expect(asked).toBeGreaterThan(4)
    expect(subs).toHaveLength(1)
    // Its connection is back: heard again at the next tick, not ten seconds later.
    down = false
    tick(1106)
    expect(subs).toHaveLength(2)
    subs[1].open()
    const back = clock
    let t = 1106
    let read = 0
    const was = farReaderForTest()!.version
    await until(() => {
      if (clock < back + 3_500) clock += 500
      tick(t += 31)
      if (!read && farReaderForTest()!.version !== was) read = clock
      return sig() !== before
    })
    expect(read - back).toBeLessThanOrEqual(3_500)
    expect(failed).toHaveLength(asked)
  }, 60_000)

  it('a block placed during a long loss shows soon after it, looked for from when the relay was last heard; with none placed nothing is read again', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    // One clock for the reader and the focus, as in the app.
    let clock = 1_100_000
    let asks = 0
    setTvTerrainDeps({ ...m.deps, now: () => clock, query: async (f) => { if (f.kinds?.includes(LAYER_KIND)) asks++; return m.deps.query!(f) } })
    const subs: Array<{ filter: Filter; heard: (ev: NostrEvent) => void; lost: () => void; open: () => void }> = []
    let up = true
    setFarSubscribeForTest((filters, heard, lost, open) => { subs.push({ filter: filters.at(-1)!, heard, lost, open }); return () => {} }, () => up)
    startFarTerrain()
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { tick(1100); return sig() !== undefined && tvTerrainIdle() })
    subs[0].open()
    const before = sig()
    const lose = (from: number, to: number): void => { tick(from); subs.at(-1)!.lost(); up = false; tick(from); clock = to * 1000; tick(to); up = true; tick(to) }
    // An hour away, and nothing placed: what it tells again is what is drawn already.
    const read = asks
    lose(1200, 4800)
    expect(subs).toHaveLength(2)
    expect(subs[1].filter.since).toBe(1100 - FAR_LIVE_SINCE_S)
    subs[1].heard(events[0])
    subs[1].open()
    for (let i = 0; i < 20; i++) { clock += 500; tick(4800); await settle(1) }
    expect(asks).toBe(read)
    // Away again, and a block placed meanwhile: from the last moment it was heard, no further.
    lose(4900, 8500)
    expect(subs[2].filter.since).toBe(4800 - FAR_LIVE_SINCE_S)
    const placed = await layer(BASE, 6000, 7)
    events.splice(0, 1, placed)
    subs[2].heard(placed)
    // Not before it has told all.
    for (let i = 0; i < 20; i++) { clock += 100; tick(8500); await settle(1) }
    expect(asks).toBe(read)
    clock += 60_000
    subs[2].open()
    const back = clock
    let t = 8500
    await until(() => { if (clock < back + 3_500) clock += 500; tick(t += 31); return sig() !== before })
    expect(asks).toBe(read + 1)
  }, 60_000)

  it('after a loss a new place is looked back for just as far, and when more may have landed than one answer tells, all round it is read again', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_100_000
    const read: number[] = []
    setTvTerrainDeps({ ...m.deps, now: () => clock, query: async (f) => { if (f.kinds?.includes(LAYER_KIND)) read.push((f as { '#d': string[] })['#d'].length); return m.deps.query!(f) } })
    const subs: Array<{ filter: Filter; heard: (ev: NostrEvent) => void; lost: () => void; open: () => void }> = []
    let up = true
    setFarSubscribeForTest((filters, heard, lost, open) => { subs.push({ filter: filters.at(-1)!, heard, lost, open }); return () => {} }, () => up)
    startFarTerrain()
    const go = (now: number, x = 0n): void => farTerrainTick({ id: WATCHED, position: { ...at, x: at.x + x }, plane: 0, now })
    await until(() => { go(1100); return drawnKeys().includes(chunkKey(BASE)) && tvTerrainIdle() })
    subs[0].open()
    subs[0].lost()
    up = false
    go(1200)
    // On to the next chunk while it is lost: asked for once the connection is back, from when it was last heard.
    go(3000, 32n)
    expect(subs).toHaveLength(1)
    up = true
    clock = 3_001_000
    go(3001, 32n)
    expect(subs).toHaveLength(2)
    expect(subs[1].filter.since).toBe(1100 - FAR_LIVE_SINCE_S)
    await until(() => { go(3001, 32n); return tvTerrainIdle() && farReaderForTest()!.batchesInFlight().now === 0 })
    read.length = 0
    for (let i = 0; i < TV_RELAY_CAP; i++) subs[1].heard(events[0])
    subs[1].open()
    for (let i = 0; i < 12; i++) { clock += 500; go(3002, 32n); await settle(5) }
    expect(read.reduce((a, b) => a + b, 0)).toBe(27)
  }, 60_000)

  it('a block placed while the one you watch was elsewhere shows when they come back', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_100_000
    setTvTerrainDeps({ ...m.deps, now: () => clock })
    // As a relay does: what it holds from `since` on, then the end of the list.
    setFarSubscribeForTest((fs, heard, _lost, open) => {
      const asked = (e: NostrEvent): boolean => fs.some((f) => e.created_at >= f.since! && e.tags.some((x) => x[0] === 'd' && (f as { '#d': string[] })['#d'].includes(x[1])))
      setTimeout(() => {
        for (const e of events) if (e.kind === LAYER_KIND && asked(e)) heard(e)
        open?.()
      }, 5)
      return () => {}
    }, () => true)
    startFarTerrain()
    const go = (now: number, x = 0n): void => farTerrainTick({ id: WATCHED, position: { ...at, x: at.x + x }, plane: 0, now })
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { go(1100); return sig() !== undefined && tvTerrainIdle() })
    const before = sig()
    const still = async (now: number, x: bigint): Promise<void> => { for (let i = 0; i < 40; i++) { clock = Math.max(clock, now * 1000) + 500; go(Math.floor(clock / 1000), x); await settle(10) } }
    await still(1110, 320n)
    expect(sig()).toBeUndefined()
    events.splice(0, 1, await layer(BASE, 2000, 7))
    await still(5000, 320n)
    clock = 5_100_000
    await until(() => { clock += 1000; go(clock / 1000); return sig() !== undefined && sig() !== before })
  }, 60_000)

  it('a block heard of just as the one you watch moves on, or while your own field drew it, shows later all the same', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_100_000
    setTvTerrainDeps({ ...m.deps, now: () => clock })
    const subs: Array<{ heard: (ev: NostrEvent) => void; open: () => void }> = []
    setFarSubscribeForTest((_f, heard, _lost, open) => { subs.push({ heard, open }); return () => {} }, () => true)
    startFarTerrain()
    const go = (x = 0n, ownDraws?: (k: string) => boolean): void => { clock += 1000; farTerrainTick({ id: WATCHED, position: { ...at, x: at.x + x }, plane: 0, now: clock / 1000, ownDraws }) }
    const sig = (): string | undefined => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.sig
    await until(() => { go(); return sig() !== undefined && tvTerrainIdle() })
    subs[0].open()
    /** The newest layer is drawn, counted as of now. */
    const shows = (): boolean => sig()?.split('|').includes(events[0].id) === true && farReaderForTest()!.asOf(BASE, clock / 1000)!.layers.some((l) => l.id === events[0].id)
    // Heard, and away before it was read: read on coming back, though the relay does not tell of it again.
    events.splice(0, 1, await layer(BASE, clock / 1000, 7))
    subs[0].heard(events[0])
    for (let i = 0; i < 5; i++) { go(320n); if (i === 1) subs[1].open(); await settle() }
    expect(farReaderForTest()!.counts(BASE, events[0].id)).toBe(false)
    await until(() => { go(); return shows() })
    // Heard while your own field draws it, which then stops.
    subs.at(-1)!.open()
    go(0n, (k) => k === chunkKey(BASE))
    events.splice(0, 1, await layer(BASE, clock / 1000, 8))
    subs.at(-1)!.heard(events[0])
    for (let i = 0; i < 20; i++) { go(0n, (k) => k === chunkKey(BASE)); await settle() }
    expect(sig()).toBeUndefined()
    await until(() => { go(); return shows() })
  }, 60_000)

  it('a chunk come back to after long is looked back for as far as it needs, the others round it no further than usual', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const m = mockDeps([await layer(BASE, 1000), moved()])
    let clock = 1_100_000
    setTvTerrainDeps({ ...m.deps, now: () => clock })
    const subs: Array<{ filters: Filter[]; open: () => void }> = []
    setFarSubscribeForTest((filters, _heard, _lost, open) => { subs.push({ filters, open }); return () => {} }, () => true)
    startFarTerrain()
    const go = (now: number, x = 0n): void => { clock = now * 1000; farTerrainTick({ id: WATCHED, position: { ...at, x: at.x + x }, plane: 0, now }) }
    const quiet = (now: number, x = 0n) => until(() => { go(now, x); return tvTerrainIdle() && farReaderForTest()!.batchesInFlight().now === 0 })
    await quiet(1100)
    subs[0].open()
    // Four chunks on, an hour later, and then back to where one row of the first place comes into the ring.
    await quiet(4700, 128n)
    subs[1].open()
    await quiet(4710, 64n)
    const said = subs[2].filters.map((f) => ({ since: f.since, chunks: (f as { '#d': string[] })['#d'].length }))
    expect(said).toHaveLength(2)
    expect(said[0].since).toBeGreaterThanOrEqual(4700 - 2 * FAR_LIVE_SINCE_S)
    expect(said[1].since).toBe(1100 - FAR_LIVE_SINCE_S)
    expect(said[1].chunks).toBe(9)
    expect(said[0].chunks + said[1].chunks).toBe(27)
  }, 60_000)

  it('a chunk your own field begins to draw just as a block lands in it, or as more landed than one answer tells, is read once it stops', async () => {
    setBroadcastForTest(false)
    useLayers.setState({ blockShading: false })
    const events = [await layer(BASE, 1000), moved()]
    const m = mockDeps(events)
    let clock = 1_100_000
    setTvTerrainDeps({ ...m.deps, now: () => clock })
    const subs: Array<{ heard: (ev: NostrEvent) => void; open: () => void; lost: () => void }> = []
    setFarSubscribeForTest((_f, heard, lost, open) => { subs.push({ heard, open, lost }); return () => {} }, () => true)
    startFarTerrain()
    const own = (k: string): boolean => k === chunkKey(BASE)
    const go = (ownDraws?: (k: string) => boolean): void => { clock += 1000; farTerrainTick({ id: WATCHED, position: at, plane: 0, now: clock / 1000, ownDraws }) }
    const counts = (): boolean => farReaderForTest()!.counts(BASE, events[0].id)
    await until(() => { go(); return counts() && tvTerrainIdle() })
    subs[0].open()
    events.splice(0, 1, await layer(BASE, clock / 1000, 7))
    subs[0].heard(events[0])
    go(own)
    await settle(350)
    go(own)
    expect(counts()).toBe(false)
    await until(() => { go(); return counts() })
    // More than one answer tells, and this chunk not among what it told, while your field draws it.
    events.splice(0, 1, await layer(BASE, clock / 1000, 8))
    const other = await layer({ ...BASE, x: BASE.x + 32n }, 1000)
    subs[0].lost()
    await until(() => { clock += 1000; farTerrainTick({ id: WATCHED, position: { ...at, y: at.y + 32n }, plane: 0, now: clock / 1000, ownDraws: own }); return subs.length > 1 || performance.now() < 0 }, 14_000)
    for (let i = 0; i < TV_RELAY_CAP; i++) subs[1].heard(other)
    subs[1].open()
    const near = (ownDraws?: (k: string) => boolean): void => { clock += 1000; farTerrainTick({ id: WATCHED, position: { ...at, y: at.y + 32n }, plane: 0, now: clock / 1000, ownDraws }) }
    for (let i = 0; i < 10; i++) { near(own); await settle() }
    expect(counts()).toBe(false)
    await until(() => { near(); return counts() })
  }, 60_000)

  it('never runs while TV is on; TV coming on mid-spectation keeps its own reader when the spectation ends', async () => {
    setBroadcastForTest(false)
    setTvTerrainDeps(mockDeps([]).deps)
    setTvOn(true)
    startFarTerrain()
    expect(farTerrainOn()).toBe(false)
    expect(tvTerrainReader()).toBeNull()
    setTvOn(false)
    startFarTerrain()
    expect(farTerrainOn()).toBe(true)
    // TV comes on: it starts its own reader.
    setTvOn(true)
    startTvTerrain()
    const tvs = tvTerrainReader()
    expect(farTerrainOn()).toBe(false)
    stopFarTerrain()
    expect(tvTerrainReader()).toBe(tvs)
  })
})
