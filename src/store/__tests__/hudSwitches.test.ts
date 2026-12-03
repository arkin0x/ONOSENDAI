/**
 * hudSwitches.test.ts - Settings > Interface > People pointers and No HUD
 * (store/hudSwitches.ts; owner, 2026-12-03): People pointers on and No HUD
 * off by default, each kept per identity under its own pubkey in IndexedDB
 * (kvStore's moved prefixes), another identity's choice its own, a switch
 * deleting nothing, and a choice that cannot be stored kept for the page.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_HUD_PREFIX, PEOPLE_POINTERS_PREFIX, XOR_BITS_PREFIX, noHud, peoplePointers, xorBits } from '../hudSwitches'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { useCyberspace } from '../useCyberspace'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const ALICE = 'a'.repeat(64)
const BOB = 'b'.repeat(64)
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })

const SWITCHES = [
  { name: 'People pointers', sw: peoplePointers, prefix: PEOPLE_POINTERS_PREFIX, byDefault: true },
  { name: 'No HUD', sw: noHud, prefix: NO_HUD_PREFIX, byDefault: false },
  // Off for everyone, those who used it before included: a key of its own, no older record read as it (owner, 2026-12-03).
  { name: 'XOR BITS', sw: xorBits, prefix: XOR_BITS_PREFIX, byDefault: false },
]

const clear = (): void => {
  for (const { sw, prefix } of SWITCHES) {
    localStorage.removeItem(prefix + ALICE)
    localStorage.removeItem(prefix + BOB)
    sw.forget()
  }
}

let before: { pubkey: string; npub: string }
beforeEach(() => {
  before = useCyberspace.getState().identity
  clear()
  asWho(ALICE)
})
afterEach(() => {
  useCyberspace.setState({ identity: before })
  clear()
})

describe.each(SWITCHES)('$name, kept per identity', ({ sw, prefix, byDefault }) => {
  it('starts at its default with no choice made, and its record is one IndexedDB keeps', () => {
    expect(sw.on()).toBe(byDefault)
    expect(movesToKv(prefix + ALICE)).toBe(true)
  })

  it('a choice stays across a reload, kept under the identity\'s own pubkey, either way', () => {
    sw.set(!byDefault)
    expect(kvGet(prefix + ALICE)).toBe(byDefault ? '0' : '1')
    sw.forget()
    expect(sw.on()).toBe(!byDefault)
    sw.set(byDefault)
    expect(kvGet(prefix + ALICE)).toBe(byDefault ? '1' : '0')
    sw.forget()
    expect(sw.on()).toBe(byDefault)
  })

  it('another identity has its own choice, and switching between them deletes neither', () => {
    sw.set(!byDefault)
    asWho(BOB)
    expect(sw.on()).toBe(byDefault)
    asWho(ALICE)
    expect(sw.on()).toBe(!byDefault)
    expect(kvGet(prefix + BOB)).toBeNull()
  })

  it('anything but 1 or 0 in the record is the default', () => {
    for (const v of ['', 'true', 'on', 'off']) {
      localStorage.setItem(prefix + ALICE, v)
      expect(sw.on(), v).toBe(byDefault)
    }
  })
})

describe('the two switches', () => {
  it('are separate records: flipping one leaves the other as it was', () => {
    noHud.set(true)
    expect(peoplePointers.on()).toBe(true)
    expect(kvGet(PEOPLE_POINTERS_PREFIX + ALICE)).toBeNull()
    peoplePointers.set(false)
    expect(noHud.on()).toBe(true)
  })
})
