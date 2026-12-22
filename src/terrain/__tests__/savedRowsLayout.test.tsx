/**
 * savedRowsLayout.test.tsx - SAVED's rows on a narrow phone (owner, 2026-12-06: "i like how on wider screens the saved
 * chunks show the rarest resource of that chunk. on this narrow media query, lets move the 3 buttons down to their own
 * row just under the button and make them very short but equally wide, looking like part of the same group as the wide
 * chunk button above it").
 *
 * SAVED (terrain/SavedChunks.tsx, SavedPlaces.tsx) is drawn as the app draws it, with the app's own stylesheet, in
 * headless Chromium, on CHUNKS and on PLACES, with a row just removed (its UNDO line) and, on PLACES, a row being
 * renamed. On a narrow phone (360, 390 and 412 wide, and both sides of the breakpoint) each saved item is one group: the
 * row's button the full width, its best find's block and its full name back in it, and under it, two pixels below,
 * TARGET and VIEW (VIEW alone on PLACES; PLOT is gone, owner, 2026-12-06) in one row, equally wide, short, spanning
 * exactly the button's width, nothing overlapping, in the row's own line colour (a lit TARGET keeps its gold); a clear
 * gap to the next group; an UNDO or rename line exactly a group's height, so nothing moves. On wider screens (844x390,
 * 1280x800, and the first width past the breakpoint) the actions stay beside the row, 44px columns of the row's 64px
 * height, the row taking PLOT's old room. No PLOT button anywhere. Nothing is fetched and nothing is published: the page is set from a
 * string. With SAVED_SHOTS set (dir/prefix), each case is saved as a picture there. Skipped, saying so, where
 * Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 *
 * Since the owner's list of 2026-12-19 (terrain/SavedGlyph.tsx): GLYPH stands left of VIEW (TARGET, GLYPH, VIEW on a
 * chunk; GLYPH, VIEW on a place); a row with a cairn carries its glyphs in a 56px strip, the last piece of its group
 * (under the row and its actions, on a phone too, so no button moves when it arrives), its bytes under its glyphs and the download mark at its right; a place's
 * row has no shortened axes; and at 1440x900, 390x844 and 360x740 the saves stand in a band of their own over the tabs,
 * nothing overlapping. The picture the download makes is drawn here too, by lib/glyphCard.ts in the same browser, and
 * saved beside the pictures as a sample.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'
import { build } from 'esbuild'
import { finalizeEvent } from 'nostr-tools'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size } }
})
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { SavedChunks } from '../SavedChunks'
import { PlacesList } from '../SavedPlaces'
import { openSaved } from '../savedChunksUi'
import { useCyberspace } from '../../store/useCyberspace'
import { useStarred } from '../../store/useStarred'
import { placeSpot } from '../../lib/starred'
import { resetStarredChunks, setHudTarget, setStarredDeps, starChunk, renameChunk, unstarChunk } from '../../store/starredChunks'
import { chunkKey, type ChunkBase } from '../../lib/terrain/coords'
import type { ChunkSnapshot } from '../../lib/starredChunksRecord'
import { useCairns, type KnownCairn } from '../../store/useCairns'
import { cairnTemplate } from '../../lib/cairn'
import { CARD_H, CARD_W, glyphCardName } from '../../lib/glyphCard'
import type { NostrEvent } from '../../lib/events'
import { chunkGlyphUrl, placeGlyphUrl, setGlyphOpen } from '../SavedGlyph'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('savedRowsLayout: Playwright Chromium is not installed here; the layout test is skipped')
const SHOTS = process.env.SAVED_SHOTS ?? null

const ME = 'a'.repeat(64)
const BASE: ChunkBase = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 }
const at = (dx: number, dy: number, dz: number, plane = 0): string => chunkKey({ x: BASE.x + BigInt(dx * 32), y: BASE.y + BigInt(dy * 32), z: BASE.z + BigInt(dz * 32), plane })
/** A card: `finds` as [block, count], on volcanic ground, hardness 14. */
const snap = (finds: Array<[number, number]>): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: finds.map(([id, n]) => [id, n, 0, 1]), d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })

const page = (m: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{margin:0;background:linear-gradient(160deg,#241a3a,#4a3a6a)}</style></head><body>${m}</body></html>`

/** A cairn for `url`, signed here by a key of its own (the same every run, so the pictures are): never sent anywhere. */
const cairnFor = (url: string, n: number, published: boolean): KnownCairn => ({ event: finalizeEvent(cairnTemplate(url, 1_790_000_000), new Uint8Array(32).fill(n)) as unknown as NostrEvent, published })
/** The cairn the sample picture is drawn for. */
let sampleId = ''

let chunks = ''
let places = ''
let renaming = ''
let browser: Browser | null = null

type Box = { l: number; t: number; r: number; b: number; w: number; h: number }
interface Item { row: Box; acts: Box[]; glyph: { strip: Box; parts: Box[]; bytes: Box[]; marks: Box; corners: string; ink: { glyphs: string; rail: string; dot: string; bytes: string } } | null; nameCut: boolean; picture: boolean; sub: boolean; chamfers: { row: string; acts: string[] }; lines: Array<{ c: string; on: boolean }> }
interface Seen { items: Item[]; others: Box[]; lis: Box[]; overflow: number; rowLine: string; plot: boolean }

/** Every saved item's boxes: its row, its actions; the other rows (UNDO, rename); every row's li in order. */
async function look(html: string, w: number, h: number, shot: string | null, body?: string): Promise<Seen> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(html))
    if (body) await tab.evaluate((b) => { (document.querySelector('.survey-card__body') as HTMLElement).innerHTML = b }, body)
    const out = await tab.evaluate(() => {
      const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
      const corners = (e: Element): string => { const s = getComputedStyle(e); return `${s.getPropertyValue('--chamfer-tl') || '-'}/${s.getPropertyValue('--chamfer-br') || '-'}` }
      const items = [...document.querySelectorAll('.saved-list > li.saved-item')].map((li) => {
        const row = li.querySelector(':scope > .saved-row')!
        const acts = [...li.querySelectorAll('.saved-acts > button')]
        const name = row.querySelector('.saved-row__name-text') as HTMLElement
        const pic = row.firstElementChild as HTMLElement
        const strip = li.querySelector(':scope > .saved-glyph')
        return {
          row: box(row),
          acts: acts.map(box),
          // The glyphs' strip: itself, its parts side by side (the glyphs with their bytes, LOCAL, the download mark), each byte, and the drawn row.
          glyph: strip ? { strip: box(strip), parts: [...strip.children].map(box), bytes: [...strip.querySelectorAll('.saved-glyph__bytes code')].map(box), marks: box(strip.querySelector('svg.glyphrow')!), corners: corners(strip), ink: { glyphs: getComputedStyle(strip.querySelector('svg.glyphrow > g > g')!).stroke, rail: getComputedStyle(strip.querySelector('svg.glyphrow > line')!).stroke, dot: getComputedStyle(strip.querySelector('svg.glyphrow > circle')!).fill, bytes: getComputedStyle(strip.querySelector('.saved-glyph__bytes code')!).color } } : null,
          sub: !!row.querySelector('.saved-row__sub'),
          nameCut: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
          picture: getComputedStyle(pic).display !== 'none' && pic.classList.contains('chamfer'),
          chamfers: { row: corners(row), acts: acts.map(corners) },
          lines: acts.map((a) => ({ c: getComputedStyle(a).getPropertyValue('--border-c').trim(), on: a.classList.contains('is-on') })),
        }
      })
      const others = [...document.querySelectorAll('.saved-list > li:not(.saved-item)')].map(box)
      const lis = [...document.querySelectorAll('.saved-list > li')].map(box)
      const card = document.querySelector('.survey-card__body') as HTMLElement
      // A plain row's line (not where you are, not guided): the colour the actions under it wear.
      const plain = document.querySelector('.saved-item > .saved-row:not(.is-here):not(.is-guided)')
      const rowLine = plain ? getComputedStyle(plain).getPropertyValue('--border-c').trim() : ''
      // No PLOT anywhere on the page (owner, 2026-12-06).
      const plot = [...document.querySelectorAll('button')].some((b) => /\bPLOT\b/.test(b.textContent ?? '') || /^Plot /.test(b.getAttribute('aria-label') ?? ''))
      return { items, others, lis, overflow: card.scrollWidth - card.clientWidth, rowLine, plot }
    })
    if (shot) {
      await tab.screenshot({ path: shot })
      // And the list's end, scrolled to.
      await tab.evaluate(() => { const b = document.querySelector('.survey-card__body') as HTMLElement; b.scrollTop = b.scrollHeight })
      await tab.screenshot({ path: shot.replace(/\.png$/, '-end.png') })
    }
    return out
  } finally {
    await ctx.close()
  }
}

const near = (a: number, b: number, d = 0.75): boolean => Math.abs(a - b) <= d

beforeAll(async () => {
  resetStarredChunks()
  setStarredDeps({ self: () => ME, live: () => false, storage: null, prefs: null })
  // You are in the middle of the base chunk, in dataspace.
  const head = { x: BASE.x + 16n, y: BASE.y + 16n, z: BASE.z + 16n }
  useCyberspace.setState({ walking: false, position: head, cursor: head, headPlane: 0, plane: 0, anchorPlane: 0 })
  // CHUNKS as on the owner's phone: the chunk you are in (not counted yet), finds near and far, a note on the other
  // plane, one guided with TARGET on, and one just removed (its UNDO line).
  starChunk(at(0, 0, 0), undefined)
  starChunk(at(9, 0, 13), snap([[42, 4], [7, 40]]))
  starChunk(at(0, 0, 0, 1), snap([[13, 17], [7, 9]]))
  renameChunk(at(0, 0, 0, 1), 'Lumenwood 17')
  starChunk(at(-12, 0, 11), snap([[8, 6], [7, 120]]))
  starChunk(at(4, 0, -16), snap([[42, 2], [7, 31]]))
  starChunk(at(30, 0, 30), snap([[8, 1]]))
  setHudTarget(at(9, 0, 13), true)
  unstarChunk(at(30, 0, 30))
  // Two chunks with a cairn this device knows (GLYPH pressed before): one on the relay, one made in LOCAL.
  const known: Record<string, KnownCairn> = {}
  known[chunkGlyphUrl(at(9, 0, 13))!] = cairnFor(chunkGlyphUrl(at(9, 0, 13))!, 1, true)
  known[chunkGlyphUrl(at(-12, 0, 11))!] = cairnFor(chunkGlyphUrl(at(-12, 0, 11))!, 2, false)
  useCairns.setState({ known, loaded: true })
  // Their strips shown, as after GLYPH is pressed (hidden when SAVED opens).
  for (const url of Object.keys(known)) setGlyphOpen(url, true)
  openSaved('chunks')
  chunks = renderToString(createElement(SavedChunks))
  // PLACES: where you stand, two more (one nicknamed), one just removed; then the same with one being renamed. A minute
  // between each, so their order (and the removed one's place in it) is the same every run.
  let clock = Date.UTC(2026, 11, 6, 9, 0)
  const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 60_000))
  const s = useStarred.getState()
  s.add(placeSpot(head, 0), 7)
  s.add(placeSpot({ x: head.x + 4000n, y: head.y, z: head.z - 9000n }, 0), 7)
  s.add(placeSpot({ x: head.x - 77000n, y: head.y + 5n, z: head.z }, 1), 7)
  s.rename(useStarred.getState().places[0], 'Prismite ledge by the old rig')
  s.add(placeSpot({ x: head.x + 1n, y: head.y + 900000n, z: head.z }, 0), 7)
  s.removeUndoable(useStarred.getState().places[0])
  // Two places with their cairn kept on them: the nicknamed one's on the relay, the first one's made in LOCAL.
  const [named, , first] = useStarred.getState().places
  for (const [p, n, published] of [[named, 3, true], [first, 4, false]] as const) {
    const k = cairnFor(placeGlyphUrl(p)!, n, published)
    known[placeGlyphUrl(p)!] = k
    setGlyphOpen(placeGlyphUrl(p)!, true)
    s.setGlyph(p, k.event.id)
    if (published) sampleId = k.event.id
  }
  useCairns.setState({ known: { ...known }, loaded: true })
  openSaved('places')
  places = renderToString(createElement(SavedChunks))
  const facing = { axes: useCyberspace.getState().axes(), heading: null }
  const p = useStarred.getState().places[1]
  renaming = renderToString(createElement(PlacesList, { head, plane: 0, facing, naming: `${p.plane}:${p.input}`, onNamed: () => {} }))
  now.mockRestore()
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { resetStarredChunks(); setStarredDeps(null); await browser?.close() })

/** A glyphs' strip: its parts inside it, side by side with room between; six bytes, each under its own glyph, none touching the next; all in SAVED's gold. */
function checkStrip(g: NonNullable<Item['glyph']>): void {
  expect(g.parts.length).toBeGreaterThanOrEqual(2)
  for (const [i, p] of g.parts.entries()) {
    expect(p.l).toBeGreaterThanOrEqual(g.strip.l)
    expect(p.r).toBeLessThanOrEqual(g.strip.r)
    expect(p.t).toBeGreaterThanOrEqual(g.strip.t)
    expect(p.b).toBeLessThanOrEqual(g.strip.b)
    if (i > 0) expect(p.l - g.parts[i - 1].r).toBeGreaterThanOrEqual(8)
  }
  // The download mark, last, a full touch target.
  const save = g.parts[g.parts.length - 1]
  expect(near(save.w, 44)).toBe(true)
  expect(near(save.h, 44)).toBe(true)
  // SAVED's gold, never white (owner, 2026-12-19): the glyphs in the title's gold, the rail, its dot and the bytes in the dimmer ochre.
  expect(g.ink).toEqual({ glyphs: 'rgb(255, 207, 74)', rail: 'rgb(211, 154, 60)', dot: 'rgb(211, 154, 60)', bytes: 'rgb(211, 154, 60)' })
  expect(g.bytes).toHaveLength(6)
  // A frame is 20px at a pitch of 27: each byte's middle is its frame's middle, the first 0.5 frames and the row's lead in.
  const pitch = (g.bytes[5].l + g.bytes[5].r - g.bytes[0].l - g.bytes[0].r) / 2 / 5
  expect(near(pitch, 27, 0.2)).toBe(true)
  for (const [i, b] of g.bytes.entries()) {
    expect(b.t).toBeGreaterThanOrEqual(g.marks.b)
    expect(b.l).toBeGreaterThanOrEqual(g.marks.l)
    expect(b.r).toBeLessThanOrEqual(g.marks.r)
    expect(b.w).toBeLessThanOrEqual(20)
    if (i > 0) expect(b.l - g.bytes[i - 1].r).toBeGreaterThanOrEqual(4)
  }
}

interface Top { card: Box; head: Box; close: Box; band: Box; saves: Box[]; tabs: Box; tab: Box[]; body: Box; cut: boolean[]; overflow: number }

/** SAVED's top as drawn: the title line, the band with its two saves, the tabs, the list. */
async function lookTop(html: string, w: number, h: number, shot: string | null): Promise<Top> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(html))
    const out = await tab.evaluate(() => {
      const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
      const q = (s: string): Element => document.querySelector(s)!
      const saves = [...document.querySelectorAll('.saved-band .saved-here')]
      const tabs = [...document.querySelectorAll('.saved-tabs .saved-tab')]
      const words = [...saves.map((b) => b.querySelector('.saved-here__words') as HTMLElement), ...(tabs as HTMLElement[])]
      return {
        card: box(q('.saved-card')), head: box(q('.survey-card__head')), close: box(q('.survey-card__head .modal-close')), band: box(q('.saved-band')), saves: saves.map(box),
        tabs: box(q('.saved-tabs')), tab: tabs.map(box), body: box(q('.survey-card__body')),
        cut: words.map((e) => e.scrollWidth > e.clientWidth + 1),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    if (shot) await tab.screenshot({ path: shot })
    return out
  } finally {
    await ctx.close()
  }
}

/** The narrow phones, and the breakpoint's last narrow width. */
const NARROW: Array<[number, number]> = [[360, 800], [390, 844], [412, 915], [480, 900]]
/** Wider: a phone on its side, a laptop, and the first width past the breakpoint. */
const WIDE: Array<[number, number]> = [[481, 900], [844, 390], [1280, 800]]

describe.skipIf(!HAVE_CHROMIUM)('SAVED\'s rows in a real browser', () => {
  for (const [w, h] of NARROW) {
    it(`${w}x${h}: each item one group, the row full width, its actions in one short row under it, equal and edge to edge`, async () => {
      // Every picture first, then the checks, so a failing case still leaves all of its pictures.
      const cases = [['chunks', chunks, undefined], ['places', places, undefined], ['renaming', places, renaming]] as const
      const seens: Seen[] = []
      for (const [name, html, body] of cases) seens.push(await look(html, w, h, SHOTS && `${SHOTS}-${name}-${w}x${h}.png`, body))
      for (const [k, [name]] of cases.entries()) {
        const seen = seens[k]
        expect(seen.overflow).toBeLessThanOrEqual(0)
        expect(seen.plot).toBe(false)
        expect(seen.rowLine).not.toBe('')
        expect(seen.items.length).toBeGreaterThanOrEqual(name === 'renaming' ? 2 : 3)
        // TARGET, GLYPH, VIEW on a chunk; GLYPH, VIEW on a place (owner, 2026-12-19).
        const n = name === 'chunks' ? 3 : 2
        if (name !== 'renaming') expect(seen.items.filter((it) => it.glyph).length).toBe(2)
        for (const it of seen.items) {
          const { row, acts } = it
          expect(acts).toHaveLength(n)
          // A place's row: no shortened axes under its name (owner, 2026-12-19).
          if (name !== 'chunks') expect(it.sub).toBe(false)
          // The glyphs' strip, when the row has one, is the group's last piece, under the actions (which stand exactly
          // where they stand without it, so no button moves when the strip arrives), the row's width, 2px below, and
          // the group's bottom-right cut is its own.
          const above = row
          if (it.glyph) {
            const last = acts[acts.length - 1]
            expect(near(it.glyph.strip.l, row.l)).toBe(true)
            expect(near(it.glyph.strip.r, row.r)).toBe(true)
            expect(it.glyph.strip.t - last.b).toBeGreaterThanOrEqual(1.5)
            expect(it.glyph.strip.t - last.b).toBeLessThanOrEqual(2.5)
            expect(near(it.glyph.strip.h, 56)).toBe(true)
            expect(it.glyph.corners.replace(/\s/g, '')).toBe('0px/-')
            checkStrip(it.glyph)
          }
          // One row, directly under the button: the same top, two pixels or less below it.
          for (const a of acts) {
            expect(near(a.t, acts[0].t)).toBe(true)
            expect(a.t).toBeGreaterThanOrEqual(above.b - 0.5)
            expect(a.t - above.b).toBeLessThanOrEqual(2.5)
            // Short, and still a real touch target.
            expect(a.h).toBeGreaterThanOrEqual(32)
            expect(a.h).toBeLessThanOrEqual(36)
          }
          // Equal widths, in order, no overlap, and together exactly the button's width.
          for (let i = 0; i < n; i++) {
            expect(near(acts[i].w, acts[0].w)).toBe(true)
            if (i > 0) expect(acts[i].l).toBeGreaterThanOrEqual(acts[i - 1].r - 0.5)
          }
          expect(near(acts[0].l, row.l)).toBe(true)
          expect(near(acts[n - 1].r, row.r)).toBe(true)
          // The group's chamfer: the button's top-left cut, the last action's bottom-right, none between.
          expect(it.chamfers.row.split('/')[1].trim()).toBe('0px')
          expect(it.chamfers.acts.slice(0, -1).every((c) => c.trim() === '0px/0px')).toBe(true)
          expect(it.chamfers.acts[n - 1].split('/')[0].trim()).toBe('0px')
          expect(it.chamfers.acts[n - 1].split('/')[1].trim()).toBe(it.glyph ? '0px' : '8px')
          // One outline colour for the group: the actions wear the row's line; a lit TARGET keeps its gold.
          for (const l of it.lines) {
            if (l.on) expect(l.c).not.toBe(seen.rowLine)
            else expect(l.c).toBe(seen.rowLine)
          }
          // The row's picture and its full name are back.
          expect(it.picture).toBe(true)
          if (name === 'chunks') expect(it.nameCut).toBe(false)
        }
        // A clear gap between one group and the next, and every line (UNDO, rename) exactly a group's height.
        // The row and its actions: the same 100px with glyphs or without, the strip coming after them.
        const group = seen.items[0].acts[0].b - seen.items[0].row.t
        for (const it of seen.items) expect(near(it.acts[0].b - it.row.t, group)).toBe(true)
        expect(near(group, 100)).toBe(true)
        for (let i = 1; i < seen.lis.length; i++) expect(seen.lis[i].t - seen.lis[i - 1].b).toBeGreaterThanOrEqual(8)
        // A group with glyphs is taller by exactly their strip and its 2px.
        for (const li of seen.lis) expect(near(li.h, group) || near(li.h, group + 58)).toBe(true)
        expect(seen.lis.filter((li) => near(li.h, group + 58)).length).toBe(seen.items.filter((it) => it.glyph).length)
        expect(seen.others.length).toBeGreaterThanOrEqual(1)
      }
    }, 60_000)
  }

  for (const [w, h] of WIDE) {
    it(`${w}x${h}: the actions stay beside the row, 44px columns of its 64px height`, async () => {
      for (const [name, html] of [['chunks', chunks], ['places', places]] as const) {
        const seen = await look(html, w, h, SHOTS && `${SHOTS}-${name}-${w}x${h}.png`)
        expect(seen.overflow).toBeLessThanOrEqual(0)
        expect(seen.plot).toBe(false)
        expect(seen.items.filter((it) => it.glyph).length).toBe(2)
        for (const it of seen.items) {
          expect(near(it.row.h, 64)).toBe(true)
          expect(it.acts).toHaveLength(name === 'chunks' ? 3 : 2)
          // A place's row: no shortened axes under its name (owner, 2026-12-19).
          if (name !== 'chunks') expect(it.sub).toBe(false)
          for (const [i, a] of it.acts.entries()) {
            expect(near(a.w, 44)).toBe(true)
            expect(near(a.h, 64)).toBe(true)
            expect(near(a.t, it.row.t)).toBe(true)
            expect(a.l).toBeGreaterThan(i === 0 ? it.row.r : it.acts[i - 1].r)
          }
          // The glyphs' strip under the row and its actions, 2px below, from the row's left to the last action's right.
          if (it.glyph) {
            expect(near(it.glyph.strip.l, it.row.l)).toBe(true)
            expect(near(it.glyph.strip.r, it.acts[it.acts.length - 1].r)).toBe(true)
            expect(near(it.glyph.strip.t - it.row.b, 2)).toBe(true)
            expect(near(it.glyph.strip.h, 56)).toBe(true)
            checkStrip(it.glyph)
          }
        }
        for (const li of seen.lis) expect(near(li.h, 64) || near(li.h, 122)).toBe(true)
      }
    }, 60_000)
  }

  // The owner's list of 2026-12-19: "the buttons and tabs in a quad layout just doesn't work in my brain ... make
  // space in the top of this modal for the save buttons so they don't confuse my brain being right next to the tabs".
  for (const [w, h] of [[1440, 900], [390, 844], [360, 740]] as const) {
    it(`${w}x${h}: the saves in a band of their own at the top, the tabs apart under it, nothing overlapping or cut`, async () => {
      for (const [name, html] of [['chunks', chunks], ['places', places]] as const) {
        const t = await lookTop(html, w, h, SHOTS && `${SHOTS}-top-${name}-${w}x${h}.png`)
        expect(t.overflow).toBeLessThanOrEqual(0)
        // Top to bottom: the title line with the shared close, the band, a clear gap, the tabs, the list.
        expect(t.close.r).toBeLessThanOrEqual(t.card.r)
        expect(t.close.b).toBeLessThanOrEqual(t.band.t + 0.5)
        expect(t.band.t).toBeGreaterThanOrEqual(t.head.b - 0.5)
        expect(t.tabs.t - t.band.b).toBeGreaterThanOrEqual(12)
        expect(t.body.t).toBeGreaterThanOrEqual(t.tabs.b - 0.5)
        expect(t.body.h).toBeGreaterThan(200)
        // The band runs edge to edge of the sheet; the two saves, half each, sit inside it with room all round.
        expect(near(t.band.l, t.card.l, 1.5)).toBe(true)
        expect(near(t.band.r, t.card.r, 1.5)).toBe(true)
        expect(t.saves).toHaveLength(2)
        for (const b of t.saves) {
          expect(near(b.h, 48)).toBe(true)
          expect(b.t - t.band.t).toBeGreaterThanOrEqual(10)
          expect(t.band.b - b.b).toBeGreaterThanOrEqual(10)
          expect(b.l).toBeGreaterThanOrEqual(t.band.l + 12)
          expect(b.r).toBeLessThanOrEqual(t.band.r - 12)
        }
        expect(near(t.saves[0].w, t.saves[1].w)).toBe(true)
        expect(t.saves[1].l).toBeGreaterThan(t.saves[0].r)
        // The tabs are not a second pair of blocks under the first: both at the left, as wide as their words, never
        // lined up under the saves.
        expect(t.tab).toHaveLength(2)
        for (const b of t.tab) {
          expect(near(b.h, 44)).toBe(true)
          expect(b.t).toBeGreaterThanOrEqual(t.band.b + 12)
          expect(b.w).toBeLessThan(t.saves[0].w - 20)
        }
        expect(t.tab[1].l).toBeGreaterThanOrEqual(t.tab[0].r)
        expect(t.tab[1].r).toBeLessThan(t.saves[1].l + t.saves[1].w / 2)
        expect(near(t.tab[1].l, t.saves[1].l, 12)).toBe(false)
        // Every word whole.
        expect(t.cut).toEqual([false, false, false, false])
      }
    }, 60_000)
  }

  it('the picture GLYPH\'s download makes: a 1600 by 900 PNG, drawn by the app\'s own code in a real browser', async () => {
    // lib/glyphCard.ts as the app ships it, bundled for the page; the wordmark from public/logo.png. Nothing is fetched.
    const out = await build({ entryPoints: [fileURLToPath(new URL('../../lib/glyphCard.ts', import.meta.url))], bundle: true, write: false, format: 'iife', globalName: 'card', target: 'es2022', logLevel: 'silent' })
    const logo = `data:image/png;base64,${readFileSync(fileURLToPath(new URL('../../../public/logo.png', import.meta.url))).toString('base64')}`
    const ctx = await browser!.newContext({ viewport: { width: 800, height: 600 } })
    try {
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
      await tab.setContent('<!doctype html><html><body></body></html>')
      await tab.addScriptTag({ content: out.outputFiles[0].text })
      const seen = await tab.evaluate(async ({ id, src }) => {
        const api = (window as unknown as { card: typeof import('../../lib/glyphCard') }).card
        const img = new Image()
        await new Promise((done, fail) => { img.onload = done; img.onerror = fail; img.src = src })
        const c = document.createElement('canvas')
        c.width = api.CARD_W
        c.height = api.CARD_H
        const g = c.getContext('2d')!
        api.drawGlyphCard(g, id, img)
        const lit = (x: number, y: number, w: number, h: number): number => { const d = g.getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 600) n++; return n }
        // White ink where each thing stands: the wordmark, glyphbyte.dev, the glyphs, the bytes, the link; none in the margin.
        return { url: c.toDataURL('image/png'), logo: lit(96, 92, 430, 60), site: lit(1150, 100, 360, 50), glyphs: lit(200, 280, 1200, 180), bytes: lit(200, 520, 1200, 60), link: lit(400, 700, 800, 90), margin: lit(0, 0, 1600, 30) }
      }, { id: sampleId, src: logo })
      const png = Buffer.from(seen.url.split(',')[1], 'base64')
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([CARD_W, CARD_H])
      expect([CARD_W, CARD_H]).toEqual([1600, 900])
      for (const k of ['logo', 'site', 'glyphs', 'bytes', 'link'] as const) expect(seen[k]).toBeGreaterThan(400)
      expect(seen.margin).toBe(0)
      if (SHOTS) { mkdirSync(dirname(SHOTS), { recursive: true }); writeFileSync(`${dirname(SHOTS)}/${glyphCardName(sampleId)}`, png) }
    } finally {
      await ctx.close()
    }
  }, 60_000)
})
