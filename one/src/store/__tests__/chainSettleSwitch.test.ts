/**
 * chainSettleSwitch.test.ts - Settings > Chain settling (store/chainSettleSwitch.ts;
 * owner, 2026-12-02): off by default for everyone, kept per identity under its
 * own pubkey in IndexedDB (kvStore's moved prefixes), another identity's
 * choice its own, a switch deleting nothing, and a choice that cannot be
 * stored kept for the page's life.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CHAIN_SETTLE_PREFIX, chainSettleShown, forgetChainSettleSwitch, setChainSettleShown, useChainSettleSwitch } from '../chainSettleSwitch'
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

let before: { pubkey: string; npub: string }
beforeEach(() => {
  before = useCyberspace.getState().identity
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + ALICE)
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + BOB)
  forgetChainSettleSwitch()
  asWho(ALICE)
})
afterEach(() => {
  useCyberspace.setState({ identity: before })
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + ALICE)
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + BOB)
  forgetChainSettleSwitch()
})

describe('Chain settling, kept per identity', () => {
  it('is off with no choice made, and its record is one IndexedDB keeps (kvStore moves the prefix)', () => {
    expect(chainSettleShown()).toBe(false)
    expect(movesToKv(CHAIN_SETTLE_PREFIX + ALICE)).toBe(true)
  })

  it('turned on stays on across a reload, kept under the identity\'s own pubkey; off again is kept too', () => {
    const flips = useChainSettleSwitch.getState().flips
    setChainSettleShown(true)
    expect(useChainSettleSwitch.getState().flips).toBe(flips + 1)
    expect(kvGet(CHAIN_SETTLE_PREFIX + ALICE)).toBe('1')
    forgetChainSettleSwitch()
    expect(chainSettleShown()).toBe(true)
    setChainSettleShown(false)
    expect(kvGet(CHAIN_SETTLE_PREFIX + ALICE)).toBe('0')
    forgetChainSettleSwitch()
    expect(chainSettleShown()).toBe(false)
  })

  it('another identity has its own choice, and switching between them deletes neither', () => {
    setChainSettleShown(true)
    asWho(BOB)
    expect(chainSettleShown()).toBe(false)
    asWho(ALICE)
    expect(chainSettleShown()).toBe(true)
    expect(kvGet(CHAIN_SETTLE_PREFIX + ALICE)).toBe('1')
    expect(kvGet(CHAIN_SETTLE_PREFIX + BOB)).toBeNull()
  })

  it('anything but 1 in the record is off', () => {
    for (const v of ['0', '', 'true', 'on']) {
      localStorage.setItem(CHAIN_SETTLE_PREFIX + ALICE, v)
      expect(chainSettleShown(), v).toBe(false)
    }
  })
})
