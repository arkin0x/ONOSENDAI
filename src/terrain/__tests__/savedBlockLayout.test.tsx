/**
 * savedBlockLayout.test.tsx - "near block X" on a saved chunk's card, beside the map over the big words (owner,
 * 2026-12-22, of that space: "can we move the block link thing here instead?"): in line with the big words on the left,
 * whole on one line, on nothing else, its place kept while there is no block to name, and the map, the big words and
 * the buttons where they stood without it. In every state of the big words, the longest that can be said among them, at
 * phone widths and a desktop's, with the largest block number. Drawn with the app's own stylesheet in headless Chromium,
 * the letters as wide as a real phone's (src/test/realFonts.ts). Skipped, saying so, without Playwright's Chromium.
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
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
const said = vi.hoisted(() => ({ height: null as number | null }))
vi.mock('../../hud/useNearStation', () => ({ useNearStation: () => ({ near: said.height === null ? null : { height: said.height, at: { x: 0n, y: 0n, z: 0n }, distance: 13 }, wait: '' }) }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { SavedChunks } from '../SavedChunks'
import { closeSavedChunks, openSavedChunks } from '../savedChunksUi'
import { resetStarredChunks, setStarredDeps, starChunk } from '../../store/starredChunks'
import { useCyberspace } from '../../store/useCyberspace'
import { chunkKey } from '../../lib/terrain/coords'
import { layoutBrowser } from '../../test/layoutBrowser'

const read = (p: string): string => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const HEAD = `<head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${read('../../hud/ui/chamfer.css')}\n${read('../../styles.css')}</style></head>`
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('savedBlockLayout: Playwright Chromium is not installed here; the layout test is skipped')

const C = { x: 1n << 84n, y: 1n << 83n, z: 1n << 82n }
const KEY = chunkKey({ ...C, plane: 0 })
/** The card's states: where you stand from the chunk, and a word that says which it is. */
const STATES: ReadonlyArray<[string, { dx: bigint; dy: bigint; dz: bigint; plane: 0 | 1 }, string]> = [
  ['you are here', { dx: 3n, dy: 3n, dz: 3n, plane: 0 }, 'You are in this chunk.'],
  ['the other plane', { dx: 3n, dy: 3n, dz: 3n, plane: 1 }, 'switch planes to go there.'],
  ['far', { dx: 1n << 80n, dy: 1n << 80n, dz: 0n, plane: 0 }, 'gibsons below you'],
  ['the longest way', { dx: 1n << 80n, dy: 1n << 80n, dz: 1n << 80n, plane: 0 }, 'Behind you to the left'],
  ['the longest count', { dx: 131_072n << 5n, dy: 131_000n, dz: 131_072n << 5n, plane: 0 }, '131,072 chunks'],
]
const BLOCKS = [812_345, 9_999_999]

let browser: Browser | null = null
beforeAll(async () => {
  resetStarredChunks()
  setStarredDeps({ self: () => 'a'.repeat(64), live: () => false, storage: null, prefs: null })
  starChunk(KEY, { g: 'volcanic', k: 14, m: 11, r: [[42, 1, 0, 1], [7, 40, 3, 0]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
  openSavedChunks(KEY)
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { closeSavedChunks(); resetStarredChunks(); setStarredDeps(null); await browser?.close() })

const card = (at: (typeof STATES)[number][1], block: number | null): string => {
  said.height = block
  useCyberspace.setState({ position: { x: C.x + at.dx, y: C.y + at.dy, z: C.z + at.dz }, headPlane: at.plane, walking: false })
  return `<!doctype html><html>${HEAD}<body>${renderToString(createElement(SavedChunks))}</body></html>`
}

/** Boxes on the page; `without`: as the card is with no place for the block's line at all. */
function boxes(without: boolean) {
  const q = (s: string): Element | null => document.querySelector(s)
  if (without) {
    (q('.saved-where__near') as HTMLElement).style.display = 'none'
    ;(q('.saved-where__side') as HTMLElement).style.cssText = 'align-self: center; display: block'
  }
  const of = (e: Element | null) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
  const words = q('.saved-near__words'), near = q('.saved-near'), bolt = q('.saved-near > svg')
  return {
    text: q('.saved-where')!.textContent ?? '', dial: of(q('.saved-locator'))!, big: of(q('.saved-where__big'))!, facts: of(q('.saved-where__facts'))!, side: of(q('.saved-where__side'))!,
    acts: of(q('.saved-actions--main'))!, words: of(words), font: near ? parseFloat(getComputedStyle(near).fontSize) : 0,
    bolt: !!bolt && getComputedStyle(bolt).display !== 'none',
    tap: near ? (() => { const b = near.getBoundingClientRect(), s = getComputedStyle(near, '::before'); return { w: parseFloat(s.width), h: parseFloat(s.height), l: b.left + parseFloat(s.left), t: b.top + parseFloat(s.top) } })() : null,
    hit: words ? (() => { const r = words.getBoundingClientRect(); return [[r.left + 2, r.top - 8], [r.right - 2, r.bottom + 7], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]].every(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.saved-near')) })() : false,
  }
}

describe.skipIf(!HAVE_CHROMIUM)('near block X beside the map', () => {
  for (const [w, h] of [[320, 568], [360, 740], [372, 800], [390, 844], [1440, 900]] as const) {
    for (const [state, at, word] of STATES) {
      it(`${w}x${h}, ${state}`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 })
        try {
          const tab = await ctx.newPage()
          const look = async (block: number | null, without = false) => { await tab.setContent(card(at, block)); return tab.evaluate(boxes, without) }
          const bare = await look(null, true)
          expect(bare.text).toContain(word)
          const empty = await look(null)
          for (const block of BLOCKS) {
            const m = await look(block)
            // The map, the big words and the buttons: the same with a block, with none yet, and (map and buttons) with no place for one.
            for (const k of ['dial', 'big', 'facts', 'acts'] as const) expect(m[k], `${k} as with no block`).toEqual(empty[k])
            expect(m.dial).toEqual(bare.dial)
            expect(m.acts).toEqual(bare.acts)
            // At the top of the map's height, in line with the big words, whole, on one line, over them and on nothing.
            const b = m.words!
            expect(b.l - (m.bolt ? 20 : 0)).toBeCloseTo(m.big.l, 0)
            expect(b.t).toBeGreaterThanOrEqual(m.dial.t - 1)
            expect(b.b - b.t).toBeLessThanOrEqual(20)
            expect(b.b).toBeLessThanOrEqual(m.big.t + 0.5)
            expect(b.r).toBeLessThanOrEqual(m.side.r + 0.5)
            expect(m.tap!.h).toBeGreaterThanOrEqual(36)
            expect(m.hit, 'a finger a little off the words still finds them').toBe(true)
            if (w >= 360) expect(m.font).toBe(13)
            if (w >= 390) expect(m.bolt).toBe(true)
          }
        } finally { await ctx.close() }
      }, 30_000)
    }
  }
})
