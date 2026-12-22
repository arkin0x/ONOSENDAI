/**
 * savedFootLayout.test.tsx - the saved chunk card's last line, "Card as of 16 DEC 2026." and "Counted again each visit."
 * (owner, 2026-12-21: "the text is oddly spaced"): on his phone the two stood side by side and each broke in two. Drawn
 * with the app's own stylesheet in headless Chromium at phone widths and a desktop's, each sentence stays on one line,
 * the second under the first where they do not both fit. Every letter is set 6.3px wide, as his phone's font draws it
 * (0.6 of the 9px size and the 0.1em between letters): a narrower font here would fit what broke there. Nothing is
 * fetched. Skipped, saying so, where Playwright's Chromium is not installed.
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
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { SavedChunks } from '../SavedChunks'
import { closeSavedChunks, openSavedChunks } from '../savedChunksUi'
import { resetStarredChunks, setStarredDeps, starChunk } from '../../store/starredChunks'
import { chunkKey } from '../../lib/terrain/coords'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('savedFootLayout: Playwright Chromium is not installed here; the layout test is skipped')

/** A letter's width on his phone, the space after it included, CSS pixels. */
const LETTER = 6.3

let html = ''
let browser: Browser | null = null
beforeAll(async () => {
  resetStarredChunks()
  setStarredDeps({ self: () => 'a'.repeat(64), live: () => false, storage: null, prefs: null })
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 16, 12))
  const key = chunkKey({ x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 })
  starChunk(key, { g: 'volcanic', k: 14, m: 11, r: [[42, 1, 0, 1], [7, 40, 3, 0]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
  now.mockRestore()
  openSavedChunks(key)
  html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head><body>${renderToString(createElement(SavedChunks))}</body></html>`
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { closeSavedChunks(); resetStarredChunks(); setStarredDeps(null); await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('the saved chunk card\'s last line', () => {
  for (const [w, h] of [[360, 740], [372, 800], [390, 844], [412, 915], [1440, 900]] as const) {
    it(`${w}x${h}: each sentence whole on one line, inside the card`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 })
      try {
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(html)
        const m = await tab.evaluate((letter) => {
          const foot = document.querySelector('.survey-card__foot') as HTMLElement
          const first = foot.querySelector('span')!
          // This font's own letter width, then the spacing that makes each `letter` wide.
          foot.style.letterSpacing = '0px'
          const probe = document.createElement('i')
          probe.style.cssText = 'position: absolute; font-style: normal; white-space: pre'
          probe.textContent = first.textContent
          foot.append(probe)
          const own = probe.getBoundingClientRect().width / first.textContent!.length
          probe.remove()
          foot.style.letterSpacing = `${letter - own}px`
          const f = foot.getBoundingClientRect()
          return {
            foot: { l: f.left, r: f.right },
            lines: [...foot.querySelectorAll('span')].map((s) => {
              const range = document.createRange()
              range.selectNodeContents(s)
              const r = s.getBoundingClientRect()
              return { words: s.textContent, rows: new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size, l: r.left, r: r.right, t: r.top, b: r.bottom }
            }),
          }
        }, LETTER)
        expect(m.lines.map((l) => l.words)).toEqual(['Card as of 16 DEC 2026.', 'Counted again each visit.'])
        const [a, b] = m.lines
        for (const l of m.lines) {
          expect(l.rows, `"${l.words}" on one line`).toBe(1)
          expect(l.l, 'inside the card').toBeGreaterThanOrEqual(m.foot.l - 0.5)
          expect(l.r, 'inside the card').toBeLessThanOrEqual(m.foot.r + 0.5)
        }
        // His phone's width: one under the other, from the same left edge. A desktop: the two ends of one line.
        if (w <= 372) {
          expect(b.t).toBeGreaterThanOrEqual(a.b - 0.5)
          expect(Math.abs(a.l - b.l)).toBeLessThanOrEqual(0.5)
        }
        if (w === 1440) expect(Math.abs(a.t - b.t)).toBeLessThanOrEqual(0.5)
      } finally {
        await ctx.close()
      }
    }, 30_000)
  }
})
