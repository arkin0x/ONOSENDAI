/**
 * cairnLookup.test.ts: a lookup asks for the prefix first, checks what comes
 * back itself, and reads a relay in full where the prefix was not answered
 * (lib/cairnLookup.ts). The relays are stubs; events are signed here with
 * throwaway keys, or made up where only the fallback reads them.
 */

import { describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import { lookupCairns, verifyFresh, type LookupDeps, type PrefixAnswer } from '../cairnLookup'
import { cairnTemplate } from '../cairn'
import type { NostrEvent } from '../events'

const URL_A = 'https://www.onosendai.tech/C/ab12'

function cairn(id: string, createdAt: number, url = URL_A): NostrEvent {
  return { id: id.padEnd(64, '0'), pubkey: 'p'.repeat(64), sig: 's', ...cairnTemplate(url, createdAt) }
}

function signed(url = URL_A, at = 1_795_000_000): NostrEvent {
  return finalizeEvent(cairnTemplate(url, at), generateSecretKey()) as unknown as NostrEvent
}

/** A relay holding `events`, answering pages as a relay does: newest first, `until` inclusive, at most `limit`. */
function relay(events: NostrEvent[]): (filter: { limit: number; until?: number }) => NostrEvent[] {
  return (filter) => events
    .filter((e) => filter.until === undefined || e.created_at <= filter.until)
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, filter.limit)
}

type PageFn = ((f: { limit: number; until?: number }) => NostrEvent[]) | null

function deps(relays: Record<string, PageFn>, prefix: Record<string, Omit<PrefixAnswer, 'url'>> = {}): LookupDeps & { page: ReturnType<typeof vi.fn>; byPrefix: ReturnType<typeof vi.fn>; verify: ReturnType<typeof vi.fn> } {
  return {
    relays: () => Object.keys(relays),
    byPrefix: vi.fn(async (urls: string[]) => urls.map((url) => ({ url, ...(prefix[url] ?? { outcome: 'refused' as const, events: [] }) }))),
    page: vi.fn(async (url: string, filter: { kinds: number[]; limit: number; until?: number }) => {
      expect(filter.kinds).toEqual([1738])
      const r = relays[url]
      return r ? { answered: true, events: r(filter) } : { answered: false, events: [] }
    }),
    // A made-up cairn (sig 's', cairn() above) stands for one that checks out; anything else is really checked.
    verify: vi.fn((ev: NostrEvent) => ev.sig === 's' || verifyFresh(ev)),
  }
}

describe('lookupCairns: the prefix first', () => {
  it('a relay that answers the prefix is not read in full; its match is checked and kept', async () => {
    const hit = signed()
    const prefix = hit.id.slice(0, 12)
    const d = deps({ 'wss://canon': relay([]) }, { 'wss://canon': { outcome: 'answered', events: [hit] } })
    const r = await lookupCairns(prefix.toUpperCase(), d)
    expect(r.matches.map((m) => m.event.id)).toEqual([hit.id])
    expect(r.byPrefix).toEqual(['wss://canon'])
    expect(r.scannedOn).toEqual([])
    expect(d.page).not.toHaveBeenCalled()
    expect(d.byPrefix).toHaveBeenCalledWith(['wss://canon'], prefix, undefined)
  })

  it('drops what the prefix path sends that does not check out: a bad signature, another prefix, another kind, not a cairn, not an event', async () => {
    const hit = signed()
    const prefix = hit.id.slice(0, 12)
    const forged = { ...hit, id: prefix + 'f'.repeat(52), tags: [['r', 'https://evil.example/']], content: '' }
    const tampered = { ...hit, tags: [['r', 'https://evil.example/']], content: '' }
    const other = signed('https://example.com/', 5)
    const note = finalizeEvent({ kind: 1, created_at: 1, content: '', tags: [] }, generateSecretKey())
    const noR = finalizeEvent({ kind: 1738, created_at: 1, content: 'x', tags: [] }, generateSecretKey())
    const junk = [null, 'x', { id: prefix }, 42]
    const d = deps({ 'wss://canon': relay([]) }, { 'wss://canon': { outcome: 'answered', events: [forged, tampered, other, note, noR, ...junk] } })
    const r = await lookupCairns(prefix, d)
    expect(r.matches).toEqual([])
    expect(r.byPrefix).toEqual([])
    // Nothing that checks out came by the prefix, so the relay was read in full.
    expect(r.scannedOn).toEqual(['wss://canon'])
  })

  it('checks a copy, so a verdict nostr-tools cached on the object (a symbol a spread copies) is not trusted', () => {
    const hit = signed()
    expect(verifyFresh(hit)).toBe(true)
    expect(verifyFresh({ ...hit, content: 'changed' })).toBe(false)
  })

  it('a relay that refuses the prefix, answers it empty, or is silent on it is read in full, the prefix matched here', async () => {
    const hit1 = cairn('aabbccddeeff01', 5)
    const hit2 = cairn('aabbccddeeff02', 6, 'https://example.com/')
    const miss = cairn('aabbccddee0001', 7)
    const onKhatru = cairn('aabbccddeeff03', 8)
    const d = deps(
      { 'wss://strfry': relay([hit1, miss]), 'wss://khatru': relay([onKhatru]), 'wss://slow': relay([hit2]) },
      { 'wss://strfry': { outcome: 'refused', events: [] }, 'wss://khatru': { outcome: 'answered', events: [] }, 'wss://slow': { outcome: 'silent', events: [] } },
    )
    const r = await lookupCairns('aabbccddeeff', d)
    // The empty answer was not taken at its word: khatru's matching cairn is found by reading it in full.
    expect(r.matches.map((m) => m.event.id)).toEqual([hit1.id, hit2.id, onKhatru.id])
    expect(r.scanned).toBe(4)
    expect(r.scannedOn).toEqual(['wss://strfry', 'wss://khatru', 'wss://slow'])
    expect(r.answered).toEqual(['wss://strfry', 'wss://khatru', 'wss://slow'])
    expect(r.silent).toEqual([])
  })

  it('only a relay known to honour prefixes is taken at its word when it answers empty', async () => {
    const onOther = cairn('aabbccddeeff03', 8)
    const d = deps(
      { 'wss://canon': relay([cairn('aabbccddeeff04', 9)]), 'wss://khatru': relay([onOther]) },
      { 'wss://canon': { outcome: 'answered', events: [] }, 'wss://khatru': { outcome: 'answered', events: [] } },
    )
    d.honoursPrefix = (url) => url === 'wss://canon'
    const r = await lookupCairns('aabbccddeeff', d)
    expect(r.scannedOn).toEqual(['wss://khatru'])
    expect(d.page.mock.calls.map((c) => c[0])).not.toContain('wss://canon')
    expect(r.matches.map((m) => m.event.id)).toEqual([onOther.id])
  })

  it('a known prefix relay that did not answer (refused or silent) is still read in full', async () => {
    const hit = cairn('aabbccddeeff05', 9)
    const d = deps({ 'wss://canon': relay([hit]) }, { 'wss://canon': { outcome: 'silent', events: [] } })
    d.honoursPrefix = () => true
    const r = await lookupCairns('aabbccddeeff', d)
    expect(r.scannedOn).toEqual(['wss://canon'])
    expect(r.matches.map((m) => m.event.id)).toEqual([hit.id])
  })

  it('both at once: one relay by the prefix, another in full, every match from both', async () => {
    const a = signed(URL_A, 10)
    const prefix = a.id.slice(0, 12)
    const b = cairn(prefix + '99', 20, 'https://example.com/')
    const d = deps({ 'wss://canon': relay([]), 'wss://strfry': relay([b]) }, { 'wss://canon': { outcome: 'answered', events: [a] } })
    const r = await lookupCairns(prefix, d)
    expect(r.matches.map((m) => m.event.id)).toEqual([a.id, b.id])
    expect(r.byPrefix).toEqual(['wss://canon'])
    expect(r.scannedOn).toEqual(['wss://strfry'])
  })

  it('a failing prefix question never fails the lookup', async () => {
    const hit = cairn('aabbccddeeff', 5)
    const d = deps({ 'wss://one': relay([hit]) })
    d.byPrefix.mockRejectedValueOnce(new Error('socket gone'))
    const r = await lookupCairns('aabbccddeeff', d)
    expect(r.matches).toHaveLength(1)
  })
})

describe('lookupCairns: the fallback, read in full', () => {
  it('checks the signature of a page\'s prefix matches only, and drops a forged one', async () => {
    const real = signed(URL_A, 10)
    const prefix = real.id.slice(0, 12)
    const forged = { ...real, id: prefix + 'e'.repeat(52), tags: [['r', 'https://evil.example/']], content: '' }
    const others = [signed('https://example.com/', 5), signed('https://example.org/', 6), cairn('aa0001', 7)]
    const d = deps({ 'wss://strfry': relay([real, forged, ...others]) })
    const r = await lookupCairns(prefix, d)
    expect(r.matches.map((m) => m.event.id)).toEqual([real.id])
    expect(r.scanned).toBe(5)
    expect(d.verify.mock.calls.map((c) => (c[0] as NostrEvent).id).sort()).toEqual([real.id, forged.id].sort())
  })

  it('a short page is not the end: a relay that caps `limit` below the ask is paged until a page brings nothing new', async () => {
    const all = [cairn('aa0001', 10), cairn('aa0002', 9), cairn('aa0003', 8), cairn('aa0004', 7), cairn('aabbccddeeff', 6)]
    const capsAtTwo = relay(all)
    const d = deps({ 'wss://capped': (f) => capsAtTwo({ ...f, limit: Math.min(f.limit, 2) }) })
    const r = await lookupCairns('aabbccddeeff', d, { pageSize: 500 })
    expect(r.scanned).toBe(5)
    expect(r.matches.map((m) => m.event.id)).toEqual([all[4].id])
    expect(r.capped).toBe(false)
  })

  it('pages back by `until`, reading the boundary second again, until a page brings nothing new', async () => {
    // Seven cairns, two sharing the second at a page boundary.
    const all = [cairn('aa0001', 10), cairn('aa0002', 9), cairn('aa0003', 8), cairn('aabbccddeeff', 8), cairn('aa0005', 7), cairn('aa0006', 6), cairn('aa0007', 5)]
    const d = deps({ 'wss://one': relay(all) })
    const r = await lookupCairns('aabbccddeeff', d, { pageSize: 3 })
    expect(r.scanned).toBe(7)
    expect(r.matches.map((m) => m.event.id)).toEqual([all[3].id])
    const untils = d.page.mock.calls.map((c) => (c[1] as { until?: number }).until)
    expect(untils[0]).toBeUndefined()
    expect(untils.slice(1)).toEqual([8, 7, 5])
  })

  it('stops at MAX_PAGES and says so', async () => {
    const all = Array.from({ length: 20 }, (_, i) => cairn(`cc${String(i).padStart(4, '0')}`, 100 - i))
    const r = await lookupCairns('aabbccddeeff', deps({ 'wss://one': relay(all) }), { pageSize: 2, maxPages: 3 })
    // Each page after the first reads its boundary second again: 2 + 1 + 1.
    expect(r.scanned).toBe(4)
    expect(r.capped).toBe(true)
  })

  it('a relay with fewer cairns than the cap is not said to be capped', async () => {
    const all = [cairn('cc0001', 10), cairn('cc0002', 9), cairn('cc0003', 8)]
    const r = await lookupCairns('aabbccddeeff', deps({ 'wss://one': relay(all) }), { pageSize: 2, maxPages: 3 })
    expect(r.scanned).toBe(3)
    expect(r.capped).toBe(false)
  })

  it('stopped, it ends at once with what it has, the relays still being read counted as not heard from', async () => {
    const hit = cairn('aabbccddeeff', 5)
    const ctrl = new AbortController()
    const d = deps({ 'wss://quick': relay([hit]) })
    d.page.mockImplementation(async (url: string, f: { limit: number; until?: number }) => {
      if (url === 'wss://hung') return new Promise(() => {})
      return { answered: true, events: relay([hit])(f) }
    })
    d.relays = () => ['wss://quick', 'wss://hung']
    const run = lookupCairns('aabbccddeeff', d, { signal: ctrl.signal })
    await vi.waitFor(() => expect(d.page.mock.calls.filter((c) => c[0] === 'wss://quick').length).toBeGreaterThanOrEqual(2))
    ctrl.abort()
    const r = await run
    expect(r.cut).toBe(true)
    expect(r.matches.map((m) => m.event.id)).toEqual([hit.id])
    expect(r.silent).toEqual(['wss://hung'])
    expect(r.answered).toEqual(['wss://quick'])
  })

  it('a relay that answers neither way is named, and the rest still count', async () => {
    const hit = cairn('aabbccddeeff', 5)
    const r = await lookupCairns('aabbccddeeff', deps({ 'wss://down': null, 'wss://up': relay([hit]) }, { 'wss://down': { outcome: 'silent', events: [] } }))
    expect(r.silent).toEqual(['wss://down'])
    expect(r.answered).toEqual(['wss://up'])
    expect(r.matches).toHaveLength(1)
  })
})
