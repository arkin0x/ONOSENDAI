/**
 * hudSwitches.test.ts - Settings > Interface > No HUD and XOR BITS
 * (store/hudSwitches.ts; owner, 2026-12-03): both off by default; Chunk
 * outlines and Chunk walls up close (owner, item #49): both on by default; each kept per identity under its own pubkey in IndexedDB
 * (kvStore's moved prefixes), another identity's choice its own, a switch
 * deleting nothing, and a choice that cannot be stored kept for the page.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CHUNK_OUTLINES_PREFIX, CHUNK_WALLS_PREFIX, NO_HUD_PREFIX, XOR_BITS_PREFIX, chunkOutlines, chunkWalls, noHud, xorBits } from '../hudSwitches'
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
  { name: 'No HUD', sw: noHud, prefix: NO_HUD_PREFIX, byDefault: false },
  // Off for everyone, those who used it before included: a key of its own, no older record read as it (owner, 2026-12-03).
  { name: 'XOR BITS', sw: xorBits, prefix: XOR_BITS_PREFIX, byDefault: false },
  // On for everyone until they turn one off, so nothing changes on its own (owner, item #49, 2026-12-10).
  { name: 'Chunk outlines', sw: chunkOutlines, prefix: CHUNK_OUTLINES_PREFIX, byDefault: true },
  { name: 'Chunk walls up close', sw: chunkWalls, prefix: CHUNK_WALLS_PREFIX, byDefault: true },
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

describe('the switches together', () => {
  it('are separate records: flipping one leaves the other as it was', () => {
    noHud.set(true)
    expect(xorBits.on()).toBe(false)
    expect(kvGet(XOR_BITS_PREFIX + ALICE)).toBeNull()
    xorBits.set(true)
    expect(noHud.on()).toBe(true)
  })

  it('the chunk switches are separate records too: turning outlines off leaves the walls on', () => {
    chunkOutlines.set(false)
    expect(chunkWalls.on()).toBe(true)
    expect(kvGet(CHUNK_WALLS_PREFIX + ALICE)).toBeNull()
    chunkWalls.set(false)
    expect(chunkOutlines.on()).toBe(false)
    chunkOutlines.set(true)
    expect(chunkWalls.on()).toBe(false)
  })
})
