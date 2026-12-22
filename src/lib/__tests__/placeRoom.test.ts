/**
 * placeRoom.test.ts: a bag opens each entry once, with a limit on the total
 * kept in one place. Real bags, real keys, real signatures, no relay.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { regionKeyAt, encryptForRegion } from '../shardCrypto'
import { BagLeftOut, bagTemplate, messageInnerTemplate, objectTemplate, referenceTo, type Hidden, type Reference } from '../hidden'
import { foundRow, forgetOpened, openRow, setFoundSink, unbagRemembered } from '../foundCache'
import type { FoundBag } from '../foundDb'
import { SEALED_KIND } from '../sealed'
import { AUTHOR_SHARES, FIRST_ASKED, PLACE_CHARS, WIDE_CHARS, openInTurn, placeRoomStats, setRoomHost, type Turn } from '../placeRoom'

const me = generateSecretKey()
const friend = generateSecretKey()
const stranger = generateSecretKey()
const at = { x: 90_000n, y: 4_000n, z: 71n }
const plane = 0 as const
const keyAt = (h: number) => regionKeyAt(at, h, 20)
const originAt = (h: number) => { const k = BigInt(h); return { at: { x: (at.x >> k) << k, y: (at.y >> k) << k, z: (at.z >> k) << k }, plane } }
const small: ShardModel = { ...newShard('stone'), mode: 'points', unit: 4, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 0] }] }

/** A public object of about this many characters: the rest of its size is in a tag. */
const object = (d: string, chars = 0, by = stranger, createdAt = 50): NostrEvent =>
  finalizeEvent({ kind: 33331, created_at: createdAt, tags: [['d', d], ...(chars ? [['alt', 'x'.repeat(chars)]] : [])], content: JSON.stringify(toPayload({ ...small, name: d })) }, by)
const refTo = (o: NostrEvent, dx = 0): Reference => referenceTo(o, { ...at, x: at.x + BigInt(dx) }, plane, '')
const bag = async (entries: (NostrEvent | Reference)[], h = 6, by = stranger, createdAt = 100): Promise<NostrEvent> =>
  finalizeEvent(await bagTemplate(entries, keyAt(h).key, keyAt(h).lookupId, h, createdAt), by)

function relay(events: NostrEvent[]): { asked: string[]; steps: number[]; resolve: (r: Reference) => Promise<NostrEvent | null> } {
  const byName = new Map(events.map((e) => [`${e.kind}:${e.pubkey}:${e.tags[0][1]}`, e]))
  const asked: string[] = []
  const steps: number[] = []
  let now = 0
  return {
    asked, steps, resolve: async (r) => {
      asked.push(r[1])
      if (now++ === 0) void Promise.resolve().then(() => { steps.push(now); now = 0 })
      return byName.get(r[1]) ?? null
    },
  }
}
const open = (outer: NostrEvent, from: { resolve: (r: Reference) => Promise<NostrEvent | null> }, h = 6, turn?: Turn): Promise<Hidden[]> => unbagRemembered(outer, keyAt(h).key, from.resolve, originAt(h), h, turn)
const names = (items: Hidden[]): string[] => items.map((i) => i.shard?.name ?? i.text ?? i.type)

beforeEach(() => {
  forgetOpened()
  setRoomHost({ me: () => getPublicKey(me), trusts: (a) => a === getPublicKey(friend), at: () => ({ position: at, plane }) })
})
afterEach(() => { forgetOpened(); setRoomHost(null) })

describe('each entry is opened once', () => {
  it('a sealed entry a bag names many times is asked for and read once, and is one item', async () => {
    const k = keyAt(6)
    const inner = finalizeEvent(messageInnerTemplate('under the arch', at, plane, 5), stranger)
    const sealed = finalizeEvent({ kind: SEALED_KIND, created_at: 60, tags: [['d', 'one'], ['encrypted', 'aes-256-gcm', await encryptForRegion(k.key, JSON.stringify(inner)), 'cyberspace:region']], content: '' }, stranger)
    const from = relay([sealed])
    const outer = await bag(Array.from({ length: 500 }, (_, i) => ['a', `${SEALED_KIND}:${sealed.pubkey}:one`, '', refTo(object('x'), i)[3]] as Reference))
    const items = await open(outer, from)
    expect(names(items)).toEqual(['under the arch'])
    expect(from.asked).toHaveLength(1)
  })

  it('one public object is one model in every bag and at every point that places it', async () => {
    const stone = object('stone')
    const from = relay([stone])
    const a = await open(await bag(Array.from({ length: 300 }, (_, i) => refTo(stone, i % 7)), 6), from, 6)
    const b = await open(await bag([refTo(stone)], 4, friend), from, 4)
    expect(a).toHaveLength(300)
    expect(new Set([...a, ...b].map((i) => i.shard)).size).toBe(1)
    expect(new Set(a.map((i) => i.at.x)).size).toBe(7)
    expect(from.asked).toHaveLength(2)
  })
})

describe('the limit on the total', () => {
  it('is reached in small steps, nearest first, and every entry whose object is open is still placed', async () => {
    const pieces = Array.from({ length: 100 }, (_, i) => object(`piece ${i}`, 240_000))
    const from = relay(pieces)
    // The last pieces stand nearest.
    const outer = await bag(Array.from({ length: 800 }, (_, i) => refTo(pieces[i % 100], 100 - (i % 100))), 6)
    const items = await open(outer, from)
    const shown = new Set(names(items))
    expect(shown.size).toBeGreaterThan(40)
    expect(shown.size * 240_000).toBeLessThanOrEqual(PLACE_CHARS)
    expect(items).toHaveLength(shown.size * 8)
    expect([...shown].map((n) => Number(n.split(' ')[1])).sort((a, b) => a - b)[0]).toBe(100 - shown.size)
    expect(placeRoomStats()).toMatchObject({ leftOut: 800 - items.length })
    expect(from.asked.length).toBeLessThanOrEqual(100)
    expect(from.steps[0]).toBeLessThanOrEqual(FIRST_ASKED)
  }, 60_000)

  it('never counts what you wrote in your own bags, and keeps room for people you follow', async () => {
    const theirs = Array.from({ length: 80 }, (_, i) => object(`theirs ${i}`, 240_000))
    const mine = Array.from({ length: 80 }, (_, i) => object(`mine ${i}`, 240_000, me))
    const friends = Array.from({ length: 10 }, (_, i) => object(`friend ${i}`, 240_000, friend))
    const from = relay([...theirs, ...mine, ...friends])
    const strangers = await open(await bag(theirs.map((o) => refTo(o))), from)
    expect(strangers.length).toBeLessThan(80)
    expect(await open(await bag(mine.map((o) => refTo(o)), 6, me), from)).toHaveLength(80)
    expect(await open(await bag(friends.map((o) => refTo(o)), 6, friend), from)).toHaveLength(10)
  }, 60_000)

  it('places what your own bag names even when those you follow have filled the place', async () => {
    const fill = Array.from({ length: 80 }, (_, i) => object(`fill ${i}`, 240_000, friend))
    const wall = object('wall', 240_000)
    const from = relay([...fill, wall])
    expect((await open(await bag(fill.map((o) => refTo(o)), 6, friend), from)).length).toBeLessThan(80)
    expect(names(await open(await bag([refTo(wall)], 6, me), from))).toEqual(['wall'])
  }, 60_000)

  it('leaves room for the small cubes round you when a large one has filled its part', async () => {
    const far = Array.from({ length: 80 }, (_, i) => object(`far ${i}`, 240_000))
    const near = Array.from({ length: 10 }, (_, i) => object(`near ${i}`, 240_000, friend))
    const other = generateSecretKey()
    const from = relay([...far, ...near])
    const wide = await open(await bag(far.map((o) => refTo(o)), 12), from, 12)
    expect(wide.length * 240_000).toBeLessThanOrEqual(WIDE_CHARS)
    expect(await open(await bag(near.map((o) => refTo(o)), 4, other), from, 4)).toHaveLength(10)
  }, 60_000)

  it('a newer version of a bag keeps what the one before it had', async () => {
    const old = Array.from({ length: 40 }, (_, i) => object(`old ${i}`, 240_000))
    const fresh = Array.from({ length: 40 }, (_, i) => object(`new ${i}`, 240_000))
    const from = relay([...old, ...fresh])
    expect(await open(await bag(old.map((o) => refTo(o, 50))), from)).toHaveLength(40)
    // The new ones come first in the list, and stand nearer.
    const next = names(await open(await bag([...fresh.map((o) => refTo(o)), ...old.map((o) => refTo(o, 50))], 6, stranger, 101), from))
    expect(next.filter((n) => n.startsWith('old'))).toHaveLength(40)
    expect(next.length).toBeLessThan(80)
    // Gone from the bag, they make room.
    expect(names(await open(await bag(fresh.map((o) => refTo(o)), 6, stranger, 102), from))).toHaveLength(40)
  }, 60_000)
})

describe('a kept bag there is no room for now', () => {
  it('is left as it is, never taken for one that no longer opens', async () => {
    const fill = Array.from({ length: 80 }, (_, i) => object(`fill ${i}`, 240_000))
    const other = generateSecretKey()
    const late = object('late', 240_000, other)
    const from = relay([...fill, late])
    const outer = await bag([refTo(late)], 6, other)
    let row: FoundBag | null = null
    setFoundSink((o, keyHex, items, refs, h, origin) => { row = foundRow(getPublicKey(me), o, keyHex, items, refs, h, origin, 1000) })
    await open(outer, from)
    setFoundSink(null)
    expect(await openRow(row!)).toHaveLength(1)
    forgetOpened()
    await open(await bag(fill.map((o) => refTo(o))), from)
    await expect(openRow(row!)).rejects.toBeInstanceOf(BagLeftOut)
  }, 60_000)
})

describe('bags read in turn', () => {
  const read = async (sets: Array<{ by: Uint8Array; h: number; objects: NostrEvent[] }>): Promise<{ order: string[]; got: Hidden[][] }> => {
    const from = relay(sets.flatMap((s) => s.objects))
    const bags = await Promise.all(sets.map(async (s) => ({ ...s, ev: await bag(s.objects.map((o) => refTo(o)), s.h, s.by) })))
    const order: string[] = []
    const got = await openInTurn(bags, (b) => ({ author: b.ev.pubkey, height: b.h }), (b, turn) => { order.push(b.objects[0].tags[0][1].split(' ')[0]); return open(b.ev, from, b.h, turn) })
    return { order, got }
  }
  const made = (name: string, n: number, by: Uint8Array, chars = 240_000): NostrEvent[] => Array.from({ length: n }, (_, i) => object(`${name} ${i}`, chars, by))

  it('yours first, then those you follow, then the smallest cube, and answers in the order given', async () => {
    const near = generateSecretKey()
    const { order, got } = await read([
      { by: stranger, h: 12, objects: made('far', 3, stranger, 0) },
      { by: near, h: 3, objects: made('near', 2, near, 0) },
      { by: friend, h: 12, objects: made('friend', 1, friend, 0) },
      { by: me, h: 12, objects: made('mine', 4, me, 0) },
    ])
    expect(order).toEqual(['mine', 'friend', 'near', 'far'])
    expect(got.map((g) => g.length)).toEqual([3, 2, 1, 4])
  })

  it('an author over its share is answered too, with what nobody else used, even still over the limit', async () => {
    const others = Array.from({ length: 3 }, () => generateSecretKey())
    const { got } = await read([
      { by: stranger, h: 6, objects: made('large', 80, stranger) },
      ...others.map((by, i) => ({ by, h: 6, objects: made(`other${i}`, 2, by) })),
    ])
    expect(got.slice(1).map((g) => g.length)).toEqual([2, 2, 2])
    expect(got[0].length).toBeGreaterThan(PLACE_CHARS / AUTHOR_SHARES / 240_000)
    expect(got[0].length).toBeLessThan(80)
  }, 60_000)
})

describe('a bag with references found again', () => {
  it('unchanged, is not opened again; with an edited object, it is', async () => {
    const [a, b] = [object('a'), object('b')]
    const outer = await bag([refTo(a), refTo(b, 1)])
    const from = relay([a, b])
    const first = await open(outer, from)
    const again = await open(outer, from)
    expect(again).toBe(first)
    expect(from.asked).toHaveLength(4)
    const edited = finalizeEvent({ kind: 33331, created_at: 51, tags: [['d', 'b']], content: JSON.stringify(toPayload({ ...small, name: 'b, edited' })) }, stranger)
    expect(names(await open(outer, relay([a, edited])))).toEqual(['a', 'b, edited'])
  })

  it('one whose object did not come is opened again once it does', async () => {
    const [a, b] = [object('a'), object('b')]
    const outer = await bag([refTo(a), refTo(b, 1)])
    expect(names(await open(outer, relay([a])))).toEqual(['a'])
    expect(names(await open(outer, relay([a, b])))).toEqual(['a', 'b'])
  })

  it('one sealed to this place is read as before', async () => {
    const o = finalizeEvent(await objectTemplate({ ...small, name: 'kit' }, keyAt(6).key, 'kit-1', 50), stranger)
    const outer = await bag([referenceTo(o, at, plane, '')])
    const from = relay([o])
    expect(names(await open(outer, from))).toEqual(['kit'])
    expect((await open(outer, from))[0].eventId).toBe(o.id)
  })
})
