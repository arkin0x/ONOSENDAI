/**
 * flareEvent.test.ts - the beacon flare's event and the rules every reader
 * holds (owner's rulings of 2026-12-11): replaceable kind 13334, NIP-40
 * expiration at created_at + 600, NIP-13 work on its id, the coordinate and
 * the chain event in plain tags; an out marker with no work ends it; one
 * flare per pubkey until ten minutes after the one before.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { FLARES_HELD, FLARE_KIND, OUTS_HELD, FLARE_LIFE_S, FlareBook, burning, flareTemplate, nextFlareAt, outTemplate, readFlare, readOut, workHolds } from '../flareEvent'
import { mineChunk, nonceTagged } from '../../avatarMine'
import type { NostrEvent } from '../../events'

const BITS = 8
const sk = generateSecretKey()
const pk = getPublicKey(sk)
const sk2 = generateSecretKey()
const at = { x: 123_456_789n, y: 1_000n, z: 987_654_321n }
const CHAIN = 'c'.repeat(64)

/** A flare lit at `createdAt`, mined to `bits` and signed. */
function lit(createdAt: number, bits = BITS, key = sk, block = 197): NostrEvent {
  const t = flareTemplate({ at, plane: 0, block, chainId: CHAIN, createdAt })
  const found = mineChunk({ ...t, pubkey: getPublicKey(key) }, bits, 0, 1 << 22)!
  const ev = finalizeEvent(nonceTagged(t, found.nonce, bits), key) as NostrEvent
  expect(ev.id).toBe(found.id)
  return ev
}

describe('a flare event', () => {
  it('is kind 13334 (replaceable), carries its coordinate, sector, chain event, block, expiration and an alt', () => {
    const t = flareTemplate({ at, plane: 0, block: 42, chainId: CHAIN, createdAt: 1000 })
    expect(FLARE_KIND).toBe(13334)
    expect(FLARE_KIND >= 10000 && FLARE_KIND < 20000).toBe(true)
    const tag = (n: string): string[] | undefined => t.tags.find((x) => x[0] === n)
    expect(tag('C')?.[1]).toMatch(/^[0-9a-f]{64}$/)
    expect(tag('S')).toBeTruthy()
    expect(t.tags.find((x) => x[0] === 'e')).toEqual(['e', CHAIN, '', 'chain'])
    expect(tag('block')).toEqual(['block', '42'])
    expect(tag('expiration')).toEqual(['expiration', String(1000 + FLARE_LIFE_S)])
    expect(tag('alt')?.[1]).toBeTruthy()
  })

  it('is read when its work holds, and refused below the work asked', () => {
    const ev = lit(1000)
    expect(workHolds(ev, BITS)).toBe(true)
    const f = readFlare(ev, 1010, BITS)
    expect(f?.block).toBe(197)
    expect(f?.at).toEqual(at)
    expect(f?.chainId).toBe(CHAIN)
    // Asked for more than it carries: refused.
    expect(readFlare(ev, 1010, 30)).toBeNull()
    // Its id changed (a tag edited after the work): refused.
    const forged = { ...ev, id: 'f'.repeat(64) }
    expect(readFlare(forged, 1010, BITS)).toBeNull()
    // A nonce tag that commits to less than asked, even with a lucky id: refused.
    const weak = { ...ev, id: '0'.repeat(64), tags: ev.tags.map((t) => (t[0] === 'nonce' ? [t[0], t[1], '4'] : t)) }
    expect(workHolds(weak, BITS)).toBe(false)
  })

  it('expires ten minutes after its created_at, and must say so exactly', () => {
    const ev = lit(1000)
    expect(readFlare(ev, 1000 + FLARE_LIFE_S - 1, BITS)).not.toBeNull()
    expect(readFlare(ev, 1000 + FLARE_LIFE_S, BITS)).toBeNull()
    const longer = finalizeEvent({ kind: ev.kind, created_at: ev.created_at, content: '', tags: ev.tags.map((t) => (t[0] === 'expiration' ? ['expiration', '9999999999'] : t)) }, sk) as NostrEvent
    expect(readFlare(longer, 1010, 0)).toBeNull()
    // From the future: refused.
    expect(readFlare(lit(5000), 1000, BITS)).toBeNull()
  })

  it('goes out on an out marker, which needs no work', () => {
    const book = new FlareBook()
    expect(book.add(lit(1000), 1001, BITS)).toBe('lit')
    const out = finalizeEvent(outTemplate(1100), sk) as NostrEvent
    expect(readOut(out, 1101)).toEqual({ pubkey: pk, createdAt: 1100 })
    expect(book.add(out, 1101, BITS)).toBe('out')
    expect(book.live(1102)).toEqual([])
    expect(burning(book.get(pk)!, 1102)).toBe(false)
  })

  it('keeps an out marker that comes before its flare, and the flare arrives already out, never announced as lit', () => {
    const book = new FlareBook()
    const out = finalizeEvent(outTemplate(1100), sk) as NostrEvent
    expect(book.add(out, 1101, BITS)).toBeNull()
    expect(book.size).toBe(0)
    expect(book.outsHeld).toBe(1)
    // The flare it ends, heard after it (relays answer in any order): held out, not burning (review of #1250).
    expect(book.add(lit(1000), 1101, BITS)).toBe('out')
    expect(book.live(1101)).toHaveLength(0)
    expect(book.get(pk)?.outAt).toBe(1100)
    expect(book.outsHeld).toBe(0)
  })

  it('an early out marker older than the flare that comes ends nothing; kept ten minutes at most', () => {
    const book = new FlareBook()
    book.add(finalizeEvent(outTemplate(900), sk) as NostrEvent, 901, BITS)
    expect(book.add(lit(1000), 1001, BITS)).toBe('lit')
    expect(book.live(1001)).toHaveLength(1)
    const later = new FlareBook()
    later.add(finalizeEvent(outTemplate(1100), sk) as NostrEvent, 1101, BITS)
    later.prune(1100 + FLARE_LIFE_S)
    expect(later.outsHeld).toBe(0)
    // Already past its ten minutes when heard: never kept.
    later.add(finalizeEvent(outTemplate(1100), sk) as NostrEvent, 1100 + FLARE_LIFE_S, BITS)
    expect(later.outsHeld).toBe(0)
  })

  it(`keeps at most ${OUTS_HELD} early out markers, the newest`, () => {
    const book = new FlareBook()
    const keys = Array.from({ length: OUTS_HELD + 5 }, () => generateSecretKey())
    keys.forEach((k, i) => book.add(finalizeEvent(outTemplate(1000 + i), k) as NostrEvent, 1100, BITS))
    expect(book.outsHeld).toBe(OUTS_HELD)
    // The oldest were let go: their flares burn; the newest kept ends its flare.
    expect(book.add(lit(900, BITS, keys[0]), 1100, BITS)).toBe('lit')
    expect(book.add(lit(900, BITS, keys[OUTS_HELD + 4]), 1100, BITS)).toBe('out')
  })

  it(`holds at most ${FLARES_HELD} flares, the newest kept`, () => {
    const book = new FlareBook()
    const keys = Array.from({ length: FLARES_HELD + 1 }, () => generateSecretKey())
    // The oldest first: each newer one in, until the book is full.
    keys.slice(0, FLARES_HELD).forEach((k, i) => expect(book.add(lit(1000 + i, BITS, k), 1100, BITS)).toBe('lit'))
    expect(book.size).toBe(FLARES_HELD)
    // One older than all of them is not taken.
    expect(book.add(lit(900, BITS, keys[FLARES_HELD]), 1100, BITS)).toBeNull()
    expect(book.size).toBe(FLARES_HELD)
    // A newer one is, and the oldest goes.
    expect(book.add(lit(1090, BITS, keys[FLARES_HELD]), 1100, BITS)).toBe('lit')
    expect(book.size).toBe(FLARES_HELD)
    expect(book.get(getPublicKey(keys[0]))).toBeUndefined()
    expect(book.get(getPublicKey(keys[FLARES_HELD]))?.createdAt).toBe(1090)
  })

  it('holds one flare per pubkey until ten minutes after the one before', () => {
    const book = new FlareBook()
    expect(book.add(lit(1000), 1001, BITS)).toBe('lit')
    // A second from the same key five minutes later: hidden.
    expect(book.add(lit(1300), 1301, BITS)).toBeNull()
    expect(book.live(1302).map((f) => f.createdAt)).toEqual([1000])
    // Someone else's: shown beside it.
    expect(book.add(lit(1300, BITS, sk2), 1301, BITS)).toBe('lit')
    expect(book.live(1302)).toHaveLength(2)
    // Ten minutes on: the next is shown.
    expect(book.add(lit(1000 + FLARE_LIFE_S), 1000 + FLARE_LIFE_S + 1, BITS)).toBe('lit')
    expect(nextFlareAt(1000)).toBe(1000 + FLARE_LIFE_S)
    expect(nextFlareAt(null)).toBe(0)
  })
})
