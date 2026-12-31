/**
 * chainSkulls.test.ts - the skulls where chains broke, kept on this device (lib/chainSkulls.ts; the owner's D7, ruled
 * 12-25; ideation/TRUST-THEN-VERIFY.md 5a): plain reasons with no codes, a fade over a day, one per broken spawn, kept
 * across a reload until its day is up, the most recent SKULLS_KEPT.
 */
import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { SKULLS_KEPT, SKULL_FADE_MS, addSkull, clearSkulls, closeSkull, openSkull, reloadSkulls, skullShare, skullWhyWords, useChainSkulls, type ChainSkull } from '../chainSkulls'

const T = 1_800_000_000_000
const skull = (n: number, over: Partial<ChainSkull> = {}): ChainSkull => ({
  spawnId: n.toString(16).padStart(64, '0'),
  pubkey: 'ab'.repeat(32),
  position: { x: 1n << 80n, y: BigInt(n), z: 3n },
  plane: 0,
  at: T,
  why: 'step',
  ...over,
})
const kept = (): ChainSkull[] => Object.values(useChainSkulls.getState().skulls)

beforeEach(() => clearSkulls())

describe('why, in plain words', () => {
  it('a fork, a proof, a step: no codes or rule names', () => {
    expect(skullWhyWords('fork')).toBe('Moved from two places at once')
    expect(skullWhyWords('proof')).toBe('A move its proof does not hold')
    expect(skullWhyWords('step')).toBe('A step that does not follow from the one before')
    for (const w of ['fork', 'proof', 'step'] as const) expect(skullWhyWords(w)).not.toMatch(/[A-Z]{2,}|\d|rule|hop|h\d/)
  })
})

describe('it fades over a day', () => {
  it('whole when found, half at twelve hours, gone at a day', () => {
    expect(skullShare(T, T)).toBe(1)
    expect(skullShare(T, T + SKULL_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(skullShare(T, T + SKULL_FADE_MS)).toBe(0)
    expect(skullShare(T, T + SKULL_FADE_MS * 2)).toBe(0)
    expect(SKULL_FADE_MS).toBe(24 * 60 * 60 * 1000)
  })
})

describe('kept', () => {
  it('one per broken spawn: a second for the same spawn leaves the first', () => {
    addSkull(skull(1), T)
    addSkull(skull(1, { at: T + 5_000, why: 'fork' }), T + 5_000)
    addSkull(skull(1, { at: T - 5_000, why: 'proof' }), T + 6_000)
    expect(kept()).toEqual([skull(1)])
  })

  it('across a reload, its place exact, until its day is up', () => {
    addSkull(skull(1), T)
    addSkull(skull(2, { at: T + 1000, why: 'fork', plane: 1 }), T + 1000)
    reloadSkulls(T + 2000)
    expect(kept().sort((a, b) => a.at - b.at)).toEqual([skull(1), skull(2, { at: T + 1000, why: 'fork', plane: 1 })])
    reloadSkulls(T + SKULL_FADE_MS + 500)
    expect(kept()).toEqual([skull(2, { at: T + 1000, why: 'fork', plane: 1 })])
  })

  it('a faded skull is let go when another comes', () => {
    addSkull(skull(1), T)
    addSkull(skull(2, { at: T + SKULL_FADE_MS }), T + SKULL_FADE_MS)
    expect(kept().map((s) => s.spawnId)).toEqual([skull(2).spawnId])
  })

  it('the most recent SKULLS_KEPT', () => {
    for (let i = 0; i <= SKULLS_KEPT; i++) addSkull(skull(i, { at: T + i }), T + i)
    expect(kept()).toHaveLength(SKULLS_KEPT)
    expect(useChainSkulls.getState().skulls[skull(0).spawnId]).toBeUndefined()
    expect(useChainSkulls.getState().skulls[skull(SKULLS_KEPT).spawnId]).toBeDefined()
  })

  it('a stored list that does not read keeps no skulls, and throws nothing', () => {
    localStorage.setItem('onosendai:chain-skulls', '{not json')
    expect(() => reloadSkulls(T)).not.toThrow()
    expect(kept()).toEqual([])
  })

  it('one stored entry that does not read is left out, and the rest are kept', () => {
    addSkull(skull(1), T)
    const list = JSON.parse(localStorage.getItem('onosendai:chain-skulls')!)
    list.unshift({ ...list[0], spawnId: 'bad', position: { x: 'not a number', y: '1', z: '1' } }, { ...list[0], spawnId: 'worse', position: null })
    localStorage.setItem('onosendai:chain-skulls', JSON.stringify(list))
    reloadSkulls(T + 1000)
    expect(kept()).toEqual([skull(1)])
  })

  it('a bad entry in the middle, or one whose place is not text, loses none after it', () => {
    addSkull(skull(1), T)
    addSkull(skull(2, { at: T + 1 }), T + 1)
    const list = JSON.parse(localStorage.getItem('onosendai:chain-skulls')!)
    const bad = [{ ...list[0], spawnId: 'nopos' }, { ...list[0], spawnId: 'num', position: { x: 1, y: 2, z: 3 } }]
    delete bad[0].position
    localStorage.setItem('onosendai:chain-skulls', JSON.stringify([list[0], ...bad, list[1]]))
    reloadSkulls(T + 1000)
    expect(kept().map((k) => k.spawnId).sort()).toEqual([skull(1).spawnId, skull(2).spawnId].sort())
  })

  it('open and close a card by spawn', () => {
    addSkull(skull(1), T)
    openSkull(skull(1).spawnId)
    expect(useChainSkulls.getState().open).toBe(skull(1).spawnId)
    closeSkull()
    expect(useChainSkulls.getState().open).toBeNull()
  })
})
