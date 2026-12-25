/** placeRoomGivesWay.test.ts: what is held gives way to something nearer, and only what is far and out of sight (lib/placeRoom.ts). */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { toPayload } from 'sno-core/shards'
import { regionKeyAt } from '../shardCrypto'
import { BagLeftOut, bagTemplate, entryKey, messageInnerTemplate, referenceTo, type Hidden, type Reference } from '../hidden'
import { forgetOpened, unbagRemembered } from '../foundCache'
import { PLACE_CHARS, backInSight, placeRoomStats, recount, setRoomHost, somethingLeftOut, triedAgain, wantsAgain } from '../placeRoom'
import { gaveWay } from '../bagVersions'
import { reachOfFind } from '../findReach'
import { freshPlace, at, bag, follows, friend, gone, here, keyAt, made, me, names, object, open, originAt, plane, refTo, relay, small, stranger, view } from './placeRoomKit'

freshPlace()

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
    setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => view.sight, letGo: (g) => { gone.push(...g) }, saved: (author) => (author === getPublicKey(stranger) ? saved : undefined) })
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
    setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => view.sight, letGo: (g) => { gone.push(...g) }, saved: (author) => (author === getPublicKey(stranger) ? saved : undefined) })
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
    view.sight = 5_000
    const there = await bag(made('there', 80, third).map((o) => refHere(o)), 6, third)
    const few = (await open(there, from)).length
    expect(gone).toEqual([])
    expect(somethingLeftOut()).toBe(true)
    // Between the two: only the farther one is out of sight.
    view.sight = 750
    const more = (await open(there, from, 6, { share: 1, again: true })).length
    expect(gone.map((g) => g.author)).toEqual([getPublicKey(stranger)])
    expect(more).toBeGreaterThan(few)
    // On foot.
    view.sight = 384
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
    view.sight = 384
    await open(await bag(made('there', 20, third).map((o) => refHere(o)), 6, third), from)
    expect(gone.length).toBeGreaterThan(0)
    // Out of sight: nothing is missing here.
    expect(backInSight()).toEqual([])
    // The view reaches both, and there is room for one of the two.
    view.sight = 5_000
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
      setRoomHost({ me: () => getPublicKey(me), trusts: () => false, at: () => here, sight: () => view.sight, letGo: (g) => {
        for (const [id, h] of screen) {
          if (!gaveWay(h, g)) continue
          const [dx, dy, dz] = (['x', 'y', 'z'] as const).map((k) => Number(h.at[k] - here.position[k]))
          expect(Math.hypot(dx, dy, dz) - reachOfFind(h).far).toBeGreaterThanOrEqual(Math.max(256, view.sight))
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
        view.sight = [0, 384, 384, 768, 1_600][below(5)]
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
