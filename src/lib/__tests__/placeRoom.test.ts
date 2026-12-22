/**
 * placeRoom.test.ts: a bag opens each entry once, with a limit on the total
 * kept in one place. Real bags, real keys, real signatures, no relay.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { regionKeyAt, encryptForRegion } from '../shardCrypto'
import { BagLeftOut, bagTemplate, entryKey, messageInnerTemplate, objectTemplate, referenceTo, unbag, type Hidden, type Reference } from '../hidden'
import { hexToBytes } from '../events'
import { foundRow, forgetOpened, heardDeletions, openRow, rowBytes, setFoundSink, toEvict, unbagRemembered } from '../foundCache'
import type { FoundBag } from '../foundDb'
import { SEALED_KIND } from '../sealed'
import { AUTHOR_SHARES, EDIT_CHARS, KEPT_BACK, PLACE_CHARS, WIDE_CHARS, backInSight, openInTurn, placeRoomStats, recount, setRoomHost, sizeOf, somethingLeftOut, triedAgain, wantsAgain, type GaveWay, type Turn } from '../placeRoom'
import { gaveWay, staleFinds } from '../bagVersions'
import type { Arrivals } from '../arrivals'
import { reachOfFind } from '../findReach'

const me = generateSecretKey()
const friend = generateSecretKey()
const stranger = generateSecretKey()
const at = { x: 90_000n, y: 4_000n, z: 71n }
const plane = 0 as const
/** Where you stand: moved by a test, and back at `at` before each. */
const here: { position: typeof at; plane: 0 | 1 } = { position: at, plane }
/** The bags that hold a door whose room is open, by address. */
const doors = new Set<string>()
const follows = new Set<string>()
const gone: GaveWay[] = []
/** How far things are drawn from where you stand. */
let sight = 0
const keyAt = (h: number) => regionKeyAt(here.position, h, 20)
const originAt = (h: number, at = here.position) => { const k = BigInt(h); return { at: { x: (at.x >> k) << k, y: (at.y >> k) << k, z: (at.z >> k) << k }, plane } }
const small: ShardModel = { ...newShard('stone'), mode: 'points', unit: 4, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 0] }] }

/** A public object of about this many characters: the rest of its size is in a tag. */
const object = (d: string, chars = 0, by = stranger, createdAt = 50): NostrEvent =>
  finalizeEvent({ kind: 33331, created_at: createdAt, tags: [['d', d], ...(chars ? [['alt', 'x'.repeat(chars)]] : [])], content: JSON.stringify(toPayload({ ...small, name: d })) }, by)
const madeOnce = new Map<string, NostrEvent>()
/** `n` large pieces, each signed once in this file. */
const made = (name: string, n: number, by = stranger, chars = 240_000): NostrEvent[] => Array.from({ length: n }, (_, i) => {
  const k = `${name} ${i} ${chars} ${getPublicKey(by)}`
  if (!madeOnce.has(k)) madeOnce.set(k, object(`${name} ${i}`, chars, by))
  return madeOnce.get(k)!
})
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
  here.position = at
  here.plane = plane
  gone.length = 0
  sight = 0
  doors.clear()
  follows.clear()
  setRoomHost({ me: () => getPublicKey(me), trusts: (a) => a === getPublicKey(friend) || follows.has(a), at: () => here, sight: () => sight, openDoors: () => doors, letGo: (g) => { gone.push(...g) } })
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

describe('what is held gives way', () => {
  it('a bag whose cube you have left, to one you stand in; and it is read again when you come back', async () => {
    const other = generateSecretKey()
    const third = generateSecretKey()
    const from = relay([...made('here', 80), ...made('beside', 30, other), ...made('there', 40, third)])
    const [first, beside] = [await bag(made('here', 80).map((o) => refTo(o))), await bag(made('beside', 30, other).map((o) => refTo(o)), 6, other)]
    const had = await open(first, from)
    await open(beside, from)
    const left = keyAt(6).lookupId
    expect(gone).toEqual([])
    here.position = { ...at, x: at.x - 640n }
    expect(await open(await bag(made('there', 40, third).map((o) => refTo(o)), 6, third), from)).toHaveLength(40)
    expect(gone.map((g) => [g.author, g.lookupId, g.names])).toContainEqual([getPublicKey(stranger), left, null])
    expect(had.every((h) => gaveWay(h, gone))).toBe(true)
    expect(placeRoomStats().most.others).toBeLessThanOrEqual(PLACE_CHARS)
    here.position = at
    expect(wantsAgain(left)).toBe(true)
    expect((await open(first, from)).length).toBe(had.length)
    expect(gone.at(-1)).toMatchObject({ author: getPublicKey(third), names: null })
  }, 60_000)

  it('and is read again at the version it had, when the relays now send an older one, unless a newer one comes', async () => {
    const third = generateSecretKey()
    const one = (createdAt: number): NostrEvent => object('here', 240_000, stranger, createdAt)
    const [old, now, next] = [one(40), one(50), one(60)]
    const first = await bag([refTo(now), ...made('fill', 30).map((o) => refTo(o))])
    const filled = made('fill', 30)
    const crowd = made('there', 40, third)
    const saved = Object.fromEntries([now, ...filled].map((o) => [entryKey(refTo(o)), o]))
    setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => sight, letGo: (g) => { gone.push(...g) }, saved: (author) => (author === getPublicKey(stranger) ? saved : undefined) })
    const version = (items: Hidden[]): number => items.find((h) => h.shard?.name === 'here')!.inner!.created_at
    expect(version(await open(first, relay([now, ...filled])))).toBe(50)
    for (const [sent, drawn] of [[old, 50], [next, 60]] as const) {
      here.position = { ...at, x: at.x - 640n }
      await open(await bag(crowd.map((o) => refTo(o)), 6, third), relay(crowd))
      expect(gone.some((g) => g.author === getPublicKey(stranger))).toBe(true)
      gone.length = 0
      here.position = at
      expect(version(await open(first, relay([sent, ...filled])))).toBe(drawn)
    }
  }, 60_000)

  it('and at that version too when another bag here holds an older one by then', async () => {
    const [third, other] = [generateSecretKey(), generateSecretKey()]
    const [old, now] = [40, 50].map((createdAt) => object('here', 240_000, stranger, createdAt))
    const filled = made('fill', 30)
    const crowd = made('there', 40, third)
    const saved = Object.fromEntries([now, ...filled].map((o) => [entryKey(refTo(o)), o]))
    setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => sight, letGo: (g) => { gone.push(...g) }, saved: (author) => (author === getPublicKey(stranger) ? saved : undefined) })
    const first = await bag([now, ...filled].map((o) => refTo(o)))
    await open(first, relay([now, ...filled]))
    here.position = { ...at, x: at.x - 640n }
    await open(await bag(crowd.map((o) => refTo(o)), 6, third), relay(crowd))
    expect(gone.some((g) => g.author === getPublicKey(stranger))).toBe(true)
    here.position = at
    const version = (items: Hidden[]): number => items.find((h) => h.shard?.name === 'here')!.inner!.created_at
    expect(version(await open(await bag([refTo(old)], 6, other), relay([old])))).toBe(40)
    expect(version(await open(first, relay([old, ...filled])))).toBe(50)
  }, 60_000)

  it('within a bag, what is now far to what is now near', async () => {
    const pieces = made('piece', 80)
    const from = relay(pieces)
    const outer = await bag(pieces.map((o, i) => refTo(o, -i * 30)), 12)
    const west = new Set(names(await open(outer, from, 12)))
    expect(west.has('piece 0')).toBe(true)
    expect(west.has('piece 79')).toBe(false)
    expect(wantsAgain(keyAt(12).lookupId)).toBe(false)
    here.position = { ...at, x: at.x - 79n * 30n }
    expect(wantsAgain(keyAt(12).lookupId)).toBe(true)
    const east = new Set(names(await open(outer, from, 12)))
    expect(east.has('piece 79')).toBe(true)
    expect(east.has('piece 0')).toBe(false)
    expect(east.size).toBe(west.size)
    expect(gone).toHaveLength(1)
    expect([...gone[0].names!].map((n) => n.split(':')[3]).sort()).toEqual([...west].filter((n) => !east.has(n)).sort())
    expect(wantsAgain(keyAt(12).lookupId)).toBe(false)
  }, 60_000)

  it('but not a bag you are only just outside, nor one far off while you stand still', async () => {
    const third = generateSecretKey()
    const from = relay([...made('hall', 40), ...made('there', 40, third)])
    await open(await bag(made('hall', 40).map((o) => refTo(o))), from)
    // A step out of its cube: still in view.
    here.position = { ...at, x: at.x - 40n }
    const beside = await bag(made('there', 40, third).map((o) => refTo(o)), 5, third)
    expect((await open(beside, from, 5)).length).toBeLessThan(40)
    expect(gone).toEqual([])
    expect(somethingLeftOut()).toBe(true)
  }, 60_000)

  /** A piece of about 240,000 characters whose model unit is 2^unit gibsons: at 6 its edge is hundreds of gibsons from its middle. */
  const pieceOf = (d: string, unit: number, by = stranger): NostrEvent => finalizeEvent({ kind: 33331, created_at: 50, tags: [['d', d], ['alt', 'x'.repeat(240_000)]], content: JSON.stringify(toPayload({ ...small, name: d, unit })) }, by)
  /** Where a bag in the next cubes is read from: `by` gibsons west of the wall of the cube of 2^9 that holds `at`. */
  const westOf = (by: bigint) => ({ ...at, x: ((at.x >> 9n) << 9n) - by })

  it('by its nearest edge, not its middle nor its bag\'s corner: a large one whose middle is far stays', async () => {
    for (const [unit, goes] of [[0, true], [6, false]] as const) {
      forgetOpened()
      gone.length = 0
      here.position = at
      const third = generateSecretKey()
      const [one, there] = [Array.from({ length: 40 }, (_, i) => pieceOf(`one ${i}`, unit)), made('there', 40, third)]
      const had = await open(await bag(one.map((o) => refTo(o)), 9), relay(one), 9)
      here.position = westOf(60n)
      // The middle of each is as far either way.
      const middle = Number(at.x - here.position.x)
      expect(middle).toBeGreaterThan(256)
      expect(middle - reachOfFind(had[0]).far > 256).toBe(goes)
      const items = await open(await bag(there.map((o) => refTo(o)), 6, third), relay(there))
      expect(gone.length > 0).toBe(goes)
      expect(items.length === 40).toBe(goes)
    }
  }, 60_000)

  it('and within a bag a large one stays too, where small ones as far go', async () => {
    const large = pieceOf('moon', 8)
    const pieces = made('piece', 80)
    const from = relay([large, ...pieces])
    const outer = await bag([refTo(large), ...pieces.map((o, i) => refTo(o, -i * 30))], 12)
    expect(names(await open(outer, from, 12))).toContain('moon')
    here.position = { ...at, x: at.x - 1_100n }
    // The nearest are new: what goes is only what is small and as far as the large one.
    const next = names(await open(outer, from, 12))
    const left = gone.flatMap((g) => [...g.names!].map((n) => n.split(':')[3]))
    expect(left.length).toBeGreaterThan(0)
    expect(left).not.toContain('moon')
    expect(next).toContain('moon')
  }, 60_000)

  /** Placed where you stand. */
  const refHere = (o: NostrEvent): Reference => referenceTo(o, here.position, plane, '')

  it('nothing that is drawn from where you stand, however far: a longer view keeps it, and a shorter one lets the farthest go first', async () => {
    const [near, third] = [generateSecretKey(), generateSecretKey()]
    const from = relay([...made('far', 20), ...made('nearer', 20, near), ...made('there', 80, third)])
    await open(await bag(made('far', 20).map((o) => refHere(o))), from)
    here.position = { ...at, x: at.x - 300n }
    await open(await bag(made('nearer', 20, near).map((o) => refHere(o)), 6, near), from)
    here.position = { ...at, x: at.x - 900n }
    // A ship's view, or a zoom out: both are drawn from here.
    sight = 5_000
    const there = await bag(made('there', 80, third).map((o) => refHere(o)), 6, third)
    const few = (await open(there, from)).length
    expect(gone).toEqual([])
    expect(somethingLeftOut()).toBe(true)
    // Between the two: only the farther one is out of sight.
    sight = 750
    const more = (await open(there, from, 6, { share: 1, again: true })).length
    expect(gone.map((g) => g.author)).toEqual([getPublicKey(stranger)])
    expect(more).toBeGreaterThan(few)
    // On foot.
    sight = 384
    const most = (await open(there, from, 6, { share: 1, again: true })).length
    expect(gone.map((g) => g.author)).toEqual([getPublicKey(stranger), getPublicKey(near)])
    expect(most).toBeGreaterThan(more)
  }, 60_000)

  it('and what made room is asked for again, the nearest first, once the view reaches it, without a step', async () => {
    const [near, third] = [generateSecretKey(), generateSecretKey()]
    const from = relay([...made('far', 20), ...made('nearer', 20, near), ...made('there', 20, third)])
    const far = await bag(made('far', 20).map((o) => refHere(o)))
    await open(far, from)
    const farAt = here.position
    here.position = { ...at, x: at.x - 300n }
    const nearer = await bag(made('nearer', 20, near).map((o) => refHere(o)), 6, near)
    await open(nearer, from)
    here.position = { ...at, x: at.x - 900n }
    sight = 384
    await open(await bag(made('there', 20, third).map((o) => refHere(o)), 6, third), from)
    expect(gone.length).toBeGreaterThan(0)
    // Out of sight: nothing is missing here.
    expect(backInSight()).toEqual([])
    // The view reaches both, and there is room for one of the two.
    sight = 5_000
    const missing = backInSight()
    expect(missing.map((m) => m.author)).toContain(far.pubkey)
    expect(missing.map((m) => m.edge)).toEqual(missing.map((m) => m.edge).sort((a, b) => a - b))
    const m = missing.find((x) => x.author === far.pubkey)!
    expect({ ...m.at, plane: m.plane, height: m.height }).toEqual({ ...originAt(6, farAt).at, plane, height: 6 })
    const before = gone.length
    await unbagRemembered(far, regionKeyAt(farAt, 6, 20).key, from.resolve, { at: m.at, plane }, m.height)
    // Nothing in view made room for it.
    expect(gone).toHaveLength(before)
    // And what there is no room for now is not asked for over and over.
    for (const x of backInSight()) triedAgain(x.author, x.lookupId)
    expect(backInSight()).toEqual([])
  }, 60_000)

  it('the farthest first, when both may go', async () => {
    const [near, third] = [generateSecretKey(), generateSecretKey()]
    const from = relay([...made('far', 20), ...made('nearer', 20, near), ...made('there', 10, third)])
    await open(await bag(made('far', 20).map((o) => refHere(o))), from)
    here.position = { ...at, x: at.x - 300n }
    await open(await bag(made('nearer', 20, near).map((o) => refHere(o)), 6, near), from)
    here.position = { ...at, x: at.x - 900n }
    await open(await bag(made('there', 10, third).map((o) => refHere(o)), 6, third), from)
    await open(await bag(made('fill', 6, third).map((o) => refHere(o)), 5, third), relay(made('fill', 6, third)), 5)
    expect(gone.map((g) => g.author)).toEqual([getPublicKey(stranger)])
  }, 60_000)

  it('on any walk, all that leaves is that far by its edge and out of sight', async () => {
    let left = 0
    for (const seed of [3, 11, 27]) {
      forgetOpened()
      let x = seed * 2_654_435_761 >>> 0
      const below = (n: number): number => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n }
      const screen = new Map<string, Hidden>()
      let walked = new Map<string, typeof at>()
      setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => sight, letGo: (g) => {
        for (const [id, h] of screen) {
          if (!gaveWay(h, g)) continue
          const [dx, dy, dz] = (['x', 'y', 'z'] as const).map((k) => Number(h.at[k] - here.position[k]))
          expect(Math.hypot(dx, dy, dz) - reachOfFind(h).far).toBeGreaterThanOrEqual(Math.max(256, sight))
          const was = walked.get(h.lookupId)!
          expect(Math.abs(Number(here.position.x - was.x))).toBeGreaterThanOrEqual(256)
          screen.delete(id)
          left++
        }
      } })
      // Six places along a road, each with its own builder's bag.
      const stops = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
        const by = generateSecretKey()
        const h = [6, 7, 8][below(3)]
        const pos = { ...at, x: at.x - BigInt(i * 350) }
        const pieces = Array.from({ length: 14 }, (_, k) => pieceOf(`s${i} ${k}`, below(5), by))
        const key = regionKeyAt(pos, h, 20)
        return { pos, h, key, from: relay(pieces), outer: finalizeEvent(await bagTemplate(pieces.map((o) => referenceTo(o, pos, plane, '')), key.key, key.lookupId, h, 100), by) }
      }))
      for (let step = 0; step < 25; step++) {
        const s = stops[below(6)]
        here.position = { ...s.pos, x: s.pos.x - BigInt(below(12)) }
        sight = [0, 384, 384, 768, 1_600][below(5)]
        const items = await unbagRemembered(s.outer, s.key.key, s.from.resolve, originAt(s.h, s.pos), s.h).catch((e: unknown) => { if (e instanceof BagLeftOut) return []; throw e })
        for (const h of items) screen.set(h.eventId, h)
        const was = walked.get(s.key.lookupId)
        if (!was || Math.abs(Number(here.position.x - was.x)) >= 256) walked = new Map(walked).set(s.key.lookupId, here.position)
      }
    }
    expect(left).toBeGreaterThan(20)
  }, 120_000)

  it('and a newer version that does not fit leaves the older one standing, and counted', async () => {
    const other = generateSecretKey()
    await open(await bag(made('hall', 40).map((o) => refTo(o))), relay(made('hall', 40)))
    const before = placeRoomStats().most.others
    // All of it new, and none of it fits.
    const huge = made('huge', 2, stranger, 13_000_000)
    await expect(open(await bag(huge.map((o) => refTo(o)), 6, stranger, 101), relay(huge))).rejects.toBeInstanceOf(BagLeftOut)
    expect(gone).toEqual([])
    expect(placeRoomStats().most.others).toBe(before)
    expect((await open(await bag(made('late', 40, other).map((o) => refTo(o)), 6, other), relay(made('late', 40, other)))).length).toBeLessThan(15)
  }, 60_000)

  it('but not an older version of a bag whose newer one there is no room for', async () => {
    const outer = await bag([refTo(object('chair'))])
    const from = relay([object('chair')])
    const had = await open(outer, from)
    // A newer version larger than any place has room for, all of it messages.
    const long = await bag(Array.from({ length: 900 }, (_, i) => finalizeEvent(messageInnerTemplate(`${i} ${'y'.repeat(9_900)}`, at, plane, 5), stranger)), 6, stranger, 101)
    await expect(open(long, from)).rejects.toBeInstanceOf(BagLeftOut)
    expect(gone).toEqual([])
    expect(somethingLeftOut()).toBe(true)
    expect(had).toHaveLength(1)
  }, 60_000)

  it('never what the relays only did not send this time', async () => {
    const pieces = made('piece', 5, stranger, 0)
    const outer = await bag(pieces.map((o) => refTo(o)))
    expect(await open(outer, relay(pieces))).toHaveLength(5)
    const held = placeRoomStats().most.others
    expect(await open(outer, relay(pieces.slice(0, 2)))).toHaveLength(2)
    expect(gone).toEqual([])
    expect(placeRoomStats().most.others).toBe(held)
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

/** A relay whose objects can be replaced, which lands one at a time and stops when nothing more is wanted: how much landed in all. */
function counting(events: NostrEvent[]): { landed: number; set: (more: NostrEvent[]) => void; resolve: (r: Reference, arrivals?: Arrivals) => Promise<NostrEvent | null> } {
  const byName = new Map<string, NostrEvent>()
  const set = (more: NostrEvent[]): void => { for (const e of more) byName.set(`${e.kind}:${e.pubkey}:${e.tags[0][1]}`, e) }
  set(events)
  let line: Promise<unknown> = Promise.resolve()
  const out = {
    landed: 0, set, resolve: (r: Reference, arrivals?: Arrivals): Promise<NostrEvent | null> => {
      const mine = line.then(async () => {
        await Promise.resolve()
        if (arrivals?.spent) return null
        const ev = byName.get(r[1]) ?? null
        if (ev) { out.landed += JSON.stringify(ev.tags).length + ev.content.length; arrivals?.count(ev) }
        return ev
      })
      line = mine
      return mine
    },
  }
  return out
}

describe('objects replaced by larger ones since the bag was opened', () => {
  const small = (n: number): NostrEvent[] => Array.from({ length: n }, (_, i) => object(`swap ${i}`, 0, stranger, 40))

  it('are counted as they come', async () => {
    const from = counting(small(150))
    const outer = await bag(small(150).map((o) => refTo(o)))
    expect(await open(outer, from)).toHaveLength(150)
    from.set(made('swap', 150))
    from.landed = 0
    const after = await open(outer, from)
    expect(after.length).toBeGreaterThan(20)
    expect(from.landed).toBeLessThan(2 * PLACE_CHARS + 2 * EDIT_CHARS)
  }, 120_000)

  it('unchanged, are still answered from memory', async () => {
    const from = counting(made('swap', 30))
    const outer = await bag(made('swap', 30).map((o) => refTo(o)))
    const had = await open(outer, from)
    expect(await open(outer, from)).toBe(had)
  }, 60_000)

  it('are counted too where another bag here holds them already', async () => {
    const other = generateSecretKey()
    const from = counting([...small(60), ...made('large', 60, other)])
    await open(await bag(small(60).map((o) => refTo(o))), from)
    from.set(made('swap', 60))
    from.landed = 0
    // Its own fill the place first; then those the first bag holds.
    await open(await bag([...made('large', 60, other).map((o) => refTo(o)), ...small(60).map((o) => refTo(o, 40))], 6, other), from)
    expect(from.landed).toBeLessThan(PLACE_CHARS + 2 * EDIT_CHARS)
  }, 120_000)
})

/** Two relays that hold different versions of the same objects: the first answers whole before the second starts, and a question closed early comes to the newest of what landed by then. */
function twoRelays(first: NostrEvent[], second: NostrEvent[]): (r: Reference, arrivals?: Arrivals) => Promise<NostrEvent | null> {
  const nameOf = (e: NostrEvent): string => `${e.kind}:${e.pubkey}:${e.tags[0][1]}`
  let asked: Array<{ name: string; arrivals?: Arrivals; done: (e: NostrEvent | null) => void }> = []
  return (r, arrivals) => new Promise((done) => {
    if (asked.length === 0) setTimeout(() => {
      const now = asked
      asked = []
      const best = new Map<string, NostrEvent>()
      for (const sent of [first, second]) for (const w of now) {
        const e = sent.find((x) => nameOf(x) === w.name)
        if (!e || w.arrivals?.spent) continue
        w.arrivals?.count(e)
        if ((best.get(w.name)?.created_at ?? 0) < e.created_at) best.set(w.name, e)
      }
      for (const w of now) w.done(best.get(w.name) ?? null)
    }, 0)
    asked.push({ name: r[1], ...(arrivals ? { arrivals } : {}), done })
  })
}

describe('relays that hold different versions of the same objects', () => {
  const versions = (n: number, chars: number, createdAt: number): NostrEvent[] => Array.from({ length: n }, (_, i) => object(`v ${i}`, chars, stranger, createdAt))

  it.each([['as large', 100_000, 100_000], ['larger', 240_000, 1_000]])('an unchanged bag is answered from memory, and the newest stand, the older ones %s', async (_, older, newer) => {
    const fresh = versions(20, newer, 60)
    const resolve = twoRelays(versions(20, older, 40), fresh)
    const outer = await bag(fresh.map((o) => refTo(o)))
    const had = await open(outer, { resolve })
    expect(had.map((h) => h.inner!.id)).toEqual(fresh.map((o) => o.id))
    for (let look = 0; look < 3; look++) expect(await open(outer, { resolve })).toBe(had)
  }, 60_000)

  it('a piece on screen stays when its bag is read again in a place that is full', async () => {
    const other = generateSecretKey()
    const fresh = versions(20, 1_000, 60)
    const resolve = twoRelays([...versions(20, 240_000, 40), ...made('large', 60, other)], fresh)
    const outer = await bag(fresh.map((o) => refTo(o)))
    expect(await open(outer, { resolve })).toHaveLength(20)
    await open(await bag(made('large', 60, other).map((o) => refTo(o)), 6, other), { resolve })
    const again = await open(outer, { resolve }, 6, { share: 1, again: true })
    expect(again.map((h) => h.inner!.id)).toEqual(fresh.map((o) => o.id))
    // And by a newer version of the bag.
    const next = await open(await bag(fresh.map((o) => refTo(o)), 6, stranger, 101), { resolve })
    expect(next.map((h) => h.inner!.id)).toEqual(fresh.map((o) => o.id))
    expect(gone).toEqual([])
  }, 60_000)
})

describe('bags read again in any order, from relays that hold different versions, in a place that is full', () => {
  /** The same numbers for the same seed. */
  const numbers = (seed: number) => {
    let x = seed * 2_654_435_761 >>> 0 || 1
    const next = (): number => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32 }
    return { below: (n: number): number => Math.floor(next() * n), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)], odds: (p: number): boolean => next() < p }
  }
  let olderKept = 0
  let answered = 0

  it.each([1, 2, 3, 5, 6, 8])('what is drawn is the newest it was given, and nothing on screen goes (%i)', async (seed) => {
    const { below, pick, odds } = numbers(seed)
    const sizes = [500, 500, 1_000, 20_000, 240_000, 480_000]
    const authors = [stranger, generateSecretKey(), generateSecretKey()]
    let clock = 1_000
    // Thirty objects. One relay stopped hearing of new versions, and the other has the newest.
    const nameOf = (e: NostrEvent): string => `${e.kind}:${e.pubkey}:${e.tags[0][1]}`
    const stopped = new Map<string, NostrEvent>()
    const current = new Map<string, NostrEvent>()
    for (let i = 0; i < 30; i++) {
      const by = pick(authors)
      const first = object(`p ${i}`, pick(sizes), by, clock++)
      const e = odds(0.6) ? object(`p ${i}`, pick(sizes), by, clock++) : first
      stopped.set(nameOf(e), first)
      current.set(nameOf(e), e)
    }
    const all = [...current.keys()]
    const crowd = generateSecretKey()
    const crowded = made('crowd', 60, crowd)
    // The newest version of each that reached the reading: either relay may answer first.
    const given = new Map<string, NostrEvent>()
    const resolve = (r: Reference, arrivals?: Arrivals): Promise<NostrEvent | null> =>
      twoRelays(...(odds(0.5) ? [[...stopped.values(), ...crowded], [...current.values()]] : [[...current.values()], [...stopped.values(), ...crowded]]) as [NostrEvent[], NostrEvent[]])(r, arrivals).then((e) => {
        if (e && (given.get(r[1])?.created_at ?? 0) < e.created_at) given.set(r[1], e)
        return e
      })
    // Four bags, one in another, and what each says now.
    const bags = await Promise.all([[6, 0], [7, 1], [5, 2], [8, 1]].map(async ([h, a]) => {
      const has = new Map(all.filter(() => odds(0.5)).map((n) => [n, below(20)]))
      const outer = await bag([...has].map(([n, dx]) => refTo(current.get(n)!, dx)), h, authors[a], clock++)
      return { h, by: authors[a], has, outer }
    }))
    // The screen, filed as the store files it (store/useShards.ts dropStale, addDiscovered; lib/bagVersions.ts).
    const screen = new Map<string, Hidden>()
    const objectOf = (h: Hidden): string => h.ref![1]
    const file = (outer: NostrEvent, items: readonly Hidden[]): void => {
      for (const id of staleFinds(Object.fromEntries(screen), [outer], [], new Set(items.map((h) => h.eventId)))) screen.delete(id)
      for (const h of items) { const had = screen.get(h.eventId); if (!had || h.inner!.created_at > had.inner!.created_at) screen.set(h.eventId, h) }
    }
    const crowdBag = await bag(crowded.map((o) => refTo(o)), 6, crowd)
    const read = async (b: (typeof bags)[number], turn?: Turn): Promise<void> => {
      const id = keyAt(b.h).lookupId
      const of = (h: Hidden): boolean => h.author === b.outer.pubkey && h.lookupId === id && b.has.has(objectOf(h))
      const before = [...screen.values()].filter(of)
      const others = [...screen.values()].filter((h) => h.author !== b.outer.pubkey || h.lookupId !== id).map((h) => h.eventId)
      const items = await open(b.outer, { resolve }, b.h, turn).catch((e: unknown) => { if (e instanceof BagLeftOut) return null; throw e })
      if (items) file(b.outer, items)
      expect(gone).toEqual([])
      for (const other of others) expect(screen.has(other)).toBe(true)
      const now = new Map([...screen.values()].filter(of).map((h) => [objectOf(h), h]))
      for (const h of before) {
        expect(now.has(objectOf(h)), `${h.shard!.name} is still there`).toBe(true)
        expect(now.get(objectOf(h))!.inner!.created_at).toBeGreaterThanOrEqual(h.inner!.created_at)
      }
      const room = placeRoomStats().most.others
      expect(room).toBeLessThanOrEqual(PLACE_CHARS + EDIT_CHARS)
      for (const [n, h] of now) {
        const newest = given.get(n)!
        if (h.inner!.id === newest.id) { answered++; continue }
        // Only a version larger than there is room for waits, and the list says so.
        olderKept++
        expect(sizeOf(newest) - sizeOf(h.inner!)).toBeGreaterThan(PLACE_CHARS - KEPT_BACK - room)
        expect(somethingLeftOut()).toBe(true)
      }
    }
    for (const b of bags.slice(0, 3)) await read(b)
    file(crowdBag, await open(crowdBag, { resolve }))
    expect(placeRoomStats().most.others).toBeGreaterThan(9_000_000)
    for (let step = 0; step < 40; step++) {
      const b = pick(bags)
      if (odds(0.35)) {
        // An object is edited: larger, smaller or alike.
        const was = current.get(pick(all))!
        const by = authors.find((k) => getPublicKey(k) === was.pubkey)!
        current.set(nameOf(was), object(was.tags[0][1], pick([...sizes, 1_100_000]), by, clock++))
      }
      if (odds(0.25)) {
        // The bag's author adds to it and takes from it.
        for (const n of all) if (odds(0.15)) { if (b.has.has(n)) b.has.delete(n); else b.has.set(n, below(20)) }
        b.outer = await bag([...b.has].map(([n, dx]) => refTo(current.get(n)!, dx)), b.h, b.by, clock++)
      }
      // A few steps, within the smallest cube.
      if (odds(0.3)) here.position = { ...at, x: at.x + BigInt(below(8)) }
      await read(b, pick([undefined, { share: 1 }, { share: 4 }, { share: 1, again: true }]))
    }
    // The crowd's bag is taken down: there is room, and all of it stands at its newest.
    heardDeletions([finalizeEvent({ kind: 5, created_at: 200, tags: [['a', `33330:${crowdBag.pubkey}:${keyAt(6).lookupId}`]], content: '' }, crowd)])
    for (const b of bags) await read(b, { share: 1, again: true })
    // One that made room as it was read did so after those before it: the next look sees to them.
    for (const b of bags) await read(b)
    for (const b of bags) {
      const now = [...screen.values()].filter((h) => h.author === b.outer.pubkey && h.lookupId === keyAt(b.h).lookupId)
      expect(new Map(now.map((h) => [objectOf(h), h.inner!.id]))).toEqual(new Map([...b.has.keys()].map((n) => [n, current.get(n)!.id])))
    }
  }, 120_000)

  it('and it met both a newer version that had to wait and many that had not', () => {
    expect(olderKept).toBeGreaterThan(0)
    expect(answered).toBeGreaterThan(1_000)
  })
})

describe('whom you stop following', () => {
  it('has what their bags hold counted with everyone else\'s at once, and it gives way as theirs does', async () => {
    const was = generateSecretKey()
    follows.add(getPublicKey(was))
    const from = relay([...made('early', 30, was), ...made('late', 40)])
    const theirs = await bag(made('early', 30, was).map((o) => refTo(o)), 6, was)
    const had = await open(theirs, from)
    const asked = from.asked.length
    follows.clear()
    expect(recount()).toBe(true)
    expect(recount()).toBe(false)
    expect(from.asked).toHaveLength(asked)
    // Still answered from memory: only whose it counts as changed.
    expect(await open(theirs, from)).toBe(had)
    // A stranger's bag beside it has only what is left of the one allowance.
    const strangers = await bag(made('late', 40).map((o) => refTo(o)))
    expect((await open(strangers, from)).length).toBeLessThan(40)
    expect(gone).toEqual([])
    // And farther than another, it goes, and its room with it.
    here.position = { ...at, x: at.x - 640n }
    const third = generateSecretKey()
    expect(await open(await bag(made('there', 40, third).map((o) => refTo(o)), 6, third), relay(made('there', 40, third)), 6, { share: 1, again: true })).toHaveLength(40)
    expect(gone.map((g) => g.author)).toContain(getPublicKey(was))
  }, 120_000)

  it('leaves what was read as trusted for itself, and what one you still follow holds as well', async () => {
    const [guide, was] = [generateSecretKey(), generateSecretKey()]
    follows.add(getPublicKey(was))
    const shared = made('shared', 10)
    const from = relay([...made('guide', 10, guide), ...shared])
    await open(await bag(made('guide', 10, guide).map((o) => refTo(o)), 6, guide), from, 6, { share: 1, trusted: true })
    await open(await bag(shared.map((o) => refTo(o)), 6, was), from)
    await open(await bag(shared.map((o) => refTo(o)), 6, friend), from)
    const before = placeRoomStats().most
    follows.clear()
    recount()
    const now = placeRoomStats().most
    expect(before.trusted - now.trusted).toBeLessThan(10_000)
    expect(now.others).toBeLessThan(10_000)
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
