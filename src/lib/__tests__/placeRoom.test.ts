/**
 * placeRoom.test.ts: a bag opens each entry once, with a limit on the total
 * kept in one place. Real bags, real keys, real signatures, no relay.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { toPayload } from 'sno-core/shards'
import { encryptForRegion } from '../shardCrypto'
import { BagLeftOut, entryKey, messageInnerTemplate, objectTemplate, referenceTo, unbag, type Hidden, type Reference } from '../hidden'
import { hexToBytes } from '../events'
import { foundRow, forgetOpened, heardDeletions, openRow, rowBytes, setFoundSink, toEvict, unbagRemembered } from '../foundCache'
import type { FoundBag } from '../foundDb'
import { SEALED_KIND } from '../sealed'
import { AUTHOR_SHARES, EDIT_CHARS, KEPT_BACK, PLACE_CHARS, WIDE_CHARS, openInTurn, placeRoomStats, recount, somethingLeftOut, wantsAgain, type Turn } from '../placeRoom'
import type { Arrivals } from '../arrivals'
import { freshPlace, at, bag, doors, follows, friend, gone, here, keyAt, made, me, names, object, open, originAt, plane, refTo, relay, small, stranger } from './placeRoomKit'

freshPlace()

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
  it('is reached nearest first, and every entry whose object is open is still placed', async () => {
    const pieces = Array.from({ length: 100 }, (_, i) => object(`piece ${i}`, 240_000))
    const from = relay(pieces)
    // The last pieces stand nearest.
    const outer = await bag(Array.from({ length: 800 }, (_, i) => refTo(pieces[i % 100], 100 - (i % 100))), 6)
    const items = await open(outer, from)
    const shown = new Set(names(items))
    expect(shown.size).toBeGreaterThan(35)
    expect(shown.size * 240_000).toBeLessThanOrEqual(PLACE_CHARS - KEPT_BACK)
    expect(items).toHaveLength(shown.size * 8)
    expect([...shown].map((n) => Number(n.split(' ')[1])).sort((a, b) => a - b)[0]).toBe(100 - shown.size)
    expect(placeRoomStats()).toMatchObject({ leftOut: 800 - items.length })
    expect(from.asked.length).toBeLessThanOrEqual(100)
    expect(somethingLeftOut()).toBe(true)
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
    expect(wide.length * 240_000).toBeLessThanOrEqual(WIDE_CHARS - KEPT_BACK)
    expect(await open(await bag(near.map((o) => refTo(o)), 4, other), from, 4)).toHaveLength(10)
  }, 60_000)

  it('a newer version of a bag keeps what the one before it showed, and what is new comes nearest first', async () => {
    const old = made('old', 40)
    const fresh = made('new', 40)
    const from = relay([...old, ...fresh])
    expect(await open(await bag(old.map((o) => refTo(o, 50))), from)).toHaveLength(40)
    // The new ones stand nearer, and there is not room for all of them.
    const next = names(await open(await bag([...old.map((o) => refTo(o, 50)), ...fresh.map((o, i) => refTo(o, i % 20))], 6, stranger, 101), from))
    expect(next.filter((n) => n.startsWith('old'))).toHaveLength(40)
    expect(next.length).toBeLessThan(60)
    expect(gone).toEqual([])
    // Gone from the bag, they make room.
    expect(names(await open(await bag(old.map((o) => refTo(o)), 6, stranger, 102), from))).toHaveLength(40)
  }, 60_000)

  it('keeps a part that no author who holds a share already may use', async () => {
    const other = generateSecretKey()
    const from = relay([...made('first', 80), ...made('late', 5, other)])
    expect((await open(await bag(made('first', 80).map((o) => refTo(o))), from)).length).toBeLessThan(80)
    expect(await open(await bag(made('late', 5, other).map((o) => refTo(o)), 6, other), from)).toHaveLength(5)
  }, 60_000)

  it('an object edited larger where there is no more room shows its new version', async () => {
    const [door, ...rest] = [object('door', 1_000), ...made('wall', 80)]
    const from = relay([door, ...rest])
    // The door stands farthest, and in a bag of its own.
    expect(await open(await bag([refTo(door)], 5), from, 5)).toHaveLength(1)
    await open(await bag(rest.map((o) => refTo(o))), from)
    const larger = object('door', 240_000, stranger, 51)
    const items = await open(await bag([refTo(door)], 5), relay([larger]), 5)
    expect(items).toHaveLength(1)
    expect(placeRoomStats().most.others).toBeLessThanOrEqual(PLACE_CHARS + EDIT_CHARS)
  }, 60_000)

  it('a bag its author deleted gives its room back at once', async () => {
    const other = generateSecretKey()
    const from = relay([...made('first', 80), ...made('late', 30, other)])
    const first = await bag(made('first', 80).map((o) => refTo(o)))
    await open(first, from)
    const held = placeRoomStats().most.others
    heardDeletions([finalizeEvent({ kind: 5, created_at: 200, tags: [['a', `33330:${first.pubkey}:${keyAt(6).lookupId}`]], content: '' }, stranger)])
    expect(held).toBeGreaterThan(9_000_000)
    expect(placeRoomStats().most.others).toBe(0)
    expect(somethingLeftOut()).toBe(false)
    expect(await open(await bag(made('late', 30, other).map((o) => refTo(o)), 6, other), from)).toHaveLength(30)
  }, 60_000)

  it('records only what it took in, and asks for no more than should fit', async () => {
    const pieces = made('piece', 400)
    const by = new Map(pieces.map((e) => [e.tags[0][1], e]))
    let landed = 0
    // As the relays do: each event counted as it lands, and nothing more once the question is closed.
    const resolve = async (r: Reference, arrivals?: Arrivals): Promise<NostrEvent | null> => {
      await new Promise((done) => setTimeout(done, 0))
      if (arrivals?.spent) return null
      const ev = by.get(r[1].split(':')[2])!
      landed += JSON.stringify(ev).length
      arrivals?.count(ev)
      return ev
    }
    let kept: Record<string, NostrEvent> = {}
    let part = false
    setFoundSink((_o, _k, _i, refs, _h, _at, _w, partly) => { kept = refs; part = partly })
    const items = await unbagRemembered(await bag(pieces.map((o, i) => refTo(o, i % 60))), keyAt(6).key, resolve, originAt(6), 6)
    setFoundSink(null)
    expect(items.length).toBeGreaterThan(35)
    expect(Object.keys(kept)).toHaveLength(items.length)
    expect(part).toBe(true)
    expect(landed).toBeLessThan(2.2 * PLACE_CHARS)
  }, 60_000)

  it('a town that fits is asked for all at once', async () => {
    const pieces = made('piece', 390, stranger, 10_000)
    const from = relay(pieces)
    // Beside another author's bag, as most towns are.
    expect(await open(await bag(pieces.map((o) => refTo(o)), 12), from, 12, { share: 2 })).toHaveLength(390)
    expect(from.steps[0]).toBe(390)
    expect(somethingLeftOut()).toBe(false)
  }, 60_000)

  it('shows what stands in the bag before the objects it refers to have come', async () => {
    const wall = object('wall')
    const outer = await bag([finalizeEvent(messageInnerTemplate('mind the step', at, plane, 5), stranger), refTo(wall)])
    let early: string[] = []
    let send = (_e: NostrEvent): void => {}
    const reading = unbagRemembered(outer, keyAt(6).key, () => new Promise((done) => { send = done }), originAt(6), 6, { share: 1, inline: (items) => { early = names(items) } })
    while (early.length === 0) await new Promise((done) => setTimeout(done, 1))
    expect(early).toEqual(['mind the step'])
    // Asked for by now, or in a moment.
    await new Promise((done) => setTimeout(done, 5))
    send(wall)
    expect(names(await reading)).toEqual(['mind the step', 'wall'])
  })
})

describe('a kept bag there is no room for now', () => {
  it('is left as it is, never taken for one that no longer opens', async () => {
    const fill = made('fill', 80)
    const second = generateSecretKey()
    const other = generateSecretKey()
    const late = object('late', 240_000, other)
    const from = relay([...fill, ...made('more', 80, second), late])
    const outer = await bag([refTo(late)], 6, other)
    let row: FoundBag | null = null
    setFoundSink((o, keyHex, items, refs, h, origin) => { row = foundRow(getPublicKey(me), o, keyHex, items, refs, h, origin, 1000) })
    await open(outer, from)
    setFoundSink(null)
    expect(await openRow(row!)).toHaveLength(1)
    forgetOpened()
    await open(await bag(fill.map((o) => refTo(o))), from)
    await open(await bag(made('more', 80, second).map((o) => refTo(o)), 6, second), from)
    await expect(openRow(row!)).rejects.toBeInstanceOf(BagLeftOut)
  }, 60_000)
})

describe('bags read in turn', () => {
  const read = async (sets: Array<{ by: Uint8Array; h: number; objects: NostrEvent[] }>): Promise<{ order: string[]; got: Hidden[][] }> => {
    const from = relay(sets.flatMap((s) => s.objects))
    const bags = await Promise.all(sets.map(async (s) => ({ ...s, ev: await bag(s.objects.map((o) => refTo(o)), s.h, s.by) })))
    const order: string[] = []
    const got = await openInTurn<(typeof bags)[number], Hidden[]>(bags, (b) => ({ author: b.ev.pubkey, height: b.h }), (b, turn) => { order.push(b.objects[0].tags[0][1].split(' ')[0]); return open(b.ev, from, b.h, turn) })
    return { order, got: got.map((g) => g ?? []) }
  }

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

describe('a scan that ends between the turns', () => {
  const other = generateSecretKey()
  const of = (b: NostrEvent) => ({ author: b.pubkey, height: 6 })
  /** One scan over these bags; `turns` 1: it ends before any second turn (you took a step). */
  const scan = (bags: NostrEvent[], from: { resolve: (r: Reference) => Promise<NostrEvent | null> }, turns: 1 | 2): Promise<Array<Hidden[] | null>> =>
    openInTurn<NostrEvent, Hidden[]>(bags, of, async (b, turn) => (turns === 1 && turn.again ? null : open(b, from, 6, turn).catch(() => null)))

  it('leaves the next one to read the rest, however many ended so', async () => {
    const [large, few] = [made('large', 30), made('few', 2, other)]
    const from = relay([...large, ...few])
    const bags = [await bag(large.map((o) => refTo(o))), await bag(few.map((o) => refTo(o)), 6, other)]
    for (let step = 0; step < 3; step++) {
      const [part] = await scan(bags, from, 1)
      expect(part!.length).toBeLessThan(30)
    }
    const [whole, theirs] = await scan(bags, from, 2)
    expect(whole).toHaveLength(30)
    expect(theirs).toHaveLength(2)
    expect(somethingLeftOut()).toBe(false)
    // Whole now: not read a second time at every step.
    const asked = from.asked.length
    expect((await scan(bags, from, 2))[0]).toBe(whole)
    expect(from.asked.length - asked).toBe(32)
  }, 60_000)

  it('the next one hears it from a reading still under way too, and its second turn is a reading of its own', async () => {
    const [large, few] = [made('large', 30), made('few', 2, other)]
    const from = relay([...large, ...few])
    const bags = [await bag(large.map((o) => refTo(o))), await bag(few.map((o) => refTo(o)), 6, other)]
    const [first, second] = await Promise.all([scan(bags, from, 1), scan(bags, from, 2)])
    expect(first[0]!.length).toBeLessThan(30)
    expect(second[0]).toHaveLength(30)
  }, 60_000)
})

describe('what a row written here is to an app from before', () => {
  it('opens to the same things there, each object stored and counted once', async () => {
    const [wall, tower] = [object('wall', 100_000), object('tower', 100_000)]
    const outer = await bag([...Array.from({ length: 40 }, (_, i) => refTo(wall, i)), refTo(tower, 50)])
    let row: FoundBag | null = null
    setFoundSink((o, keyHex, items, refs, h, origin) => { row = foundRow(getPublicKey(me), o, keyHex, items, refs, h, origin, 1000) })
    const items = await open(outer, relay([wall, tower]))
    setFoundSink(null)
    // As it is read back from the database.
    const kept = structuredClone(row!) as FoundBag
    // lib/foundCache.ts openRow as it was: one event for every placement, by entryKey, and nothing else asked.
    const before = await unbag(kept.outer, hexToBytes(kept.keyHex), async (r) => kept.refs[entryKey(r)] ?? null, originAt(6), kept.height)
    expect(before.map((h) => h.eventId)).toEqual(items.map((h) => h.eventId))
    expect(before).toHaveLength(41)
    expect(new Set(Object.values(kept.refs)).size).toBe(2)
    expect(rowBytes(kept)).toBeLessThan(260_000)
    expect(toEvict([kept], 260_000, () => false)).toEqual([])
    // And back here, with what that app wrote.
    expect((await openRow(kept))!.map((h) => h.eventId)).toEqual(items.map((h) => h.eventId))
  })
})

describe('a door you opened', () => {
  it('stays, with its bag, while its room is open, however far you walk in it', async () => {
    const third = generateSecretKey()
    const outer = await bag([...made('hall', 40).map((o) => refTo(o))])
    const from = relay([...made('hall', 40), ...made('there', 40, third)])
    await open(outer, from)
    doors.add(`${outer.pubkey}:${keyAt(6).lookupId}`)
    here.position = { ...at, x: at.x - 640n }
    const there = await bag(made('there', 40, third).map((o) => refTo(o)), 6, third)
    expect((await open(there, from)).length).toBeLessThan(40)
    expect(gone).toEqual([])
    // Closed: it may go.
    doors.clear()
    expect(await open(there, from, 6, { share: 1, again: true })).toHaveLength(40)
    expect(gone.map((g) => g.author)).toEqual([outer.pubkey])
  }, 60_000)
})

describe('whom you follow, heard late', () => {
  it('moves what their bags hold out of everyone else\'s allowance', async () => {
    const early = generateSecretKey()
    const from = relay([...made('early', 30, early), ...made('late', 40)])
    await open(await bag(made('early', 30, early).map((o) => refTo(o)), 6, early), from)
    const strangers = await bag(made('late', 40).map((o) => refTo(o)))
    expect((await open(strangers, from)).length).toBeLessThan(40)
    expect(recount()).toBe(false)
    follows.add(getPublicKey(early))
    expect(recount()).toBe(true)
    expect(recount()).toBe(false)
    expect(placeRoomStats().most.trusted).toBeGreaterThan(7_000_000)
    expect(wantsAgain(keyAt(6).lookupId)).toBe(true)
    expect(await open(strangers, from)).toHaveLength(40)
  }, 60_000)
})

describe('a bag read again by its key alone', () => {
  const byKey = (outer: NostrEvent, from: { resolve: (r: Reference) => Promise<NostrEvent | null> }, turn?: Turn): Promise<Hidden[]> => unbagRemembered(outer, keyAt(6).key, from.resolve, undefined, 6, turn)

  it('keeps its place: it still gives way when you are far from it', async () => {
    const third = generateSecretKey()
    const from = relay([...made('hall', 40), ...made('there', 40, third)])
    const outer = await bag(made('hall', 40).map((o) => refTo(o)))
    await open(outer, from)
    expect(await byKey(outer, from)).toHaveLength(40)
    here.position = { ...at, x: at.x - 640n }
    expect(await open(await bag(made('there', 40, third).map((o) => refTo(o)), 6, third), from)).toHaveLength(40)
    expect(gone.map((g) => g.author)).toEqual([outer.pubkey])
    // Nor is it lost once it has given way.
    const again = await byKey(outer, from).catch(() => [])
    expect(again.length).toBeLessThan(40)
    expect(placeRoomStats().places).toBe(1)
  }, 60_000)

  it('and what it leaves out is still said where it is', async () => {
    const from = relay(made('piece', 60))
    const outer = await bag(made('piece', 60).map((o) => refTo(o)))
    await open(outer, from)
    expect(somethingLeftOut()).toBe(true)
    await byKey(outer, from)
    expect(somethingLeftOut()).toBe(true)
  }, 60_000)
})

describe('the line in the list', () => {
  it('stands in both planes, since one bag holds both', async () => {
    await open(await bag(made('piece', 60).map((o) => refTo(o))), relay(made('piece', 60)))
    expect(somethingLeftOut()).toBe(true)
    here.plane = 1
    expect(somethingLeftOut()).toBe(true)
  }, 60_000)
})

describe('an older version of a bag opened after a newer one', () => {
  it('takes nothing of the newer one\'s room', async () => {
    const from = relay([...made('new', 20), ...made('old', 3)])
    await open(await bag(made('new', 20).map((o) => refTo(o)), 6, stranger, 101), from)
    const held = placeRoomStats().most.others
    await open(await bag(made('old', 3).map((o) => refTo(o))), from)
    expect(placeRoomStats().most.others).toBe(held)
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
