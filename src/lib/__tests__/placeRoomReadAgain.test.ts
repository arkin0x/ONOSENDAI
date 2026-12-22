/** placeRoomReadAgain.test.ts: bags read again, from relays that hold different versions: the newest stands, and nothing on screen goes (lib/placeRoom.ts). */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { BagLeftOut, type Hidden, type Reference } from '../hidden'
import { heardDeletions } from '../foundCache'
import { EDIT_CHARS, KEPT_BACK, PLACE_CHARS, placeRoomStats, sizeOf, somethingLeftOut, type Turn } from '../placeRoom'
import { staleFinds } from '../bagVersions'
import type { Arrivals } from '../arrivals'
import { freshPlace, at, bag, gone, here, keyAt, made, object, open, refTo, small, stranger } from './placeRoomKit'

freshPlace()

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
