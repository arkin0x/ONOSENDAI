/**
 * fastVerify.test.ts - the signature worker's wasm check (lib/fastVerify.ts,
 * nostr-wasm) says exactly what noble's says, on real keys and signatures:
 * every authentic event passes, and every forged or altered one fails
 * (spec §8.7.3: authentic events only). Where the wasm cannot load, noble
 * checks instead, so nothing is ever let through unchecked.
 *
 * What would go wrong silently: nostr-wasm reads hex loosely, so a short or
 * empty sig would be checked against the previous event's bytes left in its
 * scratch space, and an uppercase id would pass its byte compare where
 * noble's string compare fails.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../events'
import { fastVerifyDeps, fastVerifyReady, loadFastVerify, nobleHolds, resetFastVerify, verifyFast, wasmHolds } from '../fastVerify'
import { signLive } from '../signers'

const sk = generateSecretKey()
const other = generateSecretKey()
const sign = (content: string, at = 1_000, key = sk): NostrEvent =>
  JSON.parse(JSON.stringify(finalizeEvent({ kind: 3333, created_at: at, tags: [['A', 'hop'], ['e', 'ab'.repeat(32), '', 'genesis'], ['mp', 'cd'.repeat(400)]], content }, key))) as NostrEvent

/** Authentic events, and every way this test knows to forge or alter one. */
function corpus(): Array<{ name: string; e: NostrEvent }> {
  const good = Array.from({ length: 12 }, (_, i) => ({ name: `authentic ${i}`, e: sign(`move ${i} ✓ "quoted" \\ ${'é'.repeat(i)}`, 1_000 + i) }))
  const base = sign('base')
  const flip = (hex: string, at: number): string => hex.slice(0, at) + (hex[at] === '0' ? '1' : '0') + hex.slice(at + 1)
  const bad: Array<{ name: string; e: NostrEvent }> = [
    { name: 'content changed', e: { ...base, content: 'changed' } },
    { name: 'tag changed', e: { ...base, tags: [['A', 'spawn']] } },
    { name: 'created_at changed', e: { ...base, created_at: base.created_at + 1 } },
    { name: 'kind changed', e: { ...base, kind: 1 } },
    { name: 'sig bit flipped', e: { ...base, sig: flip(base.sig, 10) } },
    { name: 'sig s flipped', e: { ...base, sig: flip(base.sig, 100) } },
    { name: 'sig all f', e: { ...base, sig: 'f'.repeat(128) } },
    { name: 'sig zero', e: { ...base, sig: '0'.repeat(128) } },
    { name: 'sig empty', e: { ...base, sig: '' } },
    { name: 'sig short', e: { ...base, sig: base.sig.slice(0, 64) } },
    { name: 'sig long', e: { ...base, sig: `${base.sig}00` } },
    { name: 'sig not hex', e: { ...base, sig: `zz${base.sig.slice(2)}` } },
    { name: 'id changed', e: { ...base, id: flip(base.id, 5) } },
    { name: 'id uppercase', e: { ...base, id: base.id.toUpperCase() } },
    { name: 'id empty', e: { ...base, id: '' } },
    { name: 'another key signed it, the pubkey kept', e: { ...sign('base', base.created_at, other), pubkey: base.pubkey } },
    { name: 'pubkey swapped', e: { ...base, pubkey: getPublicKey(other) } },
    { name: 'pubkey uppercase', e: { ...base, pubkey: base.pubkey.toUpperCase() } },
    { name: 'pubkey short', e: { ...base, pubkey: base.pubkey.slice(2) } },
    { name: 'created_at a string', e: { ...base, created_at: String(base.created_at) as unknown as number } },
    { name: 'tags not strings', e: { ...base, tags: [['A', 1 as unknown as string]] } },
    { name: 'another event\'s sig', e: { ...base, sig: good[0].e.sig } },
  ]
  return [...good, ...bad]
}

let wasm: Awaited<ReturnType<typeof loadFastVerify>>
beforeAll(async () => {
  resetFastVerify()
  wasm = await loadFastVerify()
})
afterEach(() => { vi.restoreAllMocks() })

describe('the wasm check against noble', () => {
  it('loads here, and is what verifyFast uses', () => {
    expect(wasm).not.toBeNull()
    expect(fastVerifyReady()).toBe(true)
  })

  it('agrees with noble on every authentic, forged and altered event, and rejects every forgery', () => {
    const all = corpus()
    for (const { name, e } of all) {
      const noble = nobleHolds(e)
      expect({ name, wasm: wasmHolds(wasm!, e) }).toEqual({ name, wasm: noble })
      expect({ name, fast: verifyFast(e) }).toEqual({ name, fast: noble })
      expect(noble).toBe(name.startsWith('authentic'))
    }
  })

  it('a short or empty sig right after a valid check of the same event still fails (no bytes left over)', () => {
    const e = sign('repeat')
    expect(wasmHolds(wasm!, e)).toBe(true)
    expect(wasmHolds(wasm!, { ...e, sig: '' })).toBe(false)
    expect(wasmHolds(wasm!, { ...e, sig: e.sig.slice(0, 126) })).toBe(false)
  })

  it('agrees on a few hundred random events, a tenth of them tampered', () => {
    for (let i = 0; i < 300; i++) {
      let e = sign(`r${i}`, 2_000 + i, i % 2 ? sk : other)
      if (i % 10 === 3) e = { ...e, content: `${e.content}!` }
      if (i % 10 === 7) e = { ...e, sig: e.sig.slice(0, 127) + (e.sig[127] === 'a' ? 'b' : 'a') }
      expect(wasmHolds(wasm!, e)).toBe(nobleHolds(e))
    }
  })
})

describe('where the wasm cannot load', () => {
  it('noble checks instead: authentic events pass and forgeries fail', async () => {
    resetFastVerify()
    const load = fastVerifyDeps.load
    fastVerifyDeps.load = () => Promise.reject(new Error('no WebAssembly here'))
    try {
      expect(await loadFastVerify()).toBeNull()
      expect(fastVerifyReady()).toBe(false)
      for (const { name, e } of corpus()) expect({ name, ok: verifyFast(e) }).toEqual({ name, ok: name.startsWith('authentic') })
    } finally {
      fastVerifyDeps.load = load
      resetFastVerify()
      wasm = await loadFastVerify()
    }
  })
})

describe('the worker', () => {
  it('answers with the ids that fail, through the wasm', async () => {
    const replies: Array<{ bad: string[]; seq?: number }> = []
    const self: { onmessage?: (m: { data: unknown }) => void; postMessage: (a: { bad: string[]; seq?: number }) => void } = { postMessage: (a) => replies.push(a) }
    vi.stubGlobal('self', self)
    vi.resetModules()
    await import('../../workers/sig.worker')
    const all = corpus()
    self.onmessage!({ data: { events: all.map((c) => c.e), seq: 7 } })
    for (let i = 0; i < 50 && replies.length === 0; i++) await new Promise((r) => setTimeout(r, 10))
    expect(replies).toHaveLength(1)
    expect(replies[0].seq).toBe(7)
    const want = all.filter((c) => !c.name.startsWith('authentic')).map((c) => c.e.id)
    expect([...new Set(replies[0].bad)].sort()).toEqual([...new Set(want)].sort())
    vi.unstubAllGlobals()
  })
})

describe('signing with a throwaway key (live movement)', () => {
  it('gives an event noble takes, the same id either way, and the key left whole', async () => {
    const t = { kind: 23335, created_at: 1_000, tags: [['d', 'ab'.repeat(32)]], content: 'sealed ✓ "q" \\' }
    const kept = Uint8Array.from(sk)
    await loadFastVerify()
    const byWasm = signLive(t, sk)
    expect(nobleHolds(byWasm)).toBe(true)
    expect(byWasm.pubkey).toBe(getPublicKey(sk))
    expect(sk).toEqual(kept)
    expect(byWasm.tags).toEqual([...t.tags, ['client', 'ONOSENDAI']])
    expect(t.tags).toHaveLength(1)
    resetFastVerify()
    const byNoble = signLive(t, sk)
    expect(nobleHolds(byNoble)).toBe(true)
    expect(byNoble.id).toBe(byWasm.id)
    await loadFastVerify()
  })
})
