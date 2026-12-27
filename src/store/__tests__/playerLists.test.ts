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

interface Place { id: string; name: string; at: number }

let clock = 1_000_000
const me = 'a'.repeat(64)

/** A device's list, with a ledger of its own. */
function device(name: string) {
  const d = { list: [] as Place[] | null, part: null as unknown as PlayerPart }
  d.part = listPart<Place>({
    section: 'sp',
    name,
    items: () => d.list,
    key: (p) => p.id,
    born: (p) => p.at,
    valid: (v) => v as Place,
    apply: (_me, items) => { d.list = items },
  }, () => clock)
  return d
}
type Dev = ReturnType<typeof device>

/** What `d` would write. */
const out = (d: Dev): SelfRecord => { const r: SelfRecord = {}; d.part.local(me, r); return r }
/** `d` reads what the relay holds. */
const read = (d: Dev, relay: SelfRecord): void => d.part.adopt(me, relay)
const rules = (d: Dev) => d.part.rules
const ids = (d: Dev): string[] => (d.list ?? []).map((p) => `${p.id}:${p.name}`).sort()

beforeEach(() => { localStorage.clear(); clock = 1_000_000 })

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
    a.list = a.list!.filter((p) => p.id !== 'p2')
    const fromA = out(a)
    relay = mergeSelf(rules(a), mergeSelf(rules(a), relay, out(b)), fromA)
    read(b, relay)
    read(a, relay)
    expect(ids(a)).toEqual(['p1:base'])
    expect(ids(b)).toEqual(['p1:base'])
    // Starred again later, it is back on both.
    clock += 1000
    a.list = [...a.list!, { id: 'p2', name: 'cave', at: clock }]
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
    void keptA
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
