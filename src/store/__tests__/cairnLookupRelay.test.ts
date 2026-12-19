/**
 * cairnLookupRelay.test.ts: making and looking up cairns over real
 * nostr-tools relays (lib/anonRelay.ts) on fake sockets, nothing leaving the
 * process. The stub relays:
 *
 *   - wss://relay.onosendai.tech answers id prefixes, as its grain build does
 *     (cyberspace-relay #56): nostr-tools hands those matches to
 *     `oninvalidevent`, and they are taken there and checked;
 *   - wss://strfry.test refuses them (CLOSED, "filter item too small"), so it
 *     is read for all its cairns, unchecked, only a match checked;
 *   - wss://khatru.test compares `ids` whole, so it answers a prefix empty,
 *     and is read in full too;
 *   - wss://auth.test sends an AUTH challenge as it opens and refuses
 *     everything until signed in.
 *
 * The cairn paths never use the app's shared pool (lib/relay's connections
 * are spies that fail the test if called), never answer AUTH, and never ask
 * your signer. Events are signed with throwaway keys; forged copies show an
 * unchecked event, from either path, is never shown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() },
  }
  const state = {
    held: new Map<string, Array<Record<string, unknown>>>(),
    reqs: [] as Array<{ url: string; filters: Array<Record<string, unknown>> }>,
    events: [] as Array<{ url: string; id: string }>,
    authFrames: 0,
    opened: [] as string[],
    /** Hosts that demand a login before anything. */
    gated: new Set<string>(['auth.test']),
  }
  class FakeSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    url: string
    host: string
    onopen?: (() => void) | null
    onclose?: ((e: { code: number; reason: string }) => void) | null
    onmessage?: ((e: { data: string }) => void) | null
    onerror?: ((e: unknown) => void) | null
    constructor(url: string | URL) {
      this.url = String(url)
      this.host = this.url.replace(/^wss:\/\//, '').replace(/\/$/, '')
      state.opened.push(this.host)
      setTimeout(() => {
        this.readyState = 1
        this.onopen?.()
        if (state.gated.has(this.host)) this.reply(['AUTH', 'challenge-' + this.host])
      }, 1)
    }
    reply(f: unknown[]): void { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(f) }) }
    send(raw: string): void {
      const msg = JSON.parse(raw) as unknown[]
      const gated = state.gated.has(this.host)
      if (msg[0] === 'AUTH') { state.authFrames++; return }
      if (msg[0] === 'EVENT') {
        const ev = msg[1] as { id: string }
        state.events.push({ url: this.host, id: ev.id })
        setTimeout(() => this.reply(gated ? ['OK', ev.id, false, 'auth-required: sign in first'] : ['OK', ev.id, true, '']), 2)
        return
      }
      if (msg[0] !== 'REQ') return
      const sub = msg[1] as string
      const filters = msg.slice(2) as Array<{ ids?: string[]; kinds?: number[]; limit?: number; until?: number; '#r'?: string[] }>
      state.reqs.push({ url: this.host, filters })
      setTimeout(() => {
        if (gated) { this.reply(['CLOSED', sub, 'auth-required: sign in first']); return }
        const short = filters.some((f) => f.ids?.some((id) => id.length < 64))
        if (short && this.host === 'strfry.test') { this.reply(['CLOSED', sub, 'invalid: filter item too small']); return }
        const whole = this.host === 'khatru.test'
        const held = state.held.get(this.host) ?? []
        const out = held.filter((ev) => filters.some((f) => (!f.kinds || f.kinds.includes(ev.kind as number))
          && (!f.ids || f.ids.some((p) => (whole ? ev.id === p : (ev.id as string).startsWith(p))))
          && (!f['#r'] || (ev.tags as string[][]).some((t) => t[0] === 'r' && f['#r']!.includes(t[1])))
          && (f.until === undefined || (ev.created_at as number) <= f.until)))
        for (const ev of out) this.reply(['EVENT', sub, ev])
        this.reply(['EOSE', sub])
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

// The app's shared pool: any use from a cairn path fails the test. Only the relay lists are read.
const pool = vi.hoisted(() => ({ relays: ['wss://relay.onosendai.tech', 'wss://strfry.test', 'wss://khatru.test', 'wss://auth.test'] }))
vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  const forbidden = (name: string) => vi.fn(() => { throw new Error(`a cairn path used the shared pool (${name})`) })
  return {
    ...real,
    readRelaySet: () => pool.relays,
    relaySet: () => pool.relays,
    query: forbidden('query'), queryEach: forbidden('queryEach'), queryEachAt: forbidden('queryEachAt'), queryAny: forbidden('queryAny'),
    queryAnyChecked: forbidden('queryAnyChecked'), queryAnyUnverified: forbidden('queryAnyUnverified'), queryEachSettled: forbidden('queryEachSettled'),
    subscribeOne: forbidden('subscribeOne'), subscribe: forbidden('subscribe'), askEach: forbidden('askEach'), askRelay: forbidden('askRelay'),
    publish: forbidden('publish'), publishMany: forbidden('publishMany'), publishOnceTo: forbidden('publishOnceTo'), publishLight: forbidden('publishLight'),
    connectRelay: forbidden('connectRelay'), authForRead: forbidden('authForRead'),
  }
})

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import * as relay from '../../lib/relay'
import { cairnTemplate } from '../../lib/cairn'
import { findGlyphs, makeCairn, resetCairns, setCairnDeps, useCairns } from '../useCairns'
import { useCyberspace } from '../useCyberspace'

const CANON = 'relay.onosendai.tech'
const place = (hex: string): string => `https://www.onosendai.tech/C/${hex.repeat(64 / hex.length)}`
const sign = (url: string, at: number): Record<string, unknown> => finalizeEvent(cairnTemplate(url, at), generateSecretKey()) as unknown as Record<string, unknown>

const onCanon = sign(place('a1'), 1_795_000_100)
const onStrfryOnly = sign(place('b2'), 1_795_000_200)
const elsewhere = sign('https://example.com/', 1_795_000_300)
const onKhatru = sign(place('c3'), 1_795_000_400)
// Forged copies: the real one's prefix, another URL, an id that is not its hash.
const forged = { ...onCanon, id: (onCanon.id as string).slice(0, 12) + 'f'.repeat(52), content: '', tags: [['r', 'https://evil.example/']] }
const forgedOnStrfry = { ...onStrfryOnly, id: (onStrfryOnly.id as string).slice(0, 12) + 'e'.repeat(52), content: '', tags: [['r', 'https://evil.example/']] }

let signer: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear()
  net.held.clear()
  net.held.set(CANON, [onCanon, elsewhere, forged])
  net.held.set('strfry.test', [onStrfryOnly, elsewhere, forgedOnStrfry])
  net.held.set('khatru.test', [onKhatru])
  net.reqs.length = 0
  net.events.length = 0
  net.authFrames = 0
  net.gated = new Set(['auth.test'])
  pool.relays = ['wss://relay.onosendai.tech', 'wss://strfry.test', 'wss://khatru.test', 'wss://auth.test']
  signer = vi.fn(async () => { throw new Error('the signer was asked') })
  useCyberspace.setState({ signEvent: signer, live: true } as never)
  setCairnDeps(null)
  resetCairns()
})
afterEach(() => {
  // Never a login, never the signer, never the shared pool.
  expect(net.authFrames).toBe(0)
  expect(signer).not.toHaveBeenCalled()
  for (const name of ['query', 'queryEach', 'queryEachAt', 'queryAny', 'subscribeOne', 'publish', 'publishMany', 'askEach'] as const) {
    expect(vi.mocked(relay[name] as unknown as () => void)).not.toHaveBeenCalled()
  }
  setCairnDeps(null)
  resetCairns()
})

describe('looking glyphs up, on connections that never sign in', () => {
  it('relay.onosendai.tech\'s prefix match is taken, checked, the forged copy dropped; strfry is read in full; the AUTH relay is refused', async () => {
    const prefix = (onCanon.id as string).slice(0, 12)
    const r = await findGlyphs(prefix)
    expect(r?.matches.map((m) => m.event.id)).toEqual([onCanon.id])
    expect(r?.matches[0].place?.hex).toBe('a1'.repeat(32))
    expect(r?.byPrefix).toEqual(['wss://relay.onosendai.tech'])
    // The canonical relay found it; the others found nothing by the prefix and are read in full, the AUTH one refusing that too.
    expect(r?.scannedOn).toEqual(['wss://strfry.test', 'wss://khatru.test'])
    const asked = net.reqs.filter((q) => q.filters.some((f) => Array.isArray(f.ids)))
    expect(asked.map((q) => q.url).sort()).toEqual(['auth.test', 'khatru.test', CANON, 'strfry.test'])
    expect(asked[0].filters).toEqual([{ ids: [prefix], kinds: [1738] }])
    expect(net.events).toEqual([])
  })

  it('a cairn only strfry holds is found by reading it in full; the canonical relay\'s empty answer is trusted', async () => {
    const prefix = (onStrfryOnly.id as string).slice(0, 12)
    const r = await findGlyphs(prefix)
    expect(r?.matches.map((m) => m.event.id)).toEqual([onStrfryOnly.id])
    expect(r?.byPrefix).toEqual([])
    expect(r?.scannedOn).toEqual(['wss://strfry.test', 'wss://khatru.test'])
    expect(net.reqs.some((q) => q.url === CANON && q.filters.some((f) => !f.ids))).toBe(false)
    // Paged until a page brought nothing new: the second, by `until`, only repeats the boundary second.
    const pages = net.reqs.filter((q) => q.url === 'strfry.test' && q.filters.some((f) => !f.ids))
    expect(pages.map((q) => q.filters[0].until)).toEqual([undefined, 1_795_000_200])
  })

  it('an empty answer from a relay that compares ids whole is read in full, and its matching cairn found', async () => {
    const r = await findGlyphs((onKhatru.id as string).slice(0, 12))
    expect(r?.byPrefix).toEqual([])
    expect(r?.matches.map((m) => m.event.id)).toEqual([onKhatru.id])
  })
})

describe('making a cairn, on connections that never sign in', () => {
  const URL = place('d4')

  it('publishes a throwaway-signed cairn to the canonical relay and the rest; the AUTH relay refuses and is never answered', async () => {
    const k = await makeCairn(URL)
    expect(k?.published).toBe(true)
    // Looked for any cairn for the place by #r first.
    expect(net.reqs.some((q) => q.url === CANON && q.filters.some((f) => JSON.stringify(f['#r']) === JSON.stringify([URL])))).toBe(true)
    const sentTo = net.events.filter((e) => e.id === k!.event.id).map((e) => e.url).sort()
    expect(sentTo).toEqual(['auth.test', 'khatru.test', CANON, 'strfry.test'])
  })

  it('if relay.onosendai.tech asks for a login, the cairn is not published and it says so', async () => {
    net.gated.add(CANON)
    expect(await makeCairn(URL)).toBeNull()
    expect(useCairns.getState().note?.words).toBe('The cairn was not published (relay.onosendai.tech asked for a login, and a cairn never logs in).')
    expect(useCairns.getState().known[URL]?.published).toBe(false)
  })

  it('reuses the cairn the canonical relay holds for the place: nothing is signed or sent', async () => {
    const k = await makeCairn(place('a1'))
    expect(k?.event.id).toBe(onCanon.id)
    expect(k?.published).toBe(true)
    expect(net.events).toEqual([])
  })

  it('one found only on strfry is resent, unchanged, before it counts', async () => {
    const k = await makeCairn(place('b2'))
    expect(k?.event.id).toBe(onStrfryOnly.id)
    expect(k?.published).toBe(true)
    expect(net.events.some((e) => e.url === CANON && e.id === onStrfryOnly.id)).toBe(true)
  })
})
