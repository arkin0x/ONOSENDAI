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
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'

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

let chunks = ''
let places = ''
let renaming = ''
let browser: Browser | null = null

type Box = { l: number; t: number; r: number; b: number; w: number; h: number }
interface Item { row: Box; acts: Box[]; nameCut: boolean; picture: boolean; chamfers: { row: string; acts: string[] }; lines: Array<{ c: string; on: boolean }> }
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
        return {
          row: box(row),
          acts: acts.map(box),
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
  openSaved('places')
  places = renderToString(createElement(SavedChunks))
  const facing = { axes: useCyberspace.getState().axes(), heading: null }
  const p = useStarred.getState().places[1]
  renaming = renderToString(createElement(PlacesList, { head, plane: 0, facing, naming: `${p.plane}:${p.input}`, onNamed: () => {} }))
  now.mockRestore()
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { resetStarredChunks(); setStarredDeps(null); await browser?.close() })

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
        const n = name === 'chunks' ? 2 : 1
        for (const it of seen.items) {
          const { row, acts } = it
          expect(acts).toHaveLength(n)
          // One row, directly under the button: the same top, two pixels or less below it.
          for (const a of acts) {
            expect(near(a.t, acts[0].t)).toBe(true)
            expect(a.t).toBeGreaterThanOrEqual(row.b - 0.5)
            expect(a.t - row.b).toBeLessThanOrEqual(2.5)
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
          expect(it.chamfers.acts[n - 1].split('/')[1].trim()).toBe('8px')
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
        const group = seen.items[0].acts[0].b - seen.items[0].row.t
        for (let i = 1; i < seen.lis.length; i++) expect(seen.lis[i].t - seen.lis[i - 1].b).toBeGreaterThanOrEqual(8)
        for (const li of seen.lis) expect(near(li.h, group)).toBe(true)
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
        for (const it of seen.items) {
          expect(near(it.row.h, 64)).toBe(true)
          expect(it.acts).toHaveLength(name === 'chunks' ? 2 : 1)
          for (const a of it.acts) {
            expect(near(a.w, 44)).toBe(true)
            expect(near(a.h, 64)).toBe(true)
            expect(near(a.t, it.row.t)).toBe(true)
            expect(a.l).toBeGreaterThan(it.row.r)
          }
        }
        for (const li of seen.lis) expect(near(li.h, 64)).toBe(true)
      }
    }, 60_000)
  }
})
