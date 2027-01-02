/**
 * markerLineRowLayout.test.tsx - the top chip row's place from the top of the screen with the Region Marker on,
 * measured in a real browser (owner, 2027-01-01).
 *
 * "prod regression: chips have a gap between the top row and top of screen. make it what it was before." 2.74.0 (#1663)
 * drew the Marker's own line above the status row whenever the Marker was on, one row tall with nothing in it, so CHAIN
 * and the chips beside it stood a row and a gap lower than on 2.73. Now the line is drawn only while a name (or a
 * public tier's proof) shows (hud/MarkerChip.tsx MarkerLine).
 *
 * The real MarkerLine, rendered into the row group as App.tsx draws it (the line, then the CHAIN chip's row), with the
 * app's own stylesheet, in headless Chromium at 832x1000 (the owner's), 412x915 and 1440x900, in TERRAIN and out of it:
 *   - no name here, the Marker on: no line at all, and CHAIN's top is where it is with no Marker (2.73's markup), at the
 *     stack's own top (12px);
 *   - a name here: its chip at the stack's top, as #1663 drew it, and the row under it.
 * Nothing is fetched: the page is set from a string. Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { MarkerLine } from '../MarkerChip'
import { markerOn } from '../../lib/marker/markerFlag'
import { useMarkers } from '../../store/useMarkers'
import { useTutorial } from '../../store/useTutorial'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('markerLineRowLayout: Playwright Chromium is not installed here; the top row layout test is skipped')

const SIZES = [
  { name: '832x1000', w: 832, h: 1000, touch: true },
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]

const CHAIN = '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><svg width="13" height="13" class="explorer__icon"></svg><span class="explorer__words">CHAIN</span>'
  + '<span class="explorer__bar"><i style="transform: scaleX(1);"></i></span><span class="livedot livedot--live"></span><svg width="12" height="12" class="explorer__chev"></svg></button>'
const GEMS = '<div class="statchip-wrap" role="status"><button class="statchip statchip--nearby chamfered"><svg width="13" height="13"></svg><span class="statchip__n">1</span></button></div>'

/** The stack as App.tsx draws it: the row group (the Marker's line, then the CHAIN chip's .explorer), the other groups, the arrow. */
const stack = (line: string, terrain: boolean): string => '<div class="instruments instruments--shown">'
  + `<div class="instruments__group instruments__group--row">${line}<div class="explorer"><div class="explorer__chiprow statusrow">${CHAIN}${GEMS}</div></div></div>`
  + '<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status"></div><div class="instruments__group instruments__group--toast"></div>'
  + '<button class="chipfold" aria-label="Fold"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body"></span></span></button></div>'
  + '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div>'
  + (terrain ? '<div class="terrainview"></div>' : '')

const markup: Record<'none' | 'empty' | 'named', string> = { none: '', empty: '', named: '' }

beforeAll(async () => {
  useTutorial.setState({ active: false })
  // The Marker on, standing in a room with no name.
  useMarkers.setState({ here: {}, proof: null, sheet: false, seen: null, room: null, standing: [] })
  markup.empty = renderToString(createElement(MarkerLine))
  // A named Grid where you stand.
  useMarkers.setState({ here: { 12: { tier: 12, base: { x: 0n, y: 0n, z: 0n }, title: 'Quiet Stacks', description: '', owner: 'a'.repeat(64), placed: 1, others: 0 } } })
  markup.named = renderToString(createElement(MarkerLine))
  useMarkers.setState({ here: {} })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
let browser: Browser | null = null
afterAll(async () => { await browser?.close() })

describe('the Marker\'s line', () => {
  it('is not drawn at all while no name shows, the Marker on', () => {
    expect(markerOn()).toBe(true)
    expect(markup.empty).toBe('')
  })
  it('is drawn with its chip while a name shows', () => {
    expect(markup.named).toContain('markerline')
    expect(markup.named).toContain('QUIET STACKS')
  })
})

describe.skipIf(!HAVE_CHROMIUM)('the top chip row\'s offset from the top of the screen, in a real browser', () => {
  for (const { name, w, h, touch } of SIZES) {
    for (const terrain of [true, false]) {
      it(`${name} ${terrain ? 'TERRAIN' : 'out of TERRAIN'}: CHAIN at the stack's top with no name, as with no Marker; a name above it`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        const read = async (line: string): Promise<{ chain: number; stack: number; marker: { t: number; b: number } | null; gap: number }> => {
          await tab.evaluate((html) => { document.querySelector('.app')!.innerHTML = html }, stack(line, terrain))
          return tab.evaluate(() => {
            const chip = document.querySelector('.statchip--marker')?.getBoundingClientRect()
            const stackEl = document.querySelector<HTMLElement>('.instruments')!
            return {
              chain: document.querySelector('.explorer__toggle')!.getBoundingClientRect().top,
              stack: stackEl.getBoundingClientRect().top,
              marker: chip ? { t: chip.top, b: chip.bottom } : null,
              gap: parseFloat(getComputedStyle(stackEl).rowGap),
            }
          })
        }
        const none = await read(markup.none)
        const empty = await read(markup.empty)
        const named = await read(markup.named)
        await ctx.close()
        // No Marker at all (2.73): CHAIN at the stack's top, the stack 12px from the top of the screen.
        expect(none.stack, 'the stack\'s top').toBe(12)
        expect(none.chain, 'CHAIN with no Marker').toBeCloseTo(none.stack, 1)
        // The Marker on, no name here: exactly the same place.
        expect(empty.chain, `CHAIN with the Marker on and no name: ${empty.chain}, with no Marker ${none.chain}`).toBeCloseTo(none.chain, 1)
        expect(empty.marker).toBeNull()
        // A name here: its chip where CHAIN stood, the row under it.
        expect(named.marker, 'the name\'s chip').not.toBeNull()
        expect(named.marker!.t, 'the name\'s chip at the stack\'s top').toBeCloseTo(none.chain, 1)
        expect(named.chain, 'the row under the name').toBeGreaterThanOrEqual(named.marker!.b + named.gap - 0.5)
      }, 60_000)
    }
  }
})
