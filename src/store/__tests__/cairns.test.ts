/**
 * cairns.test.ts: making a place's cairn and opening a /G/ link
 * (store/useCairns.ts). Every cairn is signed by a throwaway key; your signer
 * is a stub that fails the test if asked; the relays are stubs; nothing is
 * published.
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

import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import type { NostrEvent } from '../../lib/events'
import { cairnTemplate, placeCairnUrl, validateCairn } from '../../lib/cairn'
import { verifyFresh } from '../../lib/cairnLookup'
import { findGlyphs, loadCairns, makeCairn, resetCairns, setCairnDeps, startGlyphRoute, stopGlyphLookup, useCairns, type CairnDeps } from '../useCairns'
import { useCyberspace } from '../useCyberspace'
import { useToast } from '../useToast'

const HEX = 'c'.repeat(63) + '0'
const URL = placeCairnUrl(HEX)
const URL2 = placeCairnUrl('d'.repeat(63) + '0')

function memStorage(): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v) } }
}

interface World { deps: Partial<CairnDeps>; live: { on: boolean }; published: NostrEvent[]; keys: Uint8Array[]; findAny: ReturnType<typeof vi.fn>; storage: ReturnType<typeof memStorage> }

/** A cairn someone made before, on the relays: signed by a key of its own. */
const madeBefore = (url: string, at: number, sk = generateSecretKey()): NostrEvent => finalizeEvent(cairnTemplate(url, at), sk) as unknown as NostrEvent

function world(opts: { live?: boolean; onRelays?: NostrEvent[]; onCanonical?: string[]; publishOk?: boolean } = {}): World {
  const live = { on: opts.live ?? true }
  const published: NostrEvent[] = []
  const keys: Uint8Array[] = []
  const storage = memStorage()
  const findAny = vi.fn(async (url: string) => {
    const events = (opts.onRelays ?? []).filter((e) => e.tags.some((t) => t[0] === 'r' && t[1] === url))
    return { events, onCanonical: opts.onCanonical ?? events.map((e) => e.id) }
  })
  const deps: Partial<CairnDeps> = {
    live: () => live.on,
    newKey: () => { const k = generateSecretKey(); keys.push(k); return k },
    findAny,
    publish: vi.fn(async (ev: NostrEvent) => {
      if (opts.publishOk === false) return { ok: false as const, reason: 'relay.onosendai.tech did not take it' }
      published.push(ev)
      return { ok: true as const }
    }),
    now: () => 1_790_000_000_000,
    lookupMs: 25_000,
    storage,
    lookup: { relays: () => ['wss://stub'], page: async () => ({ answered: true, events: [] }), byPrefix: async () => [], verify: verifyFresh },
  }
  return { deps, live, published, keys, findAny, storage }
}

let w: World
let signerCalls: ReturnType<typeof vi.fn>
beforeEach(() => {
  resetCairns()
  // Your signer: MAKE CAIRN must never reach it.
  signerCalls = vi.fn(async () => { throw new Error('the signer was asked') })
  useCyberspace.setState({ signEvent: signerCalls } as never)
})
afterEach(() => { setCairnDeps(null); resetCairns() })

describe('makeCairn: a throwaway key, never your signer', () => {
  it('LIVE: signs the place\'s cairn with a key made for it, publishes it, keeps it, and forgets the key', async () => {
    w = world()
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k?.published).toBe(true)
    expect(w.published).toHaveLength(1)
    const ev = w.published[0]
    expect(ev.kind).toBe(1738)
    expect(ev.content).toBe(URL)
    // r and alt only: no p tag, nothing that names anyone.
    expect(ev.tags).toEqual([['r', URL], ['alt', `Cairn: ${URL}`]])
    expect(validateCairn(ev).ok).toBe(true)
    expect(useCairns.getState().known[URL]?.event.id).toBe(ev.id)
    expect(useCairns.getState().busy).toBeNull()
    expect(signerCalls).not.toHaveBeenCalled()
    // The key that signed it is wiped, and never stored.
    expect(w.keys).toHaveLength(1)
    expect(w.keys[0].every((b) => b === 0)).toBe(true)
    const kept = w.storage.map.get('onosendai:cairns')!
    expect(JSON.parse(kept).list[0].event.id).toBe(ev.id)
    expect(Object.keys(JSON.parse(kept).list[0]).sort()).toEqual(['event', 'published'])
  })

  it('two places, two different keys', async () => {
    w = world()
    setCairnDeps(w.deps)
    const a = await makeCairn(URL)
    const b = await makeCairn(URL2)
    expect(a?.event.pubkey).toBeTruthy()
    expect(a?.event.pubkey).not.toBe(b?.event.pubkey)
    expect(signerCalls).not.toHaveBeenCalled()
  })

  it('LOCAL: reads no relay, signs with a throwaway key, keeps it unpublished, sends nothing', async () => {
    w = world({ live: false, onRelays: [madeBefore(URL, 100)] })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(w.findAny).not.toHaveBeenCalled()
    expect(k?.published).toBe(false)
    expect(w.published).toHaveLength(0)
    expect(signerCalls).not.toHaveBeenCalled()
    // LOCAL again: nothing more happens.
    await makeCairn(URL)
    expect(w.keys).toHaveLength(1)
    expect(w.findAny).not.toHaveBeenCalled()
  })

  it('LIVE later: the same signed cairn goes out, never signed again, so its glyphs never change', async () => {
    w = world({ live: false })
    setCairnDeps(w.deps)
    const local = await makeCairn(URL)
    w.live.on = true
    const sent = await makeCairn(URL)
    expect(sent?.published).toBe(true)
    expect(sent?.event.id).toBe(local?.event.id)
    expect(w.keys).toHaveLength(1)
    expect(w.published.map((e) => e.id)).toEqual([local!.event.id])
  })

  it('the same place again: kept here, nothing is signed or sent again', async () => {
    w = world()
    setCairnDeps(w.deps)
    const first = await makeCairn(URL)
    const again = await makeCairn(URL)
    expect(again?.event.id).toBe(first?.event.id)
    expect(w.keys).toHaveLength(1)
    expect(w.published).toHaveLength(1)
  })
})

describe('makeCairn: one cairn per place, for everyone', () => {
  it('reuses any valid cairn for the place found on the relays by #r: the oldest, the lowest id on a tie; nothing is signed', async () => {
    const a = madeBefore(URL, 100)
    const b = madeBefore(URL, 100)
    const newer = madeBefore(URL, 200)
    const other = madeBefore(URL2, 50)
    const [first] = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1))
    w = world({ onRelays: [newer, b, a, other] })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(w.findAny).toHaveBeenCalledWith(URL)
    expect(k?.event.id).toBe(first.id)
    expect(k?.published).toBe(true)
    expect(w.keys).toHaveLength(0)
    expect(w.published).toHaveLength(0)
  })

  it('a found cairn that does not check out (forged, or not a cairn for the place) is passed over', async () => {
    const real = madeBefore(URL, 300)
    const forged = { ...madeBefore(URL, 100), content: `${URL} x` }
    const wrongAlt = finalizeEvent({ ...cairnTemplate(URL, 50), tags: [['r', URL], ['alt', 'nope']] }, generateSecretKey()) as unknown as NostrEvent
    w = world({ onRelays: [forged, wrongAlt, real] })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k?.event.id).toBe(real.id)
  })

  it('one found elsewhere but not on the canonical relay is sent there as it is before it counts', async () => {
    const elsewhere = madeBefore(URL, 100)
    w = world({ onRelays: [elsewhere], onCanonical: [] })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k?.event.id).toBe(elsewhere.id)
    expect(k?.published).toBe(true)
    expect(w.keys).toHaveLength(0)
    expect(w.published).toEqual([elsewhere])
  })

  it('one found elsewhere that the canonical relay then refuses stays unpublished, to send again', async () => {
    const elsewhere = madeBefore(URL, 100)
    w = world({ onRelays: [elsewhere], onCanonical: [], publishOk: false })
    setCairnDeps(w.deps)
    expect(await makeCairn(URL)).toBeNull()
    expect(useCairns.getState().known[URL]).toEqual({ event: elsewhere, published: false })
    expect(w.keys).toHaveLength(0)
  })

  it('a refusal is said in a sentence, and the signed cairn is kept to send again', async () => {
    w = world({ publishOk: false })
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    expect(k).toBeNull()
    expect(useCairns.getState().note).toEqual({ url: URL, words: 'The cairn was not published (relay.onosendai.tech did not take it).' })
    expect(useCairns.getState().known[URL]?.published).toBe(false)
  })

  it('a stale per-identity list from before (onosendai:cairns:<pubkey>) is ignored, without errors', async () => {
    const sk = generateSecretKey()
    const old = madeBefore(URL, 100, sk)
    w = world({ onRelays: [] })
    w.storage.setItem(`onosendai:cairns:${old.pubkey}`, JSON.stringify({ v: 1, list: [{ event: old, published: true }] }))
    w.storage.setItem('onosendai:cairns:' + 'f'.repeat(64), '{not json')
    setCairnDeps(w.deps)
    loadCairns()
    expect(useCairns.getState().known).toEqual({})
    const k = await makeCairn(URL)
    expect(k?.event.id).not.toBe(old.id)
    expect(k?.event.pubkey).not.toBe(old.pubkey)
    expect(w.keys).toHaveLength(1)
  })

  it('near-miss forms of the place\'s URL never count as its cairn, on the relays or on this device', async () => {
    const path = URL.replace('https://www.onosendai.tech', '')
    const nearMisses = [
      `${URL}/`,
      `https://www.onosendai.tech${path.toUpperCase()}`,
      `https://onosendai.tech${path}`,
      `https://WWW.ONOSENDAI.TECH${path}`,
      `http://www.onosendai.tech${path}`,
    ]
    const near = nearMisses.map((u, i) => madeBefore(u, 10 + i))
    w = world()
    // The relays send them whatever the filter: only the exact URL may be taken.
    w.findAny.mockImplementation(async () => ({ events: near, onCanonical: near.map((e) => e.id) }))
    setCairnDeps(w.deps)
    // And this device keeps one of them already.
    w.storage.setItem('onosendai:cairns', JSON.stringify({ v: 1, list: [{ event: near[0], published: true }] }))
    const k = await makeCairn(URL)
    expect(near.map((e) => e.id)).not.toContain(k?.event.id)
    expect(k?.event.tags).toEqual([['r', URL], ['alt', `Cairn: ${URL}`]])
    expect(w.keys).toHaveLength(1)
  })

  it('the device keeps one list, whoever is signed in, read once', async () => {
    w = world()
    setCairnDeps(w.deps)
    const k = await makeCairn(URL)
    resetCairns()
    loadCairns()
    expect(useCairns.getState().known[URL]?.event.id).toBe(k?.event.id)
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
