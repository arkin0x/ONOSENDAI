/**
 * appendLineage.test.ts - a long chain costs a WALK step no more than a short
 * one (2026-12-14, owner: "any size chain with no slowdown"). Arrays made by
 * appending say so where they are made (lib/appendLineage.ts), and what used
 * to be re-read over the whole chain at every step reads only what the step
 * added: the prefix checks (grownFrom, the store's parse), the first break, an
 * open bracket, the games entered and the diet's settled frontier.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { appendOne, growingScan, knownPrefix, noteAppended } from '../appendLineage'
import { buildChain, extendChain, firstBreak, hopTemplate, positionHex, spawnTemplate, type ActionEvent, type NostrEvent } from '../events'
import { grownFrom } from '../unsent'
import { enteredOnChain } from '../games/discovered'
import { settledLead, slimOf } from '../slimEvent'

/** An array whose item reads are counted: what a check of it costs. */
function counted<T>(items: T[]): { arr: T[]; reads: () => number; reset: () => void } {
  let n = 0
  const arr = new Proxy(items, {
    get(t, k, r) {
      if (typeof k === 'string' && /^\d+$/.test(k)) n++
      return Reflect.get(t, k, r)
    },
  })
  return { arr, reads: () => n, reset: () => { n = 0 } }
}

describe('knownPrefix', () => {
  it('knows an array grown by appends, step after step, and the same array', () => {
    const a = [1, 2, 3]
    const b = appendOne(a, 4)
    const c = appendOne(b, 5)
    expect(b).toEqual([1, 2, 3, 4])
    expect(knownPrefix(a, b)).toBe(true)
    expect(knownPrefix(a, c)).toBe(true)
    expect(knownPrefix(b, c)).toBe(true)
    expect(knownPrefix(c, c)).toBe(true)
    expect(knownPrefix(c, b)).toBe(false)
  })

  it('never takes two appends to one array as prefixes of each other', () => {
    const a = [1, 2]
    const b = appendOne(a, 3)
    const c = appendOne(a, 4)
    // The fork starts a line of its own at `a`: b's tie to `a` is then unknown (compared item by item), never wrong.
    expect(knownPrefix(a, c)).toBe(true)
    expect(knownPrefix(b, c)).toBe(false)
    expect(knownPrefix(c, b)).toBe(false)
    // Each line goes on as its own.
    const d = appendOne(c, 5)
    expect(knownPrefix(c, d)).toBe(true)
    expect(knownPrefix(b, d)).toBe(false)
  })

  it('says nothing of arrays nobody noted, and of one changed in length since', () => {
    expect(knownPrefix([1], [1, 2])).toBe(false)
    const a = [1]
    const b = appendOne(a, 2)
    a.push(9)
    expect(knownPrefix(a, b)).toBe(false)
    noteAppended(b, b)
    expect(knownPrefix(b, b)).toBe(true)
  })
})

describe('growingScan', () => {
  it('reads only what an append added, and gives what a whole read gives', () => {
    const sum = growingScan<number, number>(0, (s, x) => s + x)
    const base = counted(Array.from({ length: 5_000 }, (_, i) => i))
    expect(sum(base.arr)).toBe((4_999 * 5_000) / 2)
    const next = appendOne(base.arr, 7)
    base.reset()
    const nextCounted = counted(next)
    // Reading the grown array through a counter would make it a different array: count the base's reads instead.
    expect(sum(next)).toBe((4_999 * 5_000) / 2 + 7)
    expect(base.reads()).toBe(0)
    expect(nextCounted.reads()).toBe(0)
    // Another array of the same items, not noted, is read whole and agrees.
    expect(sum(next.slice())).toBe(sum(next))
  })

  it('reads again an array grown in place, never answering it stale', () => {
    const count = growingScan<number, number>(0, (s) => s + 1)
    const a = [1, 2]
    expect(count(a)).toBe(2)
    a.push(3)
    expect(count(a)).toBe(3)
  })
})

describe('grownFrom', () => {
  it('answers for a step without a pass over the chain', () => {
    const before = counted(Array.from({ length: 10_000 }, (_, i) => ({ id: String(i) }) as unknown as NostrEvent))
    const after = appendOne(before.arr, { id: 'x' } as unknown as NostrEvent)
    before.reset()
    expect(grownFrom(before.arr, after)).toBe(true)
    expect(before.reads()).toBe(0)
  })

  it('still compares, item by item, what nobody noted', () => {
    const a = [{ id: 'a' }, { id: 'b' }] as unknown as NostrEvent[]
    expect(grownFrom(a, [a[0], a[1], { id: 'c' } as unknown as NostrEvent])).toBe(true)
    expect(grownFrom(a, [a[0], { id: 'c' } as unknown as NostrEvent, a[1]])).toBe(false)
  })
})

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k % 2), y: home.y, z: home.z })
const hex = (n: number, seed: number): string => { let s = ''; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) >>> 0; s += x.toString(16).padStart(8, '0') } return s.slice(0, n) }

/** A signed chain: a spawn and `n - 1` hops back and forth, with short openings. */
function chainOf(n: number): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    out.push(finalizeEvent(hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: hex(64, k), mn: hex(16, k), mp: hex(512, k),
    }), sk) as NostrEvent)
  }
  return out
}

/** A chain whose actions count each read of the fields the per-step checks look at. */
function watched(chain: ActionEvent[]): { chain: ActionEvent[]; reads: () => number; reset: () => void } {
  let n = 0
  const out = chain.map((a) => {
    const copy = { ...a }
    for (const key of ['breaks', 'role'] as const) {
      const v = copy[key]
      Object.defineProperty(copy, key, { get: () => { n++; return v }, enumerable: v !== undefined, configurable: true })
    }
    return copy as ActionEvent
  })
  return { chain: out, reads: () => n, reset: () => { n = 0 } }
}

describe('a WALK step on a long chain', () => {
  const events = chainOf(1_200)
  const built = buildChain(events.slice(0, -1))

  it('extends the chain reading only the new action, as buildChain reads it', () => {
    const n = events.length
    const w = watched(buildChain(events.slice(0, n - 2)))
    // The first step after a load reads the chain once.
    const one = extendChain(w.chain, events.slice(0, n - 2), events[n - 2], new Set())!
    expect(one).not.toBeNull()
    w.reset()
    // The next: the new action, and nothing of the 1,198 before it read again.
    const two = extendChain(one, events.slice(0, n - 1), events[n - 1], new Set())!
    expect(two).not.toBeNull()
    expect(firstBreak(two)).toBeNull()
    expect(w.reads()).toBeLessThan(10)
    const whole = buildChain(events)
    const view = (a: unknown): string => JSON.stringify(a, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}` : v))
    expect(two.map((a) => a.id)).toEqual(whole.map((a) => a.id))
    expect(view(two.at(-1))).toBe(view(whole.at(-1)))
    expect(view(two.at(-2))).toBe(view(whole.at(-2)))
  })

  it('reads the games entered only for what a step adds', () => {
    const w = watched(built)
    expect(enteredOnChain(w.chain)).toEqual([])
    const grown = appendOne(w.chain, { ...built[1], id: 'next' })
    w.reset()
    expect(enteredOnChain(grown)).toEqual([])
    expect(w.reads()).toBeLessThan(5)
  })

  it('starts the diet where the settled actions end', () => {
    const slim = events.slice(0, 1_000).map((e) => slimOf(e))
    const tail = events.slice(1_000)
    expect(settledLead(slim)).toBe(1_000)
    const grown = appendOne(slim, tail[0])
    expect(settledLead(grown)).toBe(1_000)
    // A whole action is not settled; its slim copy is, and a chain holding it reads further.
    expect(settledLead([...slim, slimOf(tail[0])])).toBe(1_001)
  })
})
