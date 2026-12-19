/**
 * cairnLookupRelay.test.ts: a glyph lookup over relay.ts and nostr-tools'
 * pool, against two stub relays on fake sockets (nothing leaves the process):
 *
 *   - wss://prefix.test answers id prefixes, as relay.onosendai.tech does
 *     (cyberspace-relay #56): nostr-tools hands its matches to
 *     `oninvalidevent`, and they are taken and checked there;
 *   - an empty answer (khatru compares `ids` whole) is read in full unless
 *     the relay is known to honour prefixes (relay.onosendai.tech);
 *   - wss://strfry.test refuses them (CLOSED, "filter item too small"), so it
 *     is read for all its cairns, unchecked, and the prefix matched on the
 *     page, only a match checked.
 *
 * Every event is signed here with a throwaway key; a forged copy on each
 * shows an unchecked event, from either path, is never shown.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.unmock('../../lib/relay')

const net = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() },
  }
  const state = { held: new Map<string, Array<Record<string, unknown>>>(), reqs: [] as Array<{ url: string; filters: Array<Record<string, unknown>> }>, sent: 0 }
  class FakeSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    url: string
    onopen?: (() => void) | null
    onclose?: ((e: { code: number; reason: string }) => void) | null
    onmessage?: ((e: { data: string }) => void) | null
    onerror?: ((e: unknown) => void) | null
    constructor(url: string | URL) {
      this.url = String(url)
      setTimeout(() => { this.readyState = 1; this.onopen?.() }, 1)
    }
    send(raw: string): void {
      const msg = JSON.parse(raw) as unknown[]
      if (msg[0] === 'EVENT') { state.sent++; return }
      if (msg[0] !== 'REQ') return
      const sub = msg[1] as string
      const filters = msg.slice(2) as Array<{ ids?: string[]; kinds?: number[]; limit?: number; until?: number }>
      const host = this.url.replace(/^wss:\/\//, '').replace(/\/$/, '')
      state.reqs.push({ url: host, filters })
      const reply = (f: unknown[]): void => { this.onmessage?.({ data: JSON.stringify(f) }) }
      setTimeout(() => {
        const short = filters.some((f) => f.ids?.some((id) => id.length < 64))
        if (short && host === 'strfry.test') { reply(['CLOSED', sub, 'invalid: filter item too small']); return }
        const held = state.held.get(host) ?? []
        const out = held.filter((ev) => filters.some((f) => (!f.kinds || f.kinds.includes(ev.kind as number))
          && (!f.ids || f.ids.some((p) => (ev.id as string).startsWith(p)))
          && (f.until === undefined || (ev.created_at as number) <= f.until)))
        for (const ev of out) reply(['EVENT', sub, ev])
        reply(['EOSE', sub])
      }, 3)
    }
    close(): void {
      if (this.readyState === 3) return
      this.readyState = 3
      setTimeout(() => this.onclose?.({ code: 1000, reason: '' }), 0)
    }
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket
  return state
})

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { cairnTemplate } from '../../lib/cairn'
import { findGlyphs, resetCairns, setCairnDeps } from '../useCairns'

const RELAYS = ['wss://prefix.test', 'wss://strfry.test']
const place = (hex: string): string => `https://www.onosendai.tech/C/${hex.repeat(64 / hex.length)}`
const sign = (url: string, at: number): Record<string, unknown> => finalizeEvent(cairnTemplate(url, at), generateSecretKey()) as unknown as Record<string, unknown>

const onPrefixRelay = sign(place('a1'), 1_795_000_100)
const onStrfryOnly = sign(place('b2'), 1_795_000_200)
const elsewhere = sign('https://example.com/', 1_795_000_300)
// A forged copy of the first: its prefix, another URL, an id that is not its hash.
const forged = { ...onPrefixRelay, id: (onPrefixRelay.id as string).slice(0, 12) + 'f'.repeat(52), content: '', tags: [['r', 'https://evil.example/']] }
net.held.set('prefix.test', [onPrefixRelay, elsewhere, forged])
const forgedOnStrfry = { ...onStrfryOnly, id: (onStrfryOnly.id as string).slice(0, 12) + 'e'.repeat(52), content: '', tags: [['r', 'https://evil.example/']] }
net.held.set('strfry.test', [onStrfryOnly, elsewhere, forgedOnStrfry])

afterEach(() => { setCairnDeps(null); resetCairns() })

describe('looking glyphs up on the relays', () => {
  it('a prefix-honouring relay\'s match is taken by the prefix, checked, and the forged copy dropped; a refusing relay is read in full', async () => {
    // Only the stub relays: the live lookup otherwise, wired to relay.ts.
    const live = setCairnDeps(null)
    setCairnDeps({ lookup: { ...live.lookup, relays: () => RELAYS } })
    const prefix = (onPrefixRelay.id as string).slice(0, 12)
    const r = await findGlyphs(prefix)
    expect(r?.matches.map((m) => m.event.id)).toEqual([onPrefixRelay.id])
    expect(r?.matches[0].place?.hex).toBe('a1'.repeat(32))
    expect(r?.byPrefix).toEqual(['wss://prefix.test'])
    expect(r?.scannedOn).toEqual(['wss://strfry.test'])
    expect(r?.silent).toEqual([])
    // The prefix went out in `ids`, kind 1738, to both.
    const asked = net.reqs.filter((q) => q.filters.some((f) => Array.isArray(f.ids)))
    expect(asked.map((q) => q.url).sort()).toEqual(['prefix.test', 'strfry.test'])
    expect(asked[0].filters).toEqual([{ ids: [prefix], kinds: [1738] }])
    // The fallback asked strfry for kind 1738 alone.
    expect(net.reqs.some((q) => q.url === 'strfry.test' && q.filters.some((f) => !f.ids && JSON.stringify(f.kinds) === '[1738]'))).toBe(true)
    expect(net.sent).toBe(0)
  })

  it('a cairn only the refusing relay holds is found by reading it in full', async () => {
    net.reqs.length = 0
    const live = setCairnDeps(null)
    setCairnDeps({ lookup: { ...live.lookup, relays: () => RELAYS } })
    const prefix = (onStrfryOnly.id as string).slice(0, 12)
    const r = await findGlyphs(prefix)
    expect(r?.matches.map((m) => m.event.id)).toEqual([onStrfryOnly.id])
    expect(r?.byPrefix).toEqual([])
    // The prefix relay is not known to honour prefixes, so its empty answer is read in full too.
    expect(r?.scannedOn).toEqual(['wss://prefix.test', 'wss://strfry.test'])
    // Paged until a page brought nothing new: the second, by `until`, only repeats the boundary second.
    const pages = net.reqs.filter((q) => q.url === 'strfry.test' && q.filters.some((f) => !f.ids))
    expect(pages.map((q) => q.filters[0].until)).toEqual([undefined, 1_795_000_200])
    expect(r?.scanned).toBe(5)
    expect(net.sent).toBe(0)
  })

  it('an empty answer from a relay that compares ids whole is read in full, and its matching cairn found', async () => {
    net.reqs.length = 0
    const onKhatru = sign(place('c3'), 1_795_000_400)
    net.held.set('khatru.test', [onKhatru])
    const live = setCairnDeps(null)
    // khatru.test holds it, but answers the prefix with nothing (its id is not the prefix).
    const prefix = (onKhatru.id as string).slice(0, 12)
    const stubAsk = live.lookup.byPrefix
    setCairnDeps({ lookup: { ...live.lookup, relays: () => ['wss://khatru.test'], byPrefix: async (urls, p, sig) => (await stubAsk(urls, p, sig)).map((a) => ({ ...a, events: [] })) } })
    const r = await findGlyphs(prefix)
    expect(r?.byPrefix).toEqual([])
    expect(r?.scannedOn).toEqual(['wss://khatru.test'])
    expect(r?.matches.map((m) => m.event.id)).toEqual([onKhatru.id])
    expect(net.sent).toBe(0)
  })

  it('relay.onosendai.tech, known to honour prefixes, is taken at its word when it answers empty', async () => {
    net.reqs.length = 0
    const live = setCairnDeps(null)
    setCairnDeps({ lookup: { ...live.lookup, relays: () => RELAYS, honoursPrefix: (u) => u === 'wss://prefix.test' } })
    const prefix = (onStrfryOnly.id as string).slice(0, 12)
    const r = await findGlyphs(prefix)
    expect(r?.matches.map((m) => m.event.id)).toEqual([onStrfryOnly.id])
    expect(r?.scannedOn).toEqual(['wss://strfry.test'])
    expect(net.reqs.some((q) => q.url === 'prefix.test' && q.filters.some((f) => !f.ids))).toBe(false)
    expect(live.lookup.honoursPrefix?.('wss://relay.onosendai.tech')).toBe(true)
    expect(live.lookup.honoursPrefix?.('wss://prefix.test')).toBe(false)
  })
})
