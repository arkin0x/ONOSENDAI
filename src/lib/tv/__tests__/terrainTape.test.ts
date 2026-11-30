/**
 * terrainTape.test.ts - TERRAIN work on Cyberspace TV's tape (the TERRAIN
 * plan, step 5): block layers (kind 33339, surveys among them) play where
 * their author's avatar was, so digging and building are no longer dead air.
 *
 * - The tape reads layers only where TERRAIN is on on TV, as marks by their
 *   author (the `p` tag), never one tagged no-broadcast, nothing decrypted.
 * - A layer by an avatar the tape has shown, for a chunk round its place,
 *   plays as a beat there (no move): it keeps the trip open, or opens one,
 *   it is a TERRAIN step, and the chiron says BUILDING.
 * - Never for an avatar the tape has not shown, for a chunk elsewhere, or
 *   after a move left off the tape (asked not to be broadcast) until a move
 *   shows the avatar again; and never without TERRAIN on (no `near`).
 * - The director's memory of authors is bounded.
 */

import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import type { Filter } from 'nostr-tools'
import { positionHex, spawnTemplate, type NostrEvent } from '../../events'
import type { RelayAnswer } from '../../relayOutcome'
import { hopEvent, nextId } from '../../__tests__/chainFixtures'
import { LAYER_KIND, layerTags } from '../../terrain/blockLayer'
import { NO_BROADCAST } from '../../noBroadcast'
import { chunkOf } from '../../terrain/coords'
import { Director, SEEN_KEPT, TRIP_GAP_S, feedInOrder, type LayerMark } from '../director'
import { TapeReader, layerOf } from '../tape'
import { chunkRegionKeyOf } from '../terrainReader'
import { isJump } from '../director'
import { makeLayerNear, terrainStep } from '../terrainShot'
import { chironDoing } from '../../../scene/tvPainter'

const T = 1_790_000_000
const key = (): string => getPublicKey(generateSecretKey())

/** A key's spawn at `t` and hops of a gibson along x at the given times; those in `hide` are tagged no-broadcast. */
function walk(pk: string, t: number, at: number[], hide: number[] = []): NostrEvent[] {
  const home = coordToXyz(hexToCoord(pk))
  const p = (dx: number) => ({ x: home.x + BigInt(dx), y: home.y, z: home.z })
  const spawn: NostrEvent = { ...spawnTemplate(pk, t), id: nextId(), pubkey: pk, sig: '0'.repeat(128) }
  const out = [spawn]
  at.forEach((ti, n) => {
    const i = n + 1
    const hop = hopEvent({ pubkey: pk, createdAt: ti, genesisId: spawn.id, previousId: out[i - 1].id, c: i === 1 ? pk : positionHex(p(i - 1), home.plane), to: p(i), plane: home.plane })
    out.push(hide.includes(i) ? { ...hop, tags: [...hop.tags, [NO_BROADCAST]] } : hop)
  })
  return out
}

/** A block layer by `author` (signed by a builder key) for the chunk at `pos`, at `t`. */
function layer(author: string, pos: { x: bigint; y: bigint; z: bigint }, t: number, extra: string[][] = []): NostrEvent {
  const { lookupId } = chunkRegionKeyOf(chunkOf(pos.x, pos.y, pos.z, 0))
  return { id: nextId(), pubkey: key(), created_at: t, kind: LAYER_KIND, tags: [...layerTags({ lookupId, author, encrypted: 'AAAA' }), ...extra], content: '', sig: '0'.repeat(128) }
}

function relay(events: NostrEvent[]): { ask: (f: Filter) => Promise<RelayAnswer[]>; asked: Filter[] } {
  const asked: Filter[] = []
  return {
    asked,
    ask: async (f) => {
      asked.push(f)
      const got = events
        .filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (f.since === undefined || e.created_at >= f.since) && (f.until === undefined || e.created_at <= f.until))
        .filter(() => !(f as { '#K'?: string[] })['#K'] && !(f as { '#k'?: string[] })['#k'])
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, f.limit ?? Infinity)
      return [{ url: 'wss://relay.test', outcome: 'answered', events: got }]
    },
  }
}

/** Read the whole tape and cut it, as the store does (feedInOrder), with or without TERRAIN on. */
async function cut(events: NostrEvent[], terrain = true): Promise<ReturnType<Director['release']>> {
  const r = new TapeReader(T - 10, relay(events).ask, () => T + 10_000, true, terrain)
  const d = new Director(terrain ? { near: makeLayerNear() } : {})
  while (!r.caughtUp) {
    const { beats, layers, hidden } = await r.read()
    feedInOrder(d, beats, layers, hidden)
  }
  return d.release(Infinity)
}

const homeOf = (pk: string) => coordToXyz(hexToCoord(pk))

describe('layers on the tape', () => {
  it('a layer reads as a mark by its author (the p tag), never one tagged not to be broadcast, nor a malformed one', () => {
    const pk = key()
    const ev = layer(pk, homeOf(pk), T)
    expect(layerOf(ev)).toEqual({ id: ev.id, pubkey: pk, at: T, lookupId: ev.tags[0][1] })
    expect(layerOf(layer(pk, homeOf(pk), T, [[NO_BROADCAST]]))).toBeNull()
    expect(layerOf({ ...ev, tags: ev.tags.filter((t) => t[0] !== 'p') })).toBeNull()
  })

  it('the tape asks for layers only with TERRAIN on', async () => {
    const on = relay([])
    await new TapeReader(T, on.ask, () => T + 10, true, true).read()
    expect(on.asked.some((f) => f.kinds?.includes(LAYER_KIND))).toBe(true)
    const off = relay([])
    await new TapeReader(T, off.ask, () => T + 10).read()
    expect(off.asked.some((f) => f.kinds?.includes(LAYER_KIND))).toBe(false)
  })
})

describe('TERRAIN work is not dead air', () => {
  it('layers keep a digger\'s trip open past the gap a move would need, played where it was, as TERRAIN steps', async () => {
    const pk = key()
    const moves = walk(pk, T, [T + 2])
    const here = { ...homeOf(pk), x: homeOf(pk).x + 1n }
    const events = [...moves, layer(pk, here, T + 25), layer(pk, here, T + 40)]
    const shots = (await cut(events)).filter((s) => s.kind === 'trip')
    expect(shots).toHaveLength(1)
    const stays = shots[0].beats.filter((b) => b.stay)
    expect(stays).toHaveLength(2)
    for (const s of stays) {
      expect(s.action.position).toEqual(s.from.position)
      expect(terrainStep(s)).toBe(true)
      expect(isJump(s)).toBe(false)
    }
    expect(chironDoing(shots[0], shots[0].beats.length)).toMatch(/^BUILDING/)
    // Without TERRAIN on, the same tape is one short trip and no layer plays.
    const off = (await cut(events, false)).filter((s) => s.kind === 'trip')
    expect(off.flatMap((s) => s.beats).some((b) => b.stay)).toBe(false)
  })

  it('a layer long after the last move opens a shot of its own where the avatar was', async () => {
    const pk = key()
    const events = [...walk(pk, T, [T + 2]), layer(pk, homeOf(pk), T + 2 + TRIP_GAP_S + 60)]
    const shots = (await cut(events)).filter((s) => s.kind === 'trip')
    expect(shots).toHaveLength(2)
    expect(shots[1].beats.map((b) => !!b.stay)).toEqual([true])
    expect(shots[1].kind).toBe('trip')
  })

  it('never for an avatar the tape has not shown, nor a chunk away from it', async () => {
    const pk = key()
    const stranger = key()
    const far = { ...homeOf(pk), x: homeOf(pk).x + 500n }
    const events = [...walk(pk, T, [T + 2]), layer(pk, far, T + 5), layer(stranger, homeOf(stranger), T + 6)]
    const beats = (await cut(events)).flatMap((s) => s.beats)
    expect(beats.some((b) => b.stay)).toBe(false)
  })

  it('never after a move left off the tape, until a move shows the avatar again', async () => {
    const pk = key()
    const here = homeOf(pk)
    // Hop 2 is tagged no-broadcast (a tutorial, say); a layer after it waits for hop 3.
    const moves = walk(pk, T, [T + 2, T + 4, T + 10], [2])
    const hiddenLayer = layer(pk, here, T + 6)
    const shownLayer = layer(pk, here, T + 12)
    const beats = (await cut([...moves, hiddenLayer, shownLayer])).flatMap((s) => s.beats)
    const stays = beats.filter((b) => b.stay).map((b) => b.id)
    expect(stays).toEqual([shownLayer.id])
  })

  it('a layer before the hidden move in the same second order still plays; signing order decides', () => {
    const d = new Director({ near: () => true })
    const pk = key()
    const [spawn] = walk(pk, T, [])
    const beat = { id: spawn.id, pubkey: pk, at: T, action: { type: 'spawn', position: homeOf(pk), plane: 0 } as never, from: { position: homeOf(pk), plane: 0 } }
    const before: LayerMark = { id: 'a'.repeat(64), pubkey: pk, at: T + 1, lookupId: 'x' }
    const after: LayerMark = { id: 'b'.repeat(64), pubkey: pk, at: T + 3, lookupId: 'x' }
    feedInOrder(d, [beat], [after, before], [{ pubkey: pk, at: T + 2, id: 'c'.repeat(64) }])
    const stays = d.release(Infinity).flatMap((s) => s.beats).filter((b) => b.stay).map((b) => b.id)
    expect(stays).toEqual([before.id])
  })

  it('the director remembers at most SEEN_KEPT authors', () => {
    const d = new Director({ near: () => true })
    const first = 'f'.repeat(64)
    const b = (pk: string, at: number) => ({ id: `${pk.slice(0, 8)}${at}`.padEnd(64, '0'), pubkey: pk, at, action: { type: 'hop', position: { x: 1n, y: 1n, z: 1n }, plane: 0 } as never, from: { position: { x: 1n, y: 1n, z: 1n }, plane: 0 } })
    d.add(b(first, 1))
    for (let i = 0; i < SEEN_KEPT; i++) d.add(b(i.toString(16).padStart(64, '0'), 2))
    expect(d.addLayer({ id: 'e'.repeat(64), pubkey: first, at: 3, lookupId: 'x' })).toBe(false)
  })
})

describe('makeLayerNear', () => {
  it('true for the chunk of the place and the 26 round it, false further off', () => {
    const near = makeLayerNear()
    const p = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n }
    const id = (dx: bigint) => chunkRegionKeyOf(chunkOf(p.x + dx, p.y, p.z, 0)).lookupId
    expect(near(id(0n), p, 0)).toBe(true)
    expect(near(id(32n), p, 0)).toBe(true)
    expect(near(id(-32n), p, 0)).toBe(true)
    expect(near(id(96n), p, 0)).toBe(false)
  })
})
