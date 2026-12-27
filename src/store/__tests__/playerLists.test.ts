/**
 * playerLists.test.ts - lists with no times of their own in the player record (store/playerLists.ts): a starred place
 * renamed or taken off on one device is renamed or taken off on the other, a removal sticks against an older copy, a
 * list not read yet is never taken for removals, respawns add up across devices, and the tutorial's end follows the
 * player without touching a run under way. Two devices are two ledgers; nothing here reaches a network.
 */

import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { mergeSelf, type SelfRecord } from '../../lib/selfRecord'
import { readProgress, writeProgress } from '../../tutorial/gate'
import { loadRespawns, setRespawns } from '../useCyberspace'
import { listPart, restPart, type PlayerPart } from '../playerLists'
import { forgetHeldLedgers, noteAdded, noteRemoved } from '../listLedger'

interface Place { id: string; name: string; at: number }

let clock = 1_000_000
const me = 'a'.repeat(64)

/** A device's list, with a ledger of its own (and, with `cap`, a list that shows at most that many). */
function device(name: string, cap?: number) {
  const d = { name, cap, list: [] as Place[] | null, part: null as unknown as PlayerPart }
  d.part = listPart<Place>({
    section: 'sp',
    name,
    items: () => d.list,
    key: (p) => p.id,
    born: (p) => p.at,
    valid: (v) => v as Place,
    apply: (_me, items) => { d.list = cap ? items.slice(0, cap) : items },
    cap,
  }, () => clock)
  return d
}
type Dev = ReturnType<typeof device>

/** The player takes `id` off `d`'s list, as the list's store does: the removal noted at once. */
function drop(d: Dev, id: string): void {
  clock += 1
  d.list = d.list!.filter((p) => p.id !== id)
  noteRemoved(d.name, me, id, clock)
}
/** The player stars a place on `d`, as the store does: at the top, the oldest falling off a full list. */
function star(d: Dev, id: string, name = ''): Place {
  clock += 1
  const p: Place = { id, name, at: clock }
  const next = [p, ...d.list!.filter((x) => x.id !== id)]
  d.list = d.cap ? next.slice(0, d.cap) : next
  noteAdded(d.name, me, id, p, clock)
  return p
}
const entry = (r: SelfRecord, id: string) => (r.sp as Record<string, { m?: unknown; x?: number }>)[id]

/** What `d` would write. */
const out = (d: Dev): SelfRecord => { const r: SelfRecord = {}; d.part.local(me, r); return r }
/** `d` reads what the relay holds. */
const read = (d: Dev, relay: SelfRecord): void => d.part.adopt(me, relay)
const rules = (d: Dev) => d.part.rules
const ids = (d: Dev): string[] => (d.list ?? []).map((p) => `${p.id}:${p.name}`).sort()

beforeEach(() => { localStorage.clear(); forgetHeldLedgers(); clock = 1_000_000 })

describe('a list with no times of its own', () => {
  it('a place starred, renamed and taken off on one device does the same on the other; the removal sticks', () => {
    const a = device('A')
    const b = device('B')
    b.list = []
    a.list = [{ id: 'p1', name: 'home', at: 900_000 }, { id: 'p2', name: 'cave', at: 950_000 }]
    let relay = out(a)
    read(b, relay)
    expect(ids(b)).toEqual(['p1:home', 'p2:cave'])
    // Renamed on B.
    clock += 1000
    b.list = b.list!.map((p) => (p.id === 'p1' ? { ...p, name: 'base' } : p))
    relay = mergeSelf(rules(b), relay, out(b))
    read(a, relay)
    expect(ids(a)).toEqual(['p1:base', 'p2:cave'])
    // Taken off on A; B still holds it and writes its older copy: it stays off.
    clock += 1000
    drop(a, 'p2')
    const fromA = out(a)
    relay = mergeSelf(rules(a), mergeSelf(rules(a), relay, out(b)), fromA)
    read(b, relay)
    read(a, relay)
    expect(ids(a)).toEqual(['p1:base'])
    expect(ids(b)).toEqual(['p1:base'])
    // Starred again later, it is back on both.
    clock += 1000
    star(a, 'p2', 'cave')
    relay = mergeSelf(rules(a), relay, out(a))
    read(b, relay)
    expect(ids(b)).toEqual(['p1:base', 'p2:cave'])
  })

  it('two devices that each added offline both keep everything', () => {
    const a = device('A')
    const b = device('B')
    a.list = [{ id: 'p1', name: 'x', at: 1 }]
    b.list = [{ id: 'p2', name: 'y', at: 2 }]
    const relay = mergeSelf(rules(a), out(a), out(b))
    read(a, relay)
    read(b, relay)
    expect(ids(a)).toEqual(['p1:x', 'p2:y'])
    expect(ids(b)).toEqual(['p1:x', 'p2:y'])
  })

  it('a list not read yet is never taken for removals, and takes nothing in until it is read', () => {
    const a = device('A')
    a.list = [{ id: 'p1', name: 'x', at: 1 }]
    out(a)
    // A reload: the list is not read yet.
    a.list = null
    const r = out(a)
    expect((r.sp as Record<string, { m?: unknown; x?: number }>).p1.m).toBeDefined()
    expect((r.sp as Record<string, { x?: number }>).p1.x).toBeUndefined()
    read(a, { sp: { p9: { m: { at: 5, v: { id: 'p9', name: 'z', at: 5 } } } } })
    expect(a.list).toBeNull()
  })
})

describe('a list with a cap', () => {
  it('places that fall off a full list are not taken off anywhere, and come back when there is room', () => {
    const a = device('A', 3)
    const b = device('B', 3)
    a.list = [{ id: 'a2', name: '', at: 20 }, { id: 'a1', name: '', at: 10 }]
    b.list = [{ id: 'b2', name: '', at: 25 }, { id: 'b1', name: '', at: 15 }]
    let relay = mergeSelf(rules(a), out(a), out(b))
    read(a, relay)
    read(b, relay)
    relay = mergeSelf(rules(a), relay, mergeSelf(rules(a), out(a), out(b)))
    read(a, relay)
    expect(ids(a)).toEqual(['a2:', 'b1:', 'b2:'])
    expect(entry(relay, 'a1').x).toBeUndefined()
    expect(entry(relay, 'a1').m).toBeDefined()
    // One taken off for real is; the one the cap cut comes back into the room it leaves at the next sync.
    drop(a, 'b1')
    relay = mergeSelf(rules(a), relay, out(a))
    expect(entry(relay, 'b1').x).toBeDefined()
    expect(entry(relay, 'a1').x).toBeUndefined()
    read(a, relay)
    expect(ids(a)).toEqual(['a1:', 'a2:', 'b2:'])
  })

  it('a star on a full list: the oldest falls off this list, and is taken off nowhere', () => {
    const a = device('A', 3)
    const b = device('B')
    a.list = [{ id: 'p3', name: '', at: 30 }, { id: 'p2', name: '', at: 20 }, { id: 'p1', name: '', at: 10 }]
    let relay = out(a)
    read(b, relay)
    star(a, 'p4')
    expect(ids(a)).toEqual(['p2:', 'p3:', 'p4:'])
    relay = mergeSelf(rules(a), relay, out(a))
    expect(entry(relay, 'p1').x).toBeUndefined()
    read(b, relay)
    expect(ids(b)).toEqual(['p1:', 'p2:', 'p3:', 'p4:'])
  })

  // The review's timings: a place taken off a full list must stay off, in every order.
  it('the oldest taken off a full list, then a star within the same moment, before the record is made: it stays off', () => {
    const a = device('A', 3)
    const b = device('B', 3)
    a.list = [{ id: 'p3', name: '', at: 30 }, { id: 'p2', name: '', at: 20 }, { id: 'p1', name: '', at: 10 }]
    let relay = out(a)
    read(b, relay)
    drop(a, 'p1')
    star(a, 'p4')
    // B still holds p1 and writes it; A's record comes after.
    relay = mergeSelf(rules(a), mergeSelf(rules(a), relay, out(b)), out(a))
    expect(entry(relay, 'p1').m).toBeUndefined()
    read(a, relay)
    read(b, relay)
    expect(ids(a)).toEqual(['p2:', 'p3:', 'p4:'])
    expect(ids(b)).toEqual(['p2:', 'p3:', 'p4:'])
    // Room on the list again: p1 does not come back.
    drop(a, 'p4')
    relay = mergeSelf(rules(a), relay, out(a))
    read(a, relay)
    read(b, relay)
    expect(ids(a)).toEqual(['p2:', 'p3:'])
    expect(ids(b)).toEqual(['p2:', 'p3:'])
  })

  it('places taken off while the record is not being made at all (LOCAL, the tutorial, offline) stay off when it is', () => {
    const a = device('A', 3)
    const b = device('B')
    a.list = [{ id: 'p3', name: '', at: 30 }, { id: 'p2', name: '', at: 20 }, { id: 'p1', name: '', at: 10 }]
    let relay = out(a)
    read(b, relay)
    // A long while with no sync: removals, stars, more removals.
    drop(a, 'p1')
    star(a, 'p4')
    drop(a, 'p3')
    star(a, 'p5')
    clock += 3_600_000
    relay = mergeSelf(rules(a), mergeSelf(rules(a), relay, out(b)), out(a))
    read(a, relay)
    read(b, relay)
    expect(ids(a)).toEqual(['p2:', 'p4:', 'p5:'])
    expect(ids(b)).toEqual(['p2:', 'p4:', 'p5:'])
  })

  it('another tab still showing a place taken off does not bring it back; UNDO does', () => {
    const a = device('A')
    a.list = [{ id: 'p2', name: '', at: 20 }, { id: 'p1', name: '', at: 10 }]
    let relay = out(a)
    drop(a, 'p1')
    // A stale copy of the list, as another tab had it.
    a.list = [{ id: 'p2', name: '', at: 20 }, { id: 'p1', name: '', at: 10 }]
    relay = mergeSelf(rules(a), relay, out(a))
    expect(entry(relay, 'p1').m).toBeUndefined()
    read(a, relay)
    expect(ids(a)).toEqual(['p2:'])
    // UNDO puts the very same place back, and it stands.
    clock += 1
    a.list = [...a.list!, { id: 'p1', name: '', at: 10 }]
    noteAdded('A', me, 'p1', { id: 'p1', name: '', at: 10 }, clock)
    relay = mergeSelf(rules(a), relay, out(a))
    expect(entry(relay, 'p1').m).toBeDefined()
  })

  it('an entry added since the record was last made is not lost when the relay\'s copy comes in', () => {
    const a = device('A')
    a.list = [{ id: 'p1', name: 'x', at: 1 }]
    out(a)
    a.list = [...a.list, { id: 'p2', name: 'y', at: 2 }]
    read(a, { sp: { p3: { m: { at: 5, v: { id: 'p3', name: 'z', at: 5 } } } } })
    expect(ids(a)).toEqual(['p1:x', 'p2:y', 'p3:z'])
  })
})

describe('the rest of the player record', () => {
  it('respawns: each device\'s own count, shown added up on both', () => {
    // Device A respawned twice, device B once.
    localStorage.setItem('onosendai:player-device', 'a'.repeat(16))
    setRespawns(me, 2)
    const fromA: SelfRecord = {}
    restPart.local(me, fromA)
    const keptA = new Map(Object.entries({ ...localStorage }))
    localStorage.clear()
    localStorage.setItem('onosendai:player-device', 'b'.repeat(16))
    setRespawns(me, 1)
    const fromB: SelfRecord = {}
    restPart.local(me, fromB)
    const relay = mergeSelf(restPart.rules, fromA, fromB)
    restPart.adopt(me, relay)
    expect(loadRespawns(me)).toBe(3)
    // Read again: still 3, not counted twice.
    restPart.adopt(me, relay)
    expect(loadRespawns(me)).toBe(3)
    // B makes its record again: it sends its own 1, not the 3 shown. One more respawn here: 2 of its own, 4 shown.
    const again: SelfRecord = {}
    restPart.local(me, again)
    expect(again.rs).toEqual({ ['b'.repeat(16)]: 1 })
    setRespawns(me, 4)
    const more: SelfRecord = {}
    restPart.local(me, more)
    expect(more.rs).toEqual({ ['b'.repeat(16)]: 2 })
    restPart.adopt(me, mergeSelf(restPart.rules, relay, more))
    expect(loadRespawns(me)).toBe(4)
    void keptA
  })

  it('respawns: when the other devices\' share cannot be kept, the count is left as it was (never counted twice)', () => {
    localStorage.setItem('onosendai:player-device', 'c'.repeat(16))
    setRespawns(me, 1)
    const set = localStorage.setItem.bind(localStorage)
    localStorage.setItem = (k: string, v: string) => { if (k.startsWith('onosendai:respawns-others:')) throw new Error('full'); set(k, v) }
    try {
      restPart.adopt(me, { rs: { ['d'.repeat(16)]: 5, ['c'.repeat(16)]: 1 } })
      expect(loadRespawns(me)).toBe(1)
      const r: SelfRecord = {}
      restPart.local(me, r)
      expect(r.rs).toEqual({ ['c'.repeat(16)]: 1 })
    } finally { localStorage.setItem = set }
  })

  it('the tutorial\'s end: taken in where there is none, never made worse, and a finished run beats a skip', () => {
    restPart.adopt(me, { tu: { end: { step: 'welcome', ended: 'skipped' } } })
    expect(readProgress(me)?.ended).toBe('skipped')
    restPart.adopt(me, { tu: { end: { step: 'last', ended: 'finished' } } })
    expect(readProgress(me)).toMatchObject({ step: 'last', ended: 'finished' })
    restPart.adopt(me, { tu: { end: { step: 'welcome', ended: 'skipped', declined: true } } })
    expect(readProgress(me)).toMatchObject({ step: 'last', ended: 'finished' })
    writeProgress(me, null)
  })

  it('games found and NOTIFICATIONS read come over; nothing goes backwards', () => {
    const g = 'b'.repeat(64)
    restPart.adopt(me, { gf: { [g]: 0 }, ns: { upTo: 500 } })
    const r: SelfRecord = {}
    restPart.local(me, r)
    expect(r.gf).toEqual({ [g]: 0 })
    expect(r.ns).toEqual({ upTo: 500 })
    restPart.adopt(me, { ns: { upTo: 400 } })
    const r2: SelfRecord = {}
    restPart.local(me, r2)
    expect(r2.ns).toEqual({ upTo: 500 })
  })
})
