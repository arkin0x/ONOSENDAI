/**
 * cairns.test.ts: making a place's cairn and opening a /G/ link
 * (store/useCairns.ts). The signer is a throwaway key made here; the relays
 * are stubs; nothing is published.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import type { EventTemplate, NostrEvent } from '../../lib/events'
import { cairnTemplate, placeCairnUrl, validateCairn } from '../../lib/cairn'
import { findGlyphs, loadCairns, makeCairn, resetCairns, setCairnDeps, startGlyphRoute, stopGlyphLookup, useCairns, type CairnDeps } from '../useCairns'
import { useToast } from '../useToast'

const HEX = 'c'.repeat(63) + '0'
const URL = placeCairnUrl(HEX)

function memStorage(): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v) } }
}

interface World { deps: Partial<CairnDeps>; sk: Uint8Array; me: string; live: { on: boolean }; published: NostrEvent[]; signs: { n: number }; storage: ReturnType<typeof memStorage> }

function world(opts: { live?: boolean; onRelays?: NostrEvent[]; onCanonical?: string[]; publishOk?: boolean } = {}): World {
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  const live = { on: opts.live ?? true }
  const published: NostrEvent[] = []
  const signs = { n: 0 }
  const storage = memStorage()
  const deps: Partial<CairnDeps> = {
    self: () => me,
    live: () => live.on,
    sign: async (t: EventTemplate) => { signs.n++; return finalizeEvent({ ...t, tags: t.tags.map((x) => [...x]) }, sk) as unknown as NostrEvent },
    findOwn: vi.fn(async (pubkey: string, url: string) => {
      const events = (opts.onRelays ?? []).filter((e) => e.pubkey === pubkey && e.tags.some((t) => t[0] === 'r' && t[1] === url))
      return { events, onCanonical: opts.onCanonical ?? events.map((e) => e.id) }
    }),
    publish: vi.fn(async (ev: NostrEvent) => {
      if (opts.publishOk === false) return { ok: false as const, reason: 'relay.onosendai.tech did not take it' }
      published.push(ev)
      return { ok: true as const }
    }),
    now: () => 1_790_000_000_000,
    lookupMs: 25_000,
    storage,
    lookup: { relays: () => ['wss://stub'], page: async () => ({ answered: true, events: [] }), byPrefix: async () => [], verify: () => true },
  }
  return { deps, sk, me, live, published, signs, storage }
}

let w: World
beforeEach(() => { resetCairns() })
afterEach(() => { setCairnDeps(null); resetCairns() })

describe('makeCairn', () => {
  it('LIVE: signs the place\'s cairn with your signer, publishes it, and keeps it', async () => {
    w = world()
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k?.published).toBe(true)
    expect(w.published).toHaveLength(1)
    const ev = w.published[0]
    expect(ev.pubkey).toBe(w.me)
    expect(ev.kind).toBe(1738)
    expect(ev.content).toBe(URL)
    expect(ev.tags).toEqual([['r', URL], ['alt', `Cairn: ${URL}`]])
    expect(validateCairn(ev).ok).toBe(true)
    expect(useCairns.getState().known[URL]?.event.id).toBe(ev.id)
    expect(useCairns.getState().busy).toBeNull()
    // Kept on this device, under this identity.
    expect(JSON.parse(w.storage.map.get(`onosendai:cairns:${w.me}`)!).list[0].event.id).toBe(ev.id)
  })

  it('reuses your cairn for the same link: kept here, nothing is signed or sent again', async () => {
    w = world()
    setCairnDeps(w.deps)
    const first = await makeCairn(URL)
    const again = await makeCairn(URL)
    expect(again?.event.id).toBe(first?.event.id)
    expect(w.signs.n).toBe(1)
    expect(w.published).toHaveLength(1)
  })

  it('reuses your cairn for the same link found on the relays, the oldest, and signs nothing', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const older = finalizeEvent(cairnTemplate(URL, 100), sk) as unknown as NostrEvent
    const newer = finalizeEvent(cairnTemplate(URL, 200), sk) as unknown as NostrEvent
    const someoneElse = finalizeEvent(cairnTemplate(URL, 50), generateSecretKey()) as unknown as NostrEvent
    w = world({ onRelays: [newer, older, someoneElse] })
    setCairnDeps({ ...w.deps, self: () => me })
    const k = await makeCairn(URL)
    expect(k?.event.id).toBe(older.id)
    expect(k?.published).toBe(true)
    expect(w.signs.n).toBe(0)
    expect(w.published).toHaveLength(0)
  })

  it('one of yours found elsewhere but not on the canonical relay is sent there as it is before it counts', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const elsewhere = finalizeEvent(cairnTemplate(URL, 100), sk) as unknown as NostrEvent
    w = world({ onRelays: [elsewhere], onCanonical: [] })
    setCairnDeps({ ...w.deps, self: () => me })
    const k = await makeCairn(URL)
    expect(k?.event.id).toBe(elsewhere.id)
    expect(k?.published).toBe(true)
    expect(w.signs.n).toBe(0)
    expect(w.published).toEqual([elsewhere])
  })

  it('one found elsewhere that the canonical relay then refuses stays unpublished, to send again', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const elsewhere = finalizeEvent(cairnTemplate(URL, 100), sk) as unknown as NostrEvent
    w = world({ onRelays: [elsewhere], onCanonical: [], publishOk: false })
    setCairnDeps({ ...w.deps, self: () => me })
    expect(await makeCairn(URL)).toBeNull()
    expect(useCairns.getState().known[URL]).toEqual({ event: elsewhere, published: false })
    expect(w.signs.n).toBe(0)
  })

  it('LOCAL: asks no relay, signs and keeps it, marked unpublished, and sends nothing', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const onRelay = finalizeEvent(cairnTemplate(URL, 100), sk) as unknown as NostrEvent
    w = world({ live: false, onRelays: [onRelay] })
    setCairnDeps({ ...w.deps, self: () => me, sign: async (t: EventTemplate) => { w.signs.n++; return finalizeEvent({ ...t, tags: t.tags.map((x) => [...x]) }, sk) as unknown as NostrEvent } })
    const k = await makeCairn(URL)
    expect(w.deps.findOwn).not.toHaveBeenCalled()
    expect(k?.published).toBe(false)
    expect(k?.event.id).not.toBe(onRelay.id)
    expect(w.published).toHaveLength(0)
    // LOCAL again: nothing more happens.
    await makeCairn(URL)
    expect(w.signs.n).toBe(1)
    expect(w.published).toHaveLength(0)
  })

  it('LIVE later: the same signed cairn goes out, never signed again, so its glyphs never change', async () => {
    w = world({ live: false })
    setCairnDeps(w.deps)
    const local = await makeCairn(URL)
    w.live.on = true
    const sent = await makeCairn(URL)
    expect(sent?.published).toBe(true)
    expect(sent?.event.id).toBe(local?.event.id)
    expect(w.signs.n).toBe(1)
    expect(w.published.map((e) => e.id)).toEqual([local!.event.id])
  })

  it('a refusal is said in a sentence, and the signed cairn is kept to send again', async () => {
    w = world({ publishOk: false })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k).toBeNull()
    expect(useCairns.getState().note).toEqual({ url: URL, words: 'The cairn was not published (relay.onosendai.tech did not take it).' })
    expect(useCairns.getState().known[URL]?.published).toBe(false)
  })

  it('a signer that refuses leaves nothing kept', async () => {
    w = world()
    setCairnDeps({ ...w.deps, sign: async () => { throw new Error('rejected') } })
    expect(await makeCairn(URL)).toBeNull()
    expect(useCairns.getState().note?.words).toBe('Your signer did not sign the cairn: rejected')
    expect(useCairns.getState().known[URL]).toBeUndefined()
  })

  it('each identity has its own: another key does not see yours', async () => {
    w = world()
    setCairnDeps(w.deps)
    await makeCairn(URL)
    loadCairns('f'.repeat(64))
    expect(useCairns.getState().known[URL]).toBeUndefined()
    loadCairns(w.me)
    expect(useCairns.getState().known[URL]?.published).toBe(true)
  })
})

describe('the /G/ link (startGlyphRoute)', () => {
  it('opens GLYPHS on the prefix, looks it up, and puts the address back to the root', async () => {
    w = world()
    const page = vi.fn(async () => ({ answered: true, events: [] as NostrEvent[] }))
    setCairnDeps({ ...w.deps, lookup: { relays: () => ['wss://stub'], page, byPrefix: async () => [], verify: () => true } })
    const replaceState = vi.fn()
    const opened = startGlyphRoute({ pathname: '/G/50E4E5E0EC93', search: '?x=1', hash: '' }, { replaceState })
    expect(opened).toBe(true)
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?x=1')
    expect(useCairns.getState().lookup.open).toBe(true)
    expect(useCairns.getState().lookup.hex).toBe('50e4e5e0ec93')
    await vi.waitFor(() => expect(useCairns.getState().lookup.status).toBe('done'))
    expect(page).toHaveBeenCalled()
  })

  it('a /G/ with no prefix says so and goes home; any other path is left alone', () => {
    const replaceState = vi.fn()
    const show = vi.spyOn(useToast.getState(), 'show')
    expect(startGlyphRoute({ pathname: '/G/abc', search: '', hash: '' }, { replaceState })).toBe(true)
    expect(replaceState).toHaveBeenCalledWith(null, '', '/')
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ label: 'Not a cairn' }))
    expect(useCairns.getState().lookup.open).toBe(false)
    expect(startGlyphRoute({ pathname: '/C/abc', search: '', hash: '' }, { replaceState })).toBe(false)
    show.mockRestore()
  })

  it('a newer search replaces an older one\'s answer', async () => {
    w = world()
    let release: (() => void) | null = null
    const slow = new Promise<void>((r) => { release = r })
    setCairnDeps({
      ...w.deps,
      lookup: {
        relays: () => ['wss://stub'],
        page: async (_url, f) => { if (f.limit && !f.until && useCairns.getState().lookup.forHex === 'aaaaaaaaaaaa') await slow; return { answered: true, events: [] } },
        byPrefix: async () => [],
        verify: () => true,
      },
    })
    const first = findGlyphs('aaaaaaaaaaaa')
    const second = findGlyphs('bbbbbbbbbbbb')
    await second
    release!()
    await first
    expect(useCairns.getState().lookup.forHex).toBe('bbbbbbbbbbbb')
    expect(useCairns.getState().lookup.result?.prefix).toBe('bbbbbbbbbbbb')
  })

  it('a lookup stopped by hand ends at once and shows nothing', async () => {
    w = world()
    setCairnDeps({
      ...w.deps,
      lookup: { relays: () => ['wss://stub'], page: () => new Promise(() => {}), byPrefix: async () => [], verify: () => true },
    })
    const run = findGlyphs('aaaaaaaaaaaa')
    expect(useCairns.getState().lookup.status).toBe('searching')
    stopGlyphLookup()
    expect(await run).toBeNull()
    expect(useCairns.getState().lookup).toMatchObject({ status: 'idle', forHex: null, result: null })
  })

  it('a lookup that runs past its time ends with what it found, and says it was cut', async () => {
    w = world()
    setCairnDeps({
      ...w.deps,
      lookupMs: 20,
      lookup: { relays: () => ['wss://hung'], page: () => new Promise(() => {}), byPrefix: async (urls) => urls.map((url) => ({ url, outcome: 'refused' as const, events: [] })), verify: () => true },
    })
    const r = await findGlyphs('aaaaaaaaaaaa')
    expect(r?.cut).toBe(true)
    expect(r?.silent).toEqual(['wss://hung'])
    expect(useCairns.getState().lookup.status).toBe('done')
    expect(useCairns.getState().lookup.result?.cut).toBe(true)
  })
})
