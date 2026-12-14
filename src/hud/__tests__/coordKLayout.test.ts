/**
 * coordKLayout.test.ts - the K row in Position and View fits, measured in a
 * real browser (arkinox, 2026-12-13).
 *
 * Each panel is rendered as the app renders it, inside the menu column, with
 * the app's own stylesheet, in headless Chromium (playwright) at a 360x640
 * phone and a 1440x900 desktop, with the widest X, Y and Z there are (2^85 - 1
 * on every axis). On both: K sits label over value like X, Y, Z and SECTOR,
 * in the grid's left column, inside the panel, nothing overflows, and K going
 * from one digit to two moves nothing. Nothing is fetched: the page is set
 * from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set
 * PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// Every store hook reads the live state, so a server render shows what the store holds now.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { PositionPanel, ViewAtPanel } from '../Hud'
import { useCyberspace } from '../../store/useCyberspace'
import { surfacePosition } from '../../lib/earthSurface'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('coordKLayout: Playwright Chromium is not installed here; the K row layout test is skipped')

const MAX = (1n << 85n) - 1n
const WIDEST = { x: MAX, y: MAX, z: MAX }

/** A panel in the menu's right column, as the app nests it. */
function page(Panel: () => JSX.Element, id: string): string {
  const panel = renderToString(createElement(Panel))
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head>`
    + `<body><div class="hud hud--menu"><div class="hud__col hud__col--right"><div class="slot" data-panel-id="${id}">${panel}</div></div></div></body></html>`
}

interface Measure {
  cells: number
  label: string
  value: string
  labelAbove: boolean
  leftColumn: boolean
  ownRow: boolean
  inside: boolean
  dlOverflow: number
  panelOverflow: number
  docOverflow: number
  rects: number[][]
  nextTop: number
}

afterEach(() => {
  useCyberspace.getState().clearFocus()
})

describe.skipIf(!HAVE_CHROMIUM)('the K row in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const panels: [string, string, () => JSX.Element, () => void][] = [
    ['Position', 'position', PositionPanel, () => { useCyberspace.setState({ position: { ...WIDEST } }) }],
    ['View', 'viewat', ViewAtPanel, () => { useCyberspace.getState().focusOn({ ...WIDEST }, 0, 'far', undefined, true) }],
  ]
  for (const [name, viewport] of [['a 360x640 phone', { width: 360, height: 640 }], ['a 1440x900 desktop', { width: 1440, height: 900 }]] as const) {
    for (const [title, id, Panel, set] of panels) {
      it(`${title} on ${name}: K is label over value in the left column, inside the panel, and two digits move nothing`, async () => {
        const before = useCyberspace.getState().position
        set()
        let html: string
        try { html = page(Panel, id) } finally { useCyberspace.setState({ position: before }) }
        const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 })
        try {
          const p = await ctx.newPage()
          await p.route('**/*', (r) => r.abort())
          await p.setContent(html)
          const measure = (): Promise<Measure> => p.evaluate(() => {
            const dl = document.querySelector('dl.stats--axes') as HTMLElement
            const cells = Array.from(dl.children) as HTMLElement[]
            const k = cells[4]
            const dt = k.querySelector('dt') as HTMLElement
            const dd = k.querySelector('dd') as HTMLElement
            const kr = k.getBoundingClientRect()
            const x = cells[0].getBoundingClientRect()
            const z = cells[2].getBoundingClientRect()
            const panel = dl.closest('.panel') as HTMLElement
            const pr = panel.getBoundingClientRect()
            const next = dl.nextElementSibling as HTMLElement
            const box = (e: Element): number[] => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10) }
            return {
              cells: cells.length,
              label: dt.textContent ?? '',
              value: dd.textContent ?? '',
              labelAbove: dt.getBoundingClientRect().bottom <= dd.getBoundingClientRect().top + 0.5,
              leftColumn: Math.abs(kr.left - x.left) < 1,
              ownRow: kr.top >= z.bottom - 0.5,
              inside: kr.left >= pr.left - 0.5 && kr.right <= pr.right + 0.5 && kr.width > 0 && dd.scrollWidth <= dd.clientWidth,
              dlOverflow: dl.scrollWidth - dl.clientWidth,
              panelOverflow: panel.scrollWidth - panel.clientWidth,
              docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              rects: [dl, ...cells, dd].map(box),
              nextTop: Math.round(next.getBoundingClientRect().top * 10) / 10,
            }
          })
          const first = await measure()
          // The View panel's sixth cell is its Surface, beside K (unseen off the ground; see below).
          expect(first.cells).toBe(id === 'viewat' ? 6 : 5)
          expect(first.label).toBe('K')
          expect(first.value).toMatch(/^\d{1,2}$/)
          expect(first.labelAbove).toBe(true)
          expect(first.leftColumn).toBe(true)
          expect(first.ownRow).toBe(true)
          expect(first.inside).toBe(true)
          expect(first.dlOverflow).toBeLessThanOrEqual(0)
          expect(first.panelOverflow).toBeLessThanOrEqual(0)
          expect(first.docOverflow).toBeLessThanOrEqual(0)
          // K from 0 to 16 moves nothing: the grid, its cells and what follows it stay put.
          const at = async (v: string): Promise<Measure> => {
            await p.evaluate((t) => { ((document.querySelector('dl.stats--axes') as HTMLElement).children[4].querySelector('dd button') as HTMLElement).textContent = t }, v)
            return measure()
          }
          const one = await at('0')
          const two = await at('16')
          expect(two.rects.slice(0, 6)).toEqual(one.rects.slice(0, 6))
          expect(two.nextTop).toBe(one.nextTop)
          expect(two.inside).toBe(true)
          expect(two.panelOverflow).toBeLessThanOrEqual(0)
        } finally {
          await ctx.close()
        }
      }, 30_000)
    }
  }
})

describe.skipIf(!HAVE_CHROMIUM)('the View panel\'s Surface cell in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  for (const [name, viewport] of [['a 360x640 phone', { width: 360, height: 640 }], ['a 1440x900 desktop', { width: 1440, height: 900 }]] as const) {
    it(`on ${name}: beside K, label over value like the rest, one line, and coming or going moves nothing`, async () => {
      // A place on the ground as far from the prime meridian and the equator as a reading gets: its widest.
      useCyberspace.getState().focusOn(surfacePosition(-89.95, -179.95), 0, 'EARTH', undefined, true)
      const html = page(ViewAtPanel, 'viewat')
      const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 })
      try {
        const p = await ctx.newPage()
        await p.route('**/*', (r) => r.abort())
        await p.setContent(html)
        const measure = () => p.evaluate(() => {
          const dl = document.querySelector('dl.stats--axes') as HTMLElement
          const cells = Array.from(dl.children) as HTMLElement[]
          const [k, surface] = [cells[4], cells[5]]
          const box = (e: Element): number[] => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10) }
          const dd = surface.querySelector('dd') as HTMLElement
          const panel = dl.closest('.panel') as HTMLElement
          return {
            label: surface.querySelector('dt')?.textContent ?? '',
            value: dd.textContent ?? '',
            seen: getComputedStyle(surface).visibility !== 'hidden',
            sameRow: Math.abs(surface.getBoundingClientRect().top - k.getBoundingClientRect().top) < 0.5,
            rightOfK: surface.getBoundingClientRect().left > k.getBoundingClientRect().right,
            labelAbove: (surface.querySelector('dt') as HTMLElement).getBoundingClientRect().bottom <= dd.getBoundingClientRect().top + 0.5,
            oneLine: Math.abs(dd.getBoundingClientRect().height - (k.querySelector('dd') as HTMLElement).getBoundingClientRect().height) < 0.5,
            panelOverflow: panel.scrollWidth - panel.clientWidth,
            rects: [dl, ...cells].map(box),
            nextTop: Math.round((dl.nextElementSibling as HTMLElement).getBoundingClientRect().top * 10) / 10,
          }
        })
        const shown = await measure()
        expect(shown.label).toBe('Surface')
        expect(shown.value).toMatch(/^\d+\.\d°[NS] \d+\.\d°[EW]$/)
        expect(shown.seen).toBe(true)
        expect(shown.sameRow).toBe(true)
        expect(shown.rightOfK).toBe(true)
        expect(shown.labelAbove).toBe(true)
        expect(shown.oneLine).toBe(true)
        expect(shown.panelOverflow).toBeLessThanOrEqual(0)
        // Off the ground: the cell stays where it was, unseen, and nothing round it moves.
        await p.evaluate(() => {
          const cell = (document.querySelector('dl.stats--axes') as HTMLElement).children[5] as HTMLElement
          cell.className = 'stats__unseen'
          ;(cell.querySelector('button') as HTMLElement).textContent = '0.0°N 0.0°E'
        })
        const gone = await measure()
        expect(gone.seen).toBe(false)
        expect(gone.rects).toEqual(shown.rects)
        expect(gone.nextTop).toBe(shown.nextTop)
      } finally {
        await ctx.close()
      }
    }, 30_000)
  }
})
