/**
 * tutorialToastLayout.test.tsx - the tutorial toast's two buttons on one row, measured in a real browser (owner,
 * 2026-12-11: "fix the 'haven't finished the tutorial yet' too please"; review of #1264).
 *
 * The chip as hud/TutorialToast.tsx draws it (rendered from the component, for an offer standing to a returning
 * player), in the top-left stack's toast group (InstrumentStack.tsx), with the app's own stylesheet, in headless
 * Chromium from a 320px phone to a 1440px desktop. At each width:
 *   - START and LATER sit on the same row, side by side (they once parted between about 436 and 525px: START beside
 *     the sentence, LATER alone under it);
 *   - the gift sits beside the sentence, never on a row of its own (it once did at 320px);
 *   - the sentence takes at most three lines from 390px up, four at 360px and five on a 320px phone, where the chip is
 *     164px (one fewer each until 2026-12-21, measured with letters narrower than any phone's), two on a desktop;
 *   - nothing spills out of the chip.
 * Nothing is fetched: the page is set from a string. With TUTBOX_SHOTS=1 each width is also saved as a picture
 * (onosendai/screenshots-tutbox/layout-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})
// Its offer standing and nothing in the way (tutorial/toast.ts toastFits, tested in tutorial/__tests__/tutorialToast):
// this file is about where the chip's parts go, not when it shows.
vi.mock('../../tutorial/toast', async (orig) => ({ ...(await orig<typeof import('../../tutorial/toast')>()), toastFits: () => true, noteToastOnScreen: () => {} }))

import { useCyberspace } from '../../store/useCyberspace'
import { useTutorialToast } from '../../tutorial/toast'
import { TutorialToast } from '../TutorialToast'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('tutorialToastLayout: Playwright Chromium is not installed here; the toast layout test is skipped')
const SHOTS = process.env.TUTBOX_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/screenshots-tutbox' : null

const WIDTHS = [320, 360, 390, 412, 430, 440, 480, 525, 568, 1440] as const
const heightFor = (w: number): number => (w >= 1024 ? 900 : w <= 320 ? 640 : 844)

let browser: Browser | null = null
let toast = ''

beforeAll(async () => {
  const pubkey = useCyberspace.getState().identity.pubkey
  useCyberspace.setState({ selfCheck: { pubkey, status: 'found' } })
  useTutorialToast.setState({ offer: pubkey })
  toast = renderToString(createElement(TutorialToast))
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
})
afterAll(async () => { await browser?.close() })

const page = (): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head><body><div class="app">`
  // MAIN (an empty .terrainview stands for it): TERRAIN's big compass, top right, leaves the stack its narrowest room,
  // so the chip is as wide here as in the app (234px at 390, 284px at 440).
  + '<div class="terrainview"></div>'
  + `<div class="instruments instruments--shown"><div class="instruments__group instruments__group--toast">${toast}</div></div>`
  + '</div></body></html>'

interface Box { x: number; y: number; w: number; h: number }
interface Read { chip: Box; gift: Box; text: Box; start: Box; later: Box; lines: number }

describe('the tutorial toast, laid out', () => {
  it('is the component\'s own chip: the gift, the sentence, START and LATER in one piece', () => {
    expect(toast).toContain('tutorialtoast')
    expect(toast).toContain('toast__build')
    expect(toast).toMatch(/tutorialtoast__acts[^>]*>\s*<button[^>]*tutorialtoast__start[^>]*>START<\/button>\s*<button[^>]*tutorialtoast__later[^>]*>LATER<\/button>/)
  })

  for (const w of WIDTHS) {
    it.skipIf(!HAVE_CHROMIUM)(`${w}px wide: START and LATER on one row, the gift beside the sentence, in few lines`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: heightFor(w) }, deviceScaleFactor: 2 })
      const p = await ctx.newPage()
      try {
        await p.setContent(page())
        const r = await p.evaluate((): Read => {
          const box = (sel: string): Box => {
            const b = document.querySelector(sel)!.getBoundingClientRect()
            return { x: b.left, y: b.top, w: b.width, h: b.height }
          }
          const meta = document.querySelector('.tutorialtoast .hyperbar__meta') as HTMLElement
          const lh = parseFloat(getComputedStyle(meta).lineHeight)
          return {
            chip: box('.tutorialtoast'), gift: box('.tutorialtoast .toast__build'), text: box('.tutorialtoast .hyperbar__text'),
            start: box('.tutorialtoast__start'), later: box('.tutorialtoast__later'), lines: Math.round(meta.getBoundingClientRect().height / lh),
          }
        })
        if (SHOTS) await p.locator('.tutorialtoast').screenshot({ path: `${SHOTS}/layout-${w}.png` })
        const mid = (b: Box): number => b.y + b.h / 2
        // START and LATER: one row, LATER right after START.
        expect(Math.abs(mid(r.start) - mid(r.later))).toBeLessThan(1)
        expect(r.later.x).toBeGreaterThan(r.start.x + r.start.w)
        // The gift on the sentence's row (its first line), left of it.
        expect(r.gift.y).toBeLessThan(r.text.y + r.text.h)
        expect(r.gift.x + r.gift.w).toBeLessThanOrEqual(r.text.x)
        // At most two lines on a desktop, three on a phone (the owner's 390px), four at 360, five at 320 (a 164px chip).
        expect(r.lines).toBeLessThanOrEqual(w >= 1024 ? 2 : w >= 390 ? 3 : w >= 360 ? 4 : 5)
        // Nothing out of the chip, nor the chip out of the screen.
        for (const b of [r.gift, r.text, r.start, r.later]) {
          expect(b.x).toBeGreaterThanOrEqual(r.chip.x - 0.5)
          expect(b.x + b.w).toBeLessThanOrEqual(r.chip.x + r.chip.w + 0.5)
          expect(b.y + b.h).toBeLessThanOrEqual(r.chip.y + r.chip.h + 0.5)
        }
        expect(r.chip.x + r.chip.w).toBeLessThanOrEqual(w)
      } finally {
        await ctx.close()
      }
    })
  }
})
