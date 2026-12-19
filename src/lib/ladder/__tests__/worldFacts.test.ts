/**
 * worldFacts.test.ts - the builder's rungs' facts (owner, 2026-12-19): a real shape is SHAPE_MIN_POINTS distinct points;
 * only an edit grows a workshop shard into one (never an import or a copy); your shards, forged items, doors locked to
 * them and shards in your rooms, from your own deployments only.
 */

import { describe, expect, it } from 'vitest'
import { SHAPE_MIN_POINTS, distinctPoints, grewIntoShape, realShape, worldFacts, type DeployedRow, type HeldRow } from '../worldFacts'

const ME = 'a'.repeat(64)
const THEM = 'b'.repeat(64)
const ITEM = 'c'.repeat(64)
const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ p: [i, 0, 0] as [number, number, number], c: [1, 1, 1] as [number, number, number] }))
const shard = (id: string, n: number) => ({ id, vertices: pts(n) })

describe('a real shape', () => {
  it('a fresh shard has none; eight distinct points make one; a repeated point counts once; ticks count', () => {
    expect(SHAPE_MIN_POINTS).toBe(8)
    expect(realShape({ vertices: [] })).toBe(false)
    expect(realShape({ vertices: pts(7) })).toBe(false)
    expect(realShape({ vertices: pts(8) })).toBe(true)
    expect(distinctPoints({ vertices: [...pts(7), ...pts(7)] })).toBe(7)
    expect(distinctPoints({ vertices: [{ p: [0, 0, 0], c: [0, 0, 0] }, { p: [0, 0, 0], t: [60, 0, 0], c: [0, 0, 0] }] })).toBe(2)
    expect(distinctPoints(null)).toBe(0)
    // Counted no further than asked: a big shard is not walked to its end.
    expect(distinctPoints({ vertices: pts(500) }, SHAPE_MIN_POINTS)).toBe(SHAPE_MIN_POINTS)
    expect(distinctPoints({ vertices: pts(500) })).toBe(500)
  })
  it('grewIntoShape: an edit of a shard in the list past the line; never a shard new to the list, nor one already past it', () => {
    const a = shard('a', 4)
    expect(grewIntoShape([a], [shard('a', 8)])).toBe(true)
    expect(grewIntoShape([a], [a, shard('import', 40)])).toBe(false)
    expect(grewIntoShape([shard('a', 9)], [shard('a', 12)])).toBe(false)
    expect(grewIntoShape([a], [shard('a', 7)])).toBe(false)
    const same = [a]
    expect(grewIntoShape(same, same)).toBe(false)
  })
  it('grewIntoShape: a kit import\'s UPDATE or OVERWRITE of a shard in the list (the same id, a new import mark) is not making one', () => {
    const mark = (from: string, at: number) => ({ lastImport: { from, local: 'l' + from, core: 'c' + from, at } })
    // Never imported before, now updated from a kit.
    expect(grewIntoShape([shard('a', 2)], [{ ...shard('a', 40), ...mark('kit', 2) }])).toBe(false)
    // Imported before, updated again from a newer kit.
    expect(grewIntoShape([{ ...shard('a', 2), ...mark('kit1', 1) }], [{ ...shard('a', 40), ...mark('kit2', 2) }])).toBe(false)
    // The same import mark carried through an edit of yours: an edit, counted.
    const m = mark('kit', 1)
    expect(grewIntoShape([{ ...shard('a', 2), ...m }], [{ ...shard('a', 8), ...m }])).toBe(true)
    expect(grewIntoShape([{ ...shard('a', 2), ...mark('kit', 1) }], [{ ...shard('a', 8), ...mark('kit', 1) }])).toBe(true)
  })
})

describe('worldFacts', () => {
  const row = (o: Partial<DeployedRow>): DeployedRow => ({ eventId: Math.random().toString(16).slice(2), type: 'shard', inner: { pubkey: ME }, ...o })
  it('nothing placed: nothing', () => {
    expect(worldFacts(ME, [], [])).toEqual({ shardMade: false, placed: new Set() })
  })
  it('PLACE A SHARD: one of yours; another\'s object placed by reference does not count; a real shape placed makes CREATE A SHARD too', () => {
    expect(worldFacts(ME, [row({ inner: { pubkey: THEM }, shard: { vertices: pts(20) } })], []).placed.has('shard')).toBe(false)
    const small = worldFacts(ME, [row({ shard: { vertices: pts(3) } })], [])
    expect(small.placed.has('shard')).toBe(true)
    expect(small.shardMade).toBe(false)
    expect(worldFacts(ME, [row({ shard: { vertices: pts(8) } })], []).shardMade).toBe(true)
  })
  it('FORGE AN ITEM: an item you signed, placed; one forged by another and hidden again does not count', () => {
    expect(worldFacts(ME, [row({ type: 'key', key: { itemPubkey: ITEM } })], []).placed.has('item')).toBe(true)
    expect(worldFacts(ME, [row({ type: 'key', inner: { pubkey: THEM }, key: { itemPubkey: ITEM } })], []).placed.has('item')).toBe(false)
  })
  it('SEAL A ROOM: a door of yours locked to an item you forged, placed or held in ITEMS; a plain chest or another lock does not', () => {
    const door = row({ type: 'chest', chest: { lockPubkey: ITEM, door: 3 } })
    expect(worldFacts(ME, [row({ type: 'key', key: { itemPubkey: ITEM } }), door], []).placed.has('room')).toBe(true)
    const held: HeldRow = { owner: ME, author: ME, verified: true, source: 'forged', key: { itemPubkey: ITEM } }
    expect(worldFacts(ME, [door], [held]).placed.has('room')).toBe(true)
    // Held by another identity on this device, or forged by someone else: not yours.
    expect(worldFacts(ME, [door], [{ ...held, owner: THEM }]).placed.has('room')).toBe(false)
    expect(worldFacts(ME, [door], [{ ...held, author: THEM, source: 'found' }]).placed.has('room')).toBe(false)
    expect(worldFacts(ME, [row({ type: 'chest', chest: { lockPubkey: ITEM } })], [held]).placed.has('room')).toBe(false)
    expect(worldFacts(ME, [row({ type: 'chest', chest: { lockPubkey: THEM, door: 3 } })], [held]).placed.has('room')).toBe(false)
  })
  it('BUILD IN A ROOM: one of your shards in your sealed room, a door of yours locked to an item you forged', () => {
    const door = row({ eventId: 'door1', type: 'chest', chest: { lockPubkey: ITEM, door: 3 } })
    const key = row({ type: 'key', key: { itemPubkey: ITEM } })
    expect(worldFacts(ME, [key, door, row({ room: { doorId: 'door1' } })], []).placed.has('in-room')).toBe(true)
    // Held in ITEMS as forged by you serves as well.
    const held: HeldRow = { owner: ME, author: ME, verified: true, source: 'forged', key: { itemPubkey: ITEM } }
    expect(worldFacts(ME, [door, row({ room: { doorId: 'door1' } })], [held]).placed.has('in-room')).toBe(true)
    // A door of yours locked to an item you did not forge is not your sealed room.
    expect(worldFacts(ME, [door, row({ room: { doorId: 'door1' } })], []).placed.has('in-room')).toBe(false)
    expect(worldFacts(ME, [door, row({ room: { doorId: 'other' } })], []).placed.has('in-room')).toBe(false)
    expect(worldFacts(ME, [door, row({ type: 'message', room: { doorId: 'door1' } })], []).placed.has('in-room')).toBe(false)
    expect(worldFacts(ME, [row({ room: { doorId: 'door1' } })], []).placed.has('in-room')).toBe(false)
  })
  it('no identity: nothing', () => {
    expect(worldFacts('', [row({})], []).placed.size).toBe(0)
  })
})
