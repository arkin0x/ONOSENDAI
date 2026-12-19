/**
 * codex.test.ts - the CODEX's entries and what a chain proves (lib/codex.ts): nebula tiers stood in, landmarks
 * arrived at, firsts as the earliest action, nothing past the chain's first break, and the pins' field in a kind 0.
 */

import { describe, expect, it } from 'vitest'
import type { ActionEvent } from '../events'
import {
  FAMOUS_BLOCKS, MAX_PINS, NEBULA_ENTRIES, PIN_FIELD, RARE_ENTRIES, blockId, emptyFinds, entryById, findsFit, kAtHex,
  landfallsOf, nebulaId, nebulaOfK, pinListOf, pinsOf, readFinds, togglePinIn, withPins,
} from '../codex'
import { RARE_TIERS } from '../sfxFiles'
import { NEBULA_TIERS, nebulaTier } from '../../scene/nebulaPuffs'

/** A coordinate (hex) standing for a place with terrain K `k` in these tests (kOf below reads it back). */
const at = (k: number, n = 0): string => (k.toString(16).padStart(2, '0') + n.toString(16).padStart(6, '0')).padEnd(64, '0')
const kOf = (hex: string): number => parseInt(hex.slice(0, 2), 16)

let seq = 0
/** One action of a chain, as buildChain gives it: only what readFinds reads. */
function act(o: Partial<ActionEvent> & { coordHex: string; createdAt: number }): ActionEvent {
  seq++
  return { id: `id${seq}`, pubkey: 'me', type: 'hop', name: 'hop', role: 'base', plane: 0, position: { x: 0n, y: 0n, z: 0n }, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '', ...o } as ActionEvent
}

describe('the entries', () => {
  it('GROUND: eight nebula tiers (blue then red, faint haze to core, as #1276 rules them) and the rare band, Glowcore to Genesis shard', () => {
    expect(NEBULA_ENTRIES.map((e) => e.id)).toEqual(['blue', 'red'].flatMap((s) => [1, 2, 3, 4].map((t) => `nebula:${s}:${t}`)))
    expect(NEBULA_ENTRIES.map((e) => e.name)).toEqual([
      'Light blue haze', 'Blue nebula', 'Deep blue nebula', 'Blue nebula core',
      'Light red haze', 'Red nebula', 'Deep red nebula', 'Red nebula core',
    ])
    expect(RARE_ENTRIES.map((e) => e.name)).toEqual(RARE_TIERS.map((t) => t.name))
    expect(RARE_ENTRIES[0]!.name).toBe('Glowcore')
    expect(RARE_ENTRIES.at(-1)!.name).toBe('Genesis shard')
  })

  it('LANDMARKS: genesis, block 101, the four halvings, the Cyber City and the Hearthlight Christmas Village, by height', () => {
    expect(FAMOUS_BLOCKS.map((e) => [e.height, e.name])).toEqual([
      [0, 'Genesis block'], [101, 'Block 101'], [210_000, 'First halving'], [420_000, 'Second halving'], [500_000, 'Cyber City'], [525_100, 'Hearthlight Christmas Village'], [630_000, 'Third halving'], [840_000, 'Fourth halving'],
    ])
  })

  it('a nebula tier from K matches the scene\'s own (scene/nebulaPuffs.ts) at every K', () => {
    for (let k = 0; k <= 16; k++) {
      const n = nebulaOfK(k)
      expect(n?.tier ?? 0, `K ${k}`).toBe(nebulaTier(k))
      if (n) expect(n.side).toBe(k < 8 ? 'blue' : 'red')
    }
    for (const t of NEBULA_TIERS) {
      expect(nebulaOfK(t.blue)).toEqual({ side: 'blue', tier: t.tier })
      expect(nebulaOfK(t.red)).toEqual({ side: 'red', tier: t.tier })
    }
    expect(nebulaOfK(-1)).toBeNull()
    expect(nebulaOfK(17)).toBeNull()
  })

  it('the K read for a place is the protocol\'s terrain K (0 to 16)', () => {
    const k = kAtHex('0'.repeat(63) + '0')
    expect(k).not.toBeNull()
    expect(k!).toBeGreaterThanOrEqual(0)
    expect(k!).toBeLessThanOrEqual(16)
    expect(kAtHex('nope')).toBeNull()
  })
})

describe('what a chain proves (firsts derived, no claim event)', () => {
  it('a nebula tier is found by standing in it; its first is the earliest action that stood there', () => {
    const chain = [
      act({ type: 'spawn', coordHex: at(8), createdAt: 100 }),
      act({ coordHex: at(3), createdAt: 200 }),
      act({ coordHex: at(14, 1), createdAt: 300 }),
      act({ coordHex: at(3, 2), createdAt: 400 }),
      act({ coordHex: at(16), createdAt: 500 }),
    ]
    const f = readFinds(emptyFinds(), chain, 0, chain.length, kOf)
    expect(f.firsts).toEqual({ [nebulaId('blue', 1)]: 200, [nebulaId('red', 2)]: 300, [nebulaId('red', 4)]: 500 })
    expect(f.count).toBe(5)
    expect(f.lastId).toBe(chain[4]!.id)
  })

  it('a landmark is found by a hyperjump arriving there; a landfall is an arrival in dataspace, a port one in ideaspace', () => {
    const chain = [
      act({ type: 'spawn', coordHex: at(8), createdAt: 10 }),
      act({ type: 'enter-hyperspace', coordHex: at(8), createdAt: 20 }),
      act({ type: 'hyperjump', toHeight: 500_000, fromHeight: 1, coordHex: at(8, 5), createdAt: 30, plane: 1 }),
      act({ type: 'hyperjump', toHeight: 873_402, fromHeight: 500_000, coordHex: at(8, 6), createdAt: 40, plane: 0 }),
      act({ type: 'hyperjump', toHeight: 3, fromHeight: 873_402, coordHex: at(8, 7), createdAt: 50, plane: 1 }),
      act({ type: 'hyperjump', toHeight: 873_402, fromHeight: 3, coordHex: at(8, 6), createdAt: 60, plane: 0 }),
    ]
    const f = readFinds(emptyFinds(), chain, 0, chain.length, kOf)
    expect(f.firsts[blockId(500_000)]).toBe(30)
    expect(f.firsts[blockId(873_402)]).toBe(40)
    expect(landfallsOf(f)).toEqual([{ height: 873_402, first: 40, landfall: true, coordHex: at(8, 6) }])
    // A port is no landfall; a famous block has its own entry, not a landfall's.
    expect(landfallsOf(f).map((a) => a.height)).not.toContain(3)
  })

  it('a block reached in ideaspace first and later as a landfall is a landfall, at the landfall\'s place, from the first visit', () => {
    const chain = [
      act({ type: 'spawn', coordHex: at(8), createdAt: 10 }),
      act({ type: 'hyperjump', toHeight: 700_001, fromHeight: 1, coordHex: at(8, 9), createdAt: 20, plane: 1 }),
      act({ type: 'hyperjump', toHeight: 2, fromHeight: 700_001, coordHex: at(8, 3), createdAt: 30, plane: 1 }),
      act({ type: 'hyperjump', toHeight: 700_001, fromHeight: 2, coordHex: at(8, 4), createdAt: 40, plane: 0 }),
    ]
    const whole = readFinds(emptyFinds(), chain, 0, chain.length, kOf)
    expect(landfallsOf(whole)).toEqual([{ height: 700_001, first: 20, landfall: true, coordHex: at(8, 4) }])
    // Read a step at a time, the same.
    let f = emptyFinds()
    for (let i = 0; i < chain.length; i++) f = readFinds(f, chain, i, i + 1, kOf)
    expect(landfallsOf(f)).toEqual(landfallsOf(whole))
  })

  it('nothing from the chain\'s first break on counts, and nothing more is read', () => {
    const chain = [
      act({ type: 'spawn', coordHex: at(8), createdAt: 1 }),
      act({ coordHex: at(2), createdAt: 2 }),
      act({ coordHex: at(0), createdAt: 3, breaks: 'proof does not verify' }),
      act({ coordHex: at(15), createdAt: 4 }),
    ]
    const f = readFinds(emptyFinds(), chain, 0, chain.length, kOf)
    expect(Object.keys(f.firsts)).toEqual([nebulaId('blue', 2)])
    expect(f.stopped).toBe(true)
    expect(readFinds(f, chain, f.count, chain.length, kOf)).toEqual(f)
  })

  it('read a slice at a time, the finds are the same as read at once; a chain grown is read from where it was left', () => {
    const chain = Array.from({ length: 30 }, (_, i) => act({ coordHex: at(i % 17, i), createdAt: 1000 + i }))
    const whole = readFinds(emptyFinds(), chain, 0, chain.length, kOf)
    let sliced = emptyFinds()
    while (sliced.count < chain.length) sliced = readFinds(sliced, chain, sliced.count, sliced.count + 7, kOf)
    expect(sliced).toEqual(whole)
    expect(findsFit(sliced, [...chain, act({ coordHex: at(1), createdAt: 9 })])).toBe(true)
    // A chain that changed under it (a take-back) is not the one read.
    expect(findsFit(sliced, chain.slice(0, 20))).toBe(false)
    expect(findsFit(sliced, [...chain.slice(0, 29), act({ coordHex: at(1), createdAt: 9 })])).toBe(false)
  })

  it('each place is asked its K once per read', () => {
    let asked = 0
    const chain = Array.from({ length: 12 }, (_, i) => act({ coordHex: at(3, i % 2), createdAt: i }))
    readFinds(emptyFinds(), chain, 0, chain.length, (h) => { asked++; return kOf(h) })
    expect(asked).toBe(2)
  })
})

describe('pins in a kind 0', () => {
  it('reads known ids only, each once, at most MAX_PINS', () => {
    expect(pinsOf({ [PIN_FIELD]: ['rare:197', 'nebula:red:4', 'rare:197', 'block:500000', 'nope', 7, 'rare:5', 'nebula:green:1'] })).toEqual(['rare:197', 'nebula:red:4', 'block:500000'])
    expect(pinsOf({ [PIN_FIELD]: Array.from({ length: 30 }, (_, i) => `block:${i}`) })).toHaveLength(MAX_PINS)
    expect(pinsOf(null)).toEqual([])
    expect(pinsOf({ [PIN_FIELD]: 'rare:197' })).toEqual([])
  })

  it('the list written back is the list as it was: every entry, anything, repeats and past MAX_PINS; a pin adds one id, an unpin takes every copy of one', () => {
    const raw = ['sprite:fox', 'rare:197', 'sprite:fox', 7, null, { a: 1 }, 'Seed Oak!', 'rare:197']
    expect(pinListOf({ [PIN_FIELD]: raw })).toEqual(raw)
    const long = Array.from({ length: 30 }, (_, i) => `later:${i}`)
    expect(pinListOf({ [PIN_FIELD]: long })).toEqual(long)
    expect(pinListOf(null)).toEqual([])
    expect(pinListOf({})).toEqual([])
    expect(pinListOf({ [PIN_FIELD]: 'rare:197' })).toBeNull()
    expect(pinListOf({ [PIN_FIELD]: null })).toBeNull()
    expect(togglePinIn(raw, 'rare:197')).toEqual(['sprite:fox', 'sprite:fox', 7, null, { a: 1 }, 'Seed Oak!'])
    expect(togglePinIn(raw, 'rare:42')).toEqual([...raw, 'rare:42'])
    expect(togglePinIn(long, 'later:3')).toHaveLength(29)
  })

  it('writes only its own field: every other field kept, the field gone when nothing is pinned', () => {
    const profile = { name: 'arkinox', about: 'cyberspace', lud16: 'a@b.c', bot: false }
    expect(withPins(profile, ['rare:197'])).toEqual({ ...profile, [PIN_FIELD]: ['rare:197'] })
    expect(withPins({ ...profile, [PIN_FIELD]: ['rare:197'] }, [])).toEqual(profile)
  })

  it('every entry a pin can name is found again by its id', () => {
    for (const e of [...NEBULA_ENTRIES, ...RARE_ENTRIES, ...FAMOUS_BLOCKS]) expect(entryById(e.id)).toEqual(e)
    expect(entryById('block:873402')).toEqual({ kind: 'landfall', id: 'block:873402', name: 'Block 873,402', height: 873_402 })
    expect(entryById('rare:1')).toBeNull()
  })
})
