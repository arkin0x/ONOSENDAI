/**
 * savedGlyphs.test.tsx - SAVED after the owner's list of 2026-12-19:
 *
 * - the saves stand in a band of their own, apart from the tabs, and SAVE
 *   THIS CHUNK wears the box;
 * - a saved place's row has GLYPH left of VIEW, and no shortened axes;
 * - GLYPH finds or makes the place's cairn exactly as the View panel's COORD
 *   GLYPH does (store/useCairns.ts): one already on the relays is used as it
 *   is (the oldest), a new one is signed by a key of its own, and your signer
 *   is never asked; in LOCAL nothing is asked or sent;
 * - the cairn's id is kept on the place, and its glyphs, their bytes and the
 *   download mark stand in a strip under the row;
 * - a saved chunk has the same GLYPH, for the /C/ link of its centre, which a
 *   reader opens as any place.
 *
 * The relays are stubs and the signer fails the test if asked: nothing is
 * published.
 */

import '../../test/quietClock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

// The clipboard: what a tap on the glyphs puts there.
const copiedTexts: string[] = []
vi.mock('../../lib/copyText', () => ({ copyText: async (t: string) => { copiedTexts.push(t); return true } }))

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { SavedChunks } from '../SavedChunks'
import { chunkGlyphUrl, closeGlyphs, placeGlyphUrl } from '../SavedGlyph'
import { closeSavedChunks, openSaved } from '../savedChunksUi'
import { useCyberspace } from '../../store/useCyberspace'
import { useStarred } from '../../store/useStarred'
import { useTerrain } from '../../store/useTerrain'
import { useToast } from '../../store/useToast'
import { resetCairns, setCairnDeps, useCairns, type CairnDeps } from '../../store/useCairns'
import { resetStarredChunks, setStarredDeps, starChunk } from '../../store/starredChunks'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { chunkKey, type ChunkBase } from '../../lib/terrain/coords'
import { cairnPlace, cairnTemplate, matchCairns, validateCairn } from '../../lib/cairn'
import { verifyFresh } from '../../lib/cairnLookup'
import { coordPlace } from '../../lib/coordRoute'
import { axesLabel, placeSpot } from '../../lib/starred'
import type { NostrEvent } from '../../lib/events'
import type { ChunkSnapshot } from '../../lib/starredChunksRecord'

const ME_SK = generateSecretKey()
const ME = getPublicKey(ME_SK)
const BASE: ChunkBase = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 }
const HEAD = { x: BASE.x + 16n, y: BASE.y + 16n, z: BASE.z + 16n }
const at = (dx: number, dy: number, dz: number, plane = 0): string => chunkKey({ x: BASE.x + BigInt(dx * 32), y: BASE.y + BigInt(dy * 32), z: BASE.z + BigInt(dz * 32), plane })
const snap = (): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: [[42, 2, 0, 1], [7, 40, 3, 0]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
const cls = (h: Host): string => String(h.props.className ?? '')
const has = (h: Host, c: string): boolean => cls(h).split(' ').includes(c)
const find = (m: Mounted, c: string): Host[] => m.all().filter((h) => has(h, c))
const under = (h: Host): Host[] => { const out: Host[] = []; const walk = (x: Host | string): void => { if (typeof x === 'string') return; out.push(x); x.children.forEach(walk) }; walk(h); return out }
const label = (h: Host): string => String(h.props['aria-label'] ?? '')
/** Press the button whose label matches, as a tap does. */
async function tap(m: Mounted, re: RegExp): Promise<void> {
  const b = m.all().find((h) => h.type === 'button' && re.test(label(h)))
  if (!b) throw new Error(`no button labelled ${String(re)}`)
  if (b.props.disabled) throw new Error(`${label(b)} is disabled`)
  ;(b.props.onClick as () => void)()
  await settled(30)
}

/** A cairn someone made before, signed by a key of its own. */
const madeBefore = (url: string, atS: number): NostrEvent => finalizeEvent(cairnTemplate(url, atS), generateSecretKey()) as unknown as NostrEvent

interface World { deps: Partial<CairnDeps>; live: { on: boolean }; published: NostrEvent[]; keys: number; findAny: ReturnType<typeof vi.fn>; findById: ReturnType<typeof vi.fn>; publish: ReturnType<typeof vi.fn> }
function world(opts: { live?: boolean; onRelays?: NostrEvent[]; offCanonical?: boolean; publishOk?: boolean } = {}): World {
  const w: World = { deps: {}, live: { on: opts.live ?? true }, published: [], keys: 0, findAny: vi.fn(), findById: vi.fn(), publish: vi.fn() }
  w.findById = vi.fn(async (id: string) => {
    const events = (opts.onRelays ?? []).filter((e) => e.id === id)
    return { events, onCanonical: events.length > 0 && !opts.offCanonical }
  })
  w.findAny = vi.fn(async (url: string) => {
    const events = (opts.onRelays ?? []).filter((e) => e.tags.some((t) => t[0] === 'r' && t[1] === url))
    return { events, onCanonical: events.map((e) => e.id) }
  })
  w.publish = vi.fn(async (ev: NostrEvent) => {
    if (opts.publishOk === false) return { ok: false as const, reason: 'the relay did not take it' }
    w.published.push(ev)
    return { ok: true as const }
  })
  const mem = new Map<string, string>()
  w.deps = {
    live: () => w.live.on,
    newKey: () => { w.keys++; return generateSecretKey() },
    findAny: w.findAny as unknown as CairnDeps['findAny'],
    findById: w.findById as unknown as CairnDeps['findById'],
    publish: w.publish as unknown as CairnDeps['publish'],
    now: () => 1_790_000_000_000,
    lookupMs: 25_000,
    storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v) } },
    lookup: { relays: () => ['wss://stub'], page: async () => ({ answered: true, events: [] }), byPrefix: async () => [], verify: verifyFresh },
  }
  setCairnDeps(w.deps)
  return w
}

let signer: ReturnType<typeof vi.fn>
beforeEach(() => {
  resetCairns()
  closeGlyphs()
  copiedTexts.length = 0
  resetStarredChunks()
  setStarredDeps({ self: () => ME, live: () => false, storage: null, prefs: null })
  useStarred.setState({ places: [], removed: null, selected: null })
  // Your signer: GLYPH must never reach it.
  signer = vi.fn(async () => { throw new Error('the signer was asked') })
  useCyberspace.setState({ walking: false, position: HEAD, cursor: HEAD, headPlane: 0, plane: 0, anchorPlane: 0, pubkey: ME, signEvent: signer } as never)
  useTerrain.setState({ active: true, loading: false, sheet: false, surveying: [], inventory: emptyInventory() })
  useToast.setState({ toast: null } as never)
})
afterEach(() => {
  closeSavedChunks()
  setCairnDeps(null)
  resetCairns()
  resetStarredChunks()
  setStarredDeps(null)
  useStarred.setState({ places: [], removed: null, selected: null })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
})

/** Two saved places: a nicknamed one far off, and one with no nickname. */
function twoPlaces(): void {
  const s = useStarred.getState()
  s.add(placeSpot({ x: HEAD.x + 4000n, y: HEAD.y, z: HEAD.z - 9000n }, 0), 7)
  s.add(placeSpot({ x: HEAD.x - 77000n, y: HEAD.y + 5n, z: HEAD.z }, 1), 7)
  s.rename(useStarred.getState().places[0], 'Old rig')
}

describe('SAVED\'s top: the saves in a band of their own, the tabs apart', () => {
  it('the band holds SAVE THIS CHUNK and SAVE THIS COORD and nothing else; the tabs stand outside it, after it', async () => {
    world()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      const [top] = find(m, 'saved-top')
      const kids = top.children.filter((c): c is Host => typeof c !== 'string')
      expect(kids.map(cls)).toEqual(['saved-band', 'saved-tabs'])
      const [band, tabs] = kids
      expect(under(band).filter((h) => h.type === 'button').map(textOf)).toEqual(['SAVE THIS CHUNK', 'SAVE THIS COORD'])
      expect(under(band).some((h) => h.props.role === 'tab')).toBe(false)
      expect(under(tabs).filter((h) => h.type === 'button').map((h) => h.props.role)).toEqual(['tab', 'tab'])
      expect(under(tabs).filter((h) => h.type === 'button').map(textOf)).toEqual(['CHUNKS', 'PLACES'])
    } finally { await m.unmount() }
  })

  it('SAVE THIS CHUNK wears the lucide box, saved or not; SAVE THIS COORD keeps its pin', async () => {
    world()
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      const icon = (words: string): string => cls(under(m.buttons(words)[0]).find((h) => h.type === 'svg')!)
      expect(icon('SAVE THIS CHUNK')).toContain('lucide-box')
      expect(icon('SAVE THIS CHUNK')).not.toContain('lucide-star')
      expect(icon('SAVE THIS COORD')).toContain('lucide-map-pin')
      await m.press('SAVE THIS CHUNK')
      expect(icon('REMOVE THIS CHUNK')).toContain('lucide-box')
    } finally { await m.unmount() }
  })
})

describe('a saved place\'s row', () => {
  it('says its name and when it was saved: the shortened axes are gone, named or not', async () => {
    world()
    twoPlaces()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      expect(find(m, 'saved-row__sub')).toEqual([])
      const [named, bare] = useStarred.getState().places
      const rows = find(m, 'saved-row--place')
      expect(rows).toHaveLength(2)
      const namedRow = rows.find((r) => textOf(r).includes('Old rig'))!
      // The three shortened numbers that stood under the nickname.
      expect(named.label).toBe(axesLabel(named.input))
      expect(textOf(namedRow)).not.toContain(named.label)
      for (const part of named.label.split(', ')) expect(textOf(namedRow)).not.toContain(part)
      // A place with no nickname is still named by its label, once, and its long coordinate is not written under it.
      const bareRow = rows.find((r) => r !== namedRow)!
      expect(textOf(bareRow).split(bare.label)).toHaveLength(2)
      expect(textOf(bareRow)).not.toContain(bare.input)
      for (const r of rows) expect(under(r).filter((h) => has(h, 'saved-row__date')).map(textOf)).toEqual([expect.stringMatching(/^Saved /)])
      // The whole coordinate is still there on hover.
      expect(String(namedRow.props.title)).toContain(named.input)
    } finally { await m.unmount() }
  })

  it('GLYPH stands left of VIEW, and a place with no cairn has no strip', async () => {
    world()
    twoPlaces()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      for (const item of find(m, 'saved-item')) {
        const acts = under(item).filter((h) => h.type === 'button' && has(h, 'saved-act--row'))
        expect(acts.map((h) => textOf(h))).toEqual(['TARGET', 'GLYPH', 'VIEW'])
        expect(label(acts[1])).toMatch(/^Make glyphs for /)
        // It shows and hides its strip: aria-expanded says which, never aria-pressed.
        expect(acts[1].props['aria-pressed']).toBeUndefined()
        expect(acts[1].props['aria-expanded']).toBe(false)
      }
      expect(find(m, 'saved-glyph')).toEqual([])
    } finally { await m.unmount() }
  })
})

describe('GLYPH on a saved place', () => {
  it('uses the cairn already on the relays, the oldest: nothing is signed, nothing is published, and its id is kept on the place', async () => {
    twoPlaces()
    const place = useStarred.getState().places[0]
    const url = placeGlyphUrl(place)!
    expect(url).toMatch(/^https:\/\/www\.onosendai\.tech\/C\/[0-9a-f]{64}$/)
    const older = madeBefore(url, 1_700_000_000)
    const newer = madeBefore(url, 1_750_000_000)
    const w = world({ onRelays: [newer, older, madeBefore('https://www.onosendai.tech/C/' + 'e'.repeat(64), 1_600_000_000)] })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for Old rig$/)
      expect(w.findAny).toHaveBeenCalledWith(url)
      expect(w.keys).toBe(0)
      expect(w.publish).not.toHaveBeenCalled()
      expect(signer).not.toHaveBeenCalled()
      expect(useStarred.getState().places[0]).toMatchObject({ nickname: 'Old rig', glyph: older.id })
      expect(useStarred.getState().places[1].glyph).toBeUndefined()
      // The strip under that row alone: the six bytes, each under its glyph, and the download mark.
      const strips = find(m, 'saved-glyph')
      expect(strips).toHaveLength(1)
      expect(label(strips[0])).toBe(`Glyphs for Old rig: ${older.id.slice(0, 12)}`)
      expect(under(strips[0]).filter((h) => h.type === 'code').map(textOf)).toEqual(older.id.slice(0, 12).match(/../g))
      expect(under(strips[0]).filter((h) => h.type === 'svg' && has(h, 'glyphrow'))).toHaveLength(1)
      expect(textOf(strips[0])).not.toContain('LOCAL')
      const [copy, save] = under(strips[0]).filter((h) => h.type === 'button')
      expect([copy, save].map(label)).toEqual(['Copy the link to the glyphs for Old rig', 'Download a picture of the glyphs for Old rig'])
      expect(cls(under(save).find((h) => h.type === 'svg')!)).toContain('lucide-download')
      expect(save.props.disabled).toBe(false)
      // GLYPH, still left of VIEW, wears the pressed look while its strip is shown.
      const acts = (): Host[] => under(find(m, 'saved-item').find((i) => textOf(i).includes('Old rig'))!).filter((h) => h.type === 'button' && has(h, 'saved-act--row'))
      expect(acts().map(label)).toEqual(['Target Old rig', 'Hide the glyphs for Old rig', 'View Old rig'])
      expect(acts()[1].props['aria-expanded']).toBe(true)
      expect(has(acts()[1], 'is-on')).toBe(true)
      // A tap on the glyphs copies the /G/ link on the canonical site; the bytes' line says so, then the bytes are back.
      expect(copy.props.disabled).toBe(false)
      ;(copy.props.onClick as () => void)()
      await settled(20)
      expect(copiedTexts).toEqual([`https://www.onosendai.tech/G/${older.id.slice(0, 12)}`])
      expect(textOf(find(m, 'saved-glyph')[0])).toContain('link copied')
      expect(under(find(m, 'saved-glyph')[0]).filter((h) => h.type === 'code')).toEqual([])
      await new Promise((r) => setTimeout(r, 1300))
      expect(textOf(find(m, 'saved-glyph')[0])).not.toContain('link copied')
      expect(under(find(m, 'saved-glyph')[0]).filter((h) => h.type === 'code')).toHaveLength(6)
      // Copied twice in a row: the first copy's timer does not cut the second's words short.
      ;(copy.props.onClick as () => void)()
      await new Promise((r) => setTimeout(r, 700))
      ;(copy.props.onClick as () => void)()
      await new Promise((r) => setTimeout(r, 700))
      expect(textOf(find(m, 'saved-glyph')[0])).toContain('link copied')
      // GLYPH again hides the strip and keeps the cairn: gold, not pressed, and no relay is asked.
      await tap(m, /^Hide the glyphs for Old rig$/)
      expect(find(m, 'saved-glyph')).toEqual([])
      expect(find(m, 'has-glyph')).toEqual([])
      expect(useStarred.getState().places[0].glyph).toBe(older.id)
      expect(acts().map(label)).toEqual(['Target Old rig', 'Show the glyphs for Old rig', 'View Old rig'])
      expect(acts()[1].props['aria-expanded']).toBe(false)
      expect(has(acts()[1], 'is-on')).toBe(false)
      expect(has(acts()[1], 'is-kept')).toBe(true)
      // And again shows the same cairn: nothing looked for, nothing signed, nothing sent.
      await tap(m, /^Show the glyphs for Old rig$/)
      expect(label(find(m, 'saved-glyph')[0])).toBe(`Glyphs for Old rig: ${older.id.slice(0, 12)}`)
      expect(w.findAny).toHaveBeenCalledTimes(1)
      expect(w.findById).not.toHaveBeenCalled()
      expect(w.keys).toBe(0)
      expect(w.publish).not.toHaveBeenCalled()
      expect(signer).not.toHaveBeenCalled()
      expect(useStarred.getState().places[0].glyph).toBe(older.id)
      // Shut and opened again, SAVED starts with every strip hidden; the cairn is still the place's.
      closeSavedChunks()
      await settled()
      openSaved('places')
      await settled()
      expect(find(m, 'saved-glyph')).toEqual([])
      expect(acts().map(label)).toEqual(['Target Old rig', 'Show the glyphs for Old rig', 'View Old rig'])
      expect(useStarred.getState().places[0].glyph).toBe(older.id)
    } finally { await m.unmount() }
  })

  it('with none on the relays, a new one is signed by a key of its own: never your key, never your signer', async () => {
    twoPlaces()
    const w = world()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for Old rig$/)
      expect(w.keys).toBe(1)
      expect(w.published).toHaveLength(1)
      const ev = w.published[0]
      expect(ev.pubkey).not.toBe(ME)
      expect(ev.tags).toEqual([['r', placeGlyphUrl(useStarred.getState().places[0])], ['alt', `Cairn: ${placeGlyphUrl(useStarred.getState().places[0])}`]])
      expect(validateCairn(ev).ok).toBe(true)
      expect(signer).not.toHaveBeenCalled()
      expect(useStarred.getState().places[0].glyph).toBe(ev.id)
      // The other place: another cairn, another key.
      const other = useStarred.getState().places[1]
      await tap(m, /^Make glyphs for /)
      expect(w.keys).toBe(2)
      expect(w.published[1].pubkey).not.toBe(ev.pubkey)
      expect(useStarred.getState().places.find((p) => p.input === other.input)?.glyph).toBe(w.published[1].id)
      expect(find(m, 'saved-glyph')).toHaveLength(2)
      expect(signer).not.toHaveBeenCalled()
    } finally { await m.unmount() }
  })

  it('LOCAL: no relay is asked or told; the glyphs are kept and marked LOCAL, and GLYPH sends the same cairn once LIVE', async () => {
    twoPlaces()
    const w = world({ live: false })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for Old rig$/)
      expect(w.findAny).not.toHaveBeenCalled()
      expect(w.publish).not.toHaveBeenCalled()
      expect(signer).not.toHaveBeenCalled()
      const id = useStarred.getState().places[0].glyph!
      expect(id).toMatch(/^[0-9a-f]{64}$/)
      expect(textOf(find(m, 'saved-glyph')[0])).toContain('LOCAL')
      // While LOCAL the picture, which prints the /G/ link, is not offered: the link would find nothing.
      const save = (): Host => under(find(m, 'saved-glyph')[0]).filter((h) => h.type === 'button')[1]
      const copy = (): Host => under(find(m, 'saved-glyph')[0]).filter((h) => h.type === 'button')[0]
      expect(save().props.disabled).toBe(true)
      expect(copy().props.disabled).toBe(true)
      w.live.on = true
      // Hiding sends nothing; showing it again sends the cairn it holds unsent.
      await tap(m, /^Hide the glyphs for Old rig$/)
      expect(w.publish).not.toHaveBeenCalled()
      await tap(m, /^Show the glyphs for Old rig$/)
      expect(w.published.map((e) => e.id)).toEqual([id])
      expect(w.keys).toBe(1)
      expect(useStarred.getState().places[0].glyph).toBe(id)
      expect(textOf(find(m, 'saved-glyph')[0])).not.toContain('LOCAL')
      expect(save().props.disabled).toBe(false)
      expect(copy().props.disabled).toBe(false)
      expect(signer).not.toHaveBeenCalled()
    } finally { await m.unmount() }
  })

  // Review of #1359: a place that names a cairn keeps that cairn, whatever this device holds.
  describe('a place that already names a cairn this device does not hold', () => {
    /** The place Old rig, naming `ev` as its cairn, on a device that has never seen it. */
    const naming = (ev: NostrEvent): void => { useStarred.getState().setGlyph(useStarred.getState().places[0], ev.id) }

    it('shows its glyphs from the id alone, marked LOCAL, the picture off: nothing says it is on the relay', async () => {
      twoPlaces()
      const mine = madeBefore(placeGlyphUrl(useStarred.getState().places[0])!, 1_700_000_000)
      naming(mine)
      world({ live: false })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        // Hidden until GLYPH is pressed, as every strip is when SAVED opens.
        expect(find(m, 'saved-glyph')).toEqual([])
        await tap(m, /^Show the glyphs for Old rig$/)
        const [strip] = find(m, 'saved-glyph')
        expect(under(strip).filter((h) => h.type === 'code').map(textOf).join('')).toBe(mine.id.slice(0, 12))
        expect(textOf(strip)).toContain('LOCAL')
        expect(under(strip).filter((h) => h.type === 'button').map((h) => h.props.disabled)).toEqual([true, true])
      } finally { await m.unmount() }
    })

    it('GLYPH finds that very event on the relays by its id, read only: nothing signed or sent, the place\'s id unchanged, LOCAL gone', async () => {
      twoPlaces()
      const url = placeGlyphUrl(useStarred.getState().places[0])!
      const mine = madeBefore(url, 1_750_000_000)
      // An older cairn for the same place is on the relays too: it must not take the place's glyphs over.
      const older = madeBefore(url, 1_700_000_000)
      naming(mine)
      const w = world({ onRelays: [older, mine] })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(w.findById).toHaveBeenCalledWith(mine.id)
        expect(w.findAny).not.toHaveBeenCalled()
        expect(w.keys).toBe(0)
        expect(w.publish).not.toHaveBeenCalled()
        expect(signer).not.toHaveBeenCalled()
        expect(useStarred.getState().places[0].glyph).toBe(mine.id)
        expect(useCairns.getState().known[url]).toMatchObject({ event: { id: mine.id }, published: true })
        const [strip] = find(m, 'saved-glyph')
        expect(textOf(strip)).not.toContain('LOCAL')
        expect(under(strip).filter((h) => h.type === 'button').map((h) => h.props.disabled)).toEqual([false, false])
        // Hidden and shown again, now that this device holds it: no relay is asked a second time.
        await tap(m, /^Hide the glyphs for Old rig$/)
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(w.findById).toHaveBeenCalledTimes(1)
        expect(w.publish).not.toHaveBeenCalled()
      } finally { await m.unmount() }
    })

    it('found on another relay but not the canonical one, it is sent there as it is', async () => {
      twoPlaces()
      const mine = madeBefore(placeGlyphUrl(useStarred.getState().places[0])!, 1_750_000_000)
      naming(mine)
      const w = world({ onRelays: [mine], offCanonical: true })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(w.keys).toBe(0)
        expect(w.published.map((e) => e.id)).toEqual([mine.id])
        expect(useStarred.getState().places[0].glyph).toBe(mine.id)
        expect(textOf(find(m, 'saved-glyph')[0])).not.toContain('LOCAL')
      } finally { await m.unmount() }
    })

    it('not on any relay: no new cairn is signed, the place keeps its id and its glyphs, still LOCAL', async () => {
      twoPlaces()
      const url = placeGlyphUrl(useStarred.getState().places[0])!
      const mine = madeBefore(url, 1_750_000_000)
      naming(mine)
      // Another cairn for the same place is there; the stored one is not.
      const w = world({ onRelays: [madeBefore(url, 1_700_000_000)] })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(w.findById).toHaveBeenCalledTimes(1)
        expect(w.findAny).not.toHaveBeenCalled()
        expect(w.keys).toBe(0)
        expect(w.publish).not.toHaveBeenCalled()
        expect(signer).not.toHaveBeenCalled()
        expect(useStarred.getState().places[0].glyph).toBe(mine.id)
        expect(useCairns.getState().known[url]).toBeUndefined()
        const [strip] = find(m, 'saved-glyph')
        expect(under(strip).filter((h) => h.type === 'code').map(textOf).join('')).toBe(mine.id.slice(0, 12))
        expect(textOf(strip)).toContain('LOCAL')
      } finally { await m.unmount() }
    })

    it('an event with that id that is not a cairn for this place, or whose signature does not hold, is not taken', async () => {
      twoPlaces()
      const url = placeGlyphUrl(useStarred.getState().places[0])!
      const elsewhere = madeBefore('https://www.onosendai.tech/C/' + 'e'.repeat(64), 1_700_000_000)
      const forged = { ...madeBefore(url, 1_700_000_000), sig: '00'.repeat(64) }
      for (const ev of [elsewhere, forged]) {
        resetCairns()
        naming(ev)
        const w = world({ onRelays: [ev] })
        openSaved('places')
        const m = await mount(createElement(SavedChunks))
        try {
          await tap(m, /^Show the glyphs for Old rig$/)
          expect(useCairns.getState().known[url]).toBeUndefined()
          expect(w.keys).toBe(0)
          expect(w.publish).not.toHaveBeenCalled()
          expect(useStarred.getState().places[0].glyph).toBe(ev.id)
        } finally { await m.unmount(); closeSavedChunks() }
      }
    })

    it('in LOCAL no relay is asked, and nothing changes', async () => {
      twoPlaces()
      const mine = madeBefore(placeGlyphUrl(useStarred.getState().places[0])!, 1_750_000_000)
      naming(mine)
      const w = world({ live: false })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(w.findById).not.toHaveBeenCalled()
        expect(w.keys).toBe(0)
        expect(useStarred.getState().places[0].glyph).toBe(mine.id)
      } finally { await m.unmount() }
    })

    it('this device holds a different cairn for the place: the place\'s own is still the one shown and kept', async () => {
      twoPlaces()
      const url = placeGlyphUrl(useStarred.getState().places[0])!
      const mine = madeBefore(url, 1_750_000_000)
      const other = madeBefore(url, 1_700_000_000)
      naming(mine)
      const w = world({ onRelays: [other] })
      useCairns.setState({ known: { [url]: { event: other, published: true } }, loaded: true })
      openSaved('places')
      const m = await mount(createElement(SavedChunks))
      try {
        await tap(m, /^Show the glyphs for Old rig$/)
        expect(useStarred.getState().places[0].glyph).toBe(mine.id)
        expect(w.keys).toBe(0)
        expect(w.publish).not.toHaveBeenCalled()
        expect(label(find(m, 'saved-glyph')[0])).toContain(mine.id.slice(0, 12))
        expect(textOf(find(m, 'saved-glyph')[0])).toContain('LOCAL')
      } finally { await m.unmount() }
    })
  })

  it('a place removed and saved again in the same visit, its strip left open: GLYPH is not dead, it makes the new place\'s cairn and shows it', async () => {
    twoPlaces()
    const w = world()
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for Old rig$/)
      expect(find(m, 'saved-glyph')).toHaveLength(1)
      const place = useStarred.getState().places[0]
      // Removed for good (UNDO's time over), then starred again: a new record, with no cairn.
      useStarred.getState().remove(place)
      useStarred.getState().add(placeSpot({ x: HEAD.x - 77000n, y: HEAD.y + 5n, z: HEAD.z }, 1), 7)
      await settled()
      expect(useStarred.getState().places[0]).toMatchObject({ input: place.input, plane: place.plane })
      expect(useStarred.getState().places[0].glyph).toBeUndefined()
      expect(find(m, 'saved-glyph')).toEqual([])
      const act = m.all().find((h) => h.type === 'button' && /^Make glyphs for /.test(label(h)) && under(find(m, 'saved-item')[0]).includes(h))!
      expect(act.props['aria-expanded']).toBe(false)
      ;(act.props.onClick as () => void)()
      await settled(30)
      // The cairn this device already holds for the place is the one shown: none signed, none sent again.
      expect(useStarred.getState().places[0].glyph).toBe(w.published[0].id)
      expect(w.keys).toBe(1)
      expect(w.published).toHaveLength(1)
      expect(find(m, 'saved-glyph')).toHaveLength(1)
    } finally { await m.unmount() }
  })

  it('a relay that will not take it: the glyphs are still the place\'s, marked LOCAL, and a toast says why; no row says it', async () => {
    twoPlaces()
    const w = world({ publishOk: false })
    openSaved('places')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for Old rig$/)
      expect(w.publish).toHaveBeenCalledTimes(1)
      expect(useStarred.getState().places[0].glyph).toBe(useCairns.getState().known[placeGlyphUrl(useStarred.getState().places[0])!].event.id)
      expect(textOf(find(m, 'saved-glyph')[0])).toContain('LOCAL')
      expect(useToast.getState().toast).toMatchObject({ label: 'The glyph is on this device only', meta: expect.stringContaining('the relay did not take it') })
      expect(m.says('the relay did not take it')).toBe(false)
    } finally { await m.unmount() }
  })
})

describe('a glyph for a saved chunk', () => {
  it('its link is the /C/ link of the chunk\'s centre in its own plane, which a reader opens as any place', () => {
    for (const plane of [0, 1] as const) {
      const key = at(9, 0, 13, plane)
      const url = chunkGlyphUrl(key)!
      const ev = madeBefore(url, 1_700_000_000)
      // A valid cairn, and one FIND COORD BY GLYPH and /G/ offer to view (lib/cairn.ts cairnPlace).
      expect(validateCairn(ev)).toMatchObject({ ok: true, url })
      const [hit] = matchCairns([ev], ev.id.slice(0, 12))
      expect(hit.place?.kind).toBe('full')
      expect(cairnPlace(url)?.kind).toBe('full')
      const there = coordPlace(hit.place!.hex)
      expect(there.plane).toBe(plane)
      expect(there.position).toEqual({ x: BASE.x + 9n * 32n + 16n, y: BASE.y + 16n, z: BASE.z + 13n * 32n + 16n })
    }
    expect(chunkGlyphUrl('not a chunk')).toBeNull()
  })

  it('its row has TARGET, GLYPH, VIEW in that order; GLYPH makes the cairn with a key of its own and shows its glyphs', async () => {
    starChunk(at(9, 0, 13), snap())
    const w = world()
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      const acts = (): Host[] => under(find(m, 'saved-item')[0]).filter((h) => h.type === 'button' && has(h, 'saved-act--row'))
      expect(acts().map(textOf)).toEqual(['TARGET', 'GLYPH', 'VIEW'])
      expect(find(m, 'saved-glyph')).toEqual([])
      await tap(m, /^Make glyphs for /)
      expect(w.findAny).toHaveBeenCalledWith(chunkGlyphUrl(at(9, 0, 13)))
      expect(w.published).toHaveLength(1)
      expect(w.published[0].pubkey).not.toBe(ME)
      expect(w.published[0].tags[0]).toEqual(['r', chunkGlyphUrl(at(9, 0, 13))])
      expect(signer).not.toHaveBeenCalled()
      const [strip] = find(m, 'saved-glyph')
      expect(under(strip).filter((h) => h.type === 'code').map(textOf).join('')).toBe(w.published[0].id.slice(0, 12))
      expect(has(acts()[1], 'is-on')).toBe(true)
      expect(acts()[1].props['aria-pressed']).toBeUndefined()
      // A tap on its glyphs copies their /G/ link; GLYPH hides them, and shows the same cairn again without another.
      ;(under(strip).find((h) => h.type === 'button')!.props.onClick as () => void)()
      await settled(20)
      expect(copiedTexts).toEqual([`https://www.onosendai.tech/G/${w.published[0].id.slice(0, 12)}`])
      await tap(m, /^Hide the glyphs for /)
      expect(find(m, 'saved-glyph')).toEqual([])
      expect(has(acts()[1], 'is-kept')).toBe(true)
      await tap(m, /^Show the glyphs for /)
      expect(label(find(m, 'saved-glyph')[0])).toContain(w.published[0].id.slice(0, 12))
      expect(w.keys).toBe(1)
      expect(w.published).toHaveLength(1)
      expect(w.findAny).toHaveBeenCalledTimes(1)
    } finally { await m.unmount() }
  })

  it('one already on the relays for the chunk is used as it is', async () => {
    starChunk(at(9, 0, 13), snap())
    const older = madeBefore(chunkGlyphUrl(at(9, 0, 13))!, 1_700_000_000)
    const w = world({ onRelays: [madeBefore(chunkGlyphUrl(at(9, 0, 13))!, 1_760_000_000), older] })
    openSaved('chunks')
    const m = await mount(createElement(SavedChunks))
    try {
      await tap(m, /^Make glyphs for /)
      expect(w.keys).toBe(0)
      expect(w.publish).not.toHaveBeenCalled()
      expect(signer).not.toHaveBeenCalled()
      expect(label(find(m, 'saved-glyph')[0])).toContain(older.id.slice(0, 12))
    } finally { await m.unmount() }
  })
})
