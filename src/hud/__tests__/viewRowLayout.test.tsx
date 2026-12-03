/**
 * viewRowLayout.test.tsx - VIEW's bottom on MAIN's frame (owner, 2026-12-03: "The VIEW mode menu button and
 * everything else is still a totally different layout and totally inconsistent with what I view to be the correct
 * layout in MAIN"), measured in a real browser: VIEW's row (MENU, CHAT and the star's plates, HOP HERE, RECALL, the lit
 * VIEW), NUDGE and SCAN over it, and the hotbar with PLACE HERE, as TouchControls and ViewHotbar draw them with the
 * app's own stylesheet, in headless Chromium at a phone and at desktop widths, with the menu's columns shut and open.
 * Nothing overlaps anything else, and the hotbar stands on the row's columns (at 1280 with the menu open the hotbar sat
 * 10px off the row and PLACE HERE ran toward HOP HERE). Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { ViewHotbar } from '../../terrain/Hotbar'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('viewRowLayout: Playwright Chromium is not installed here; the VIEW row layout test is skipped')

/** VIEW's bottom as the app draws it, the menu's columns pushing the scene in by `shiftL` px on the left. */
function page(markup: string, shiftL: number): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head>`
    + `<body><div class="app" style="--hud-shift-l: ${shiftL}px">${markup}</div></body></html>`
}

type Box = { name: string; l: number; t: number; r: number; b: number }

let browser: Browser | null = null
let markup = ''

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  // The cursor off your avatar: HOP HERE and RECALL both up.
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  markup = renderToString(createElement(TouchControls)) + renderToString(createElement(ViewHotbar))
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { await browser?.close() })

/** Every part of VIEW's bottom on screen, and the row's and the hotbar's left edges. */
async function measure(width: number, height: number, touch: boolean, shiftL: number): Promise<{ boxes: Box[]; rowLeft: number; barLeft: number }> {
  const ctx = await browser!.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  // Nothing leaves the page: it is set from a string.
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(page(markup, shiftL))
  const out = await tab.evaluate(() => {
    const pick = (sel: string, name: (e: Element, i: number) => string): Box[] => [...document.querySelectorAll(sel)].map((e, i) => {
      const r = e.getBoundingClientRect()
      return { name: name(e, i), l: r.left, t: r.top, r: r.right, b: r.bottom }
    }).filter((x) => x.r > x.l && x.b > x.t)
    const boxes = [
      ...pick('.terrain-viewbar .terrain-slot', (_e, i) => `slot ${i + 1}`),
      ...pick('.terrain-placehere', () => 'PLACE HERE'),
      ...pick('.touchops > button', (e) => String(e.className).split(' ')[0]),
      ...pick('.terraindock--view > *', (e) => String(e.className).split(' ')[1] ?? 'plate'),
      ...pick('.nudgebtn', () => 'NUDGE'),
      ...pick('.scanvisor', () => 'SCAN'),
    ]
    const row = document.querySelector('.terraindock--view')!.getBoundingClientRect()
    const bar = document.querySelector('.terrain-viewbar .terrain-slot')!.getBoundingClientRect()
    return { boxes, rowLeft: row.left, barLeft: bar.left }
  })
  await ctx.close()
  return out
}

/** Each pair of parts that overlap by more than a hairline. */
function overlaps(boxes: Box[]): string[] {
  const out: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t)
      if (w > 0.5 && h > 0.5) out.push(`${a.name} x ${b.name}`)
    }
  }
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('VIEW\'s bottom in a real browser, on MAIN\'s frame', () => {
  const cases: Array<[string, number, number, boolean, number]> = [
    ['a 412 phone', 412, 915, true, 0],
    ['a 360 phone', 360, 800, true, 0],
    ['1280 desktop', 1280, 800, false, 0],
    ['1280 desktop, menu open', 1280, 800, false, 336],
    ['1440 desktop, menu open', 1440, 771, false, 336],
  ]
  for (const [name, w, h, touch, shiftL] of cases) {
    it(`${name}: nothing overlaps, and the hotbar stands on the row's columns`, async () => {
      const { boxes, rowLeft, barLeft } = await measure(w, h, touch, shiftL)
      expect(boxes.some((b) => b.name === 'PLACE HERE')).toBe(true)
      expect(boxes.some((b) => b.name === 'touchops__back')).toBe(true)
      expect(overlaps(boxes)).toEqual([])
      expect(Math.abs(barLeft - rowLeft)).toBeLessThanOrEqual(1)
    }, 30_000)
  }
})
