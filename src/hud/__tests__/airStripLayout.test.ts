/**
 * airStripLayout.test.ts - the ghost block's distance in MAIN (terrain/AirStepper.tsx, the − / distance / + strip),
 * measured in a real browser. The owner's rule (2026-12-05): "narrow phone already looks perfect. wide phone: move the air
 * placement button down to the hotbar row and leave the jump/down buttons where they are. if you cant move the air
 * placement down to the hotbar level, then move the jump/down buttons up so they dont overlap."
 *
 * So: where the hotbar's row has room right of the hotbar (the strip's 132px and an 8px gap), the strip lies on it, its
 * bottom the hotbar's, its right edge DOWN's, and JUMP and DOWN stand exactly where v2 has them; elsewhere the strip keeps
 * v2's place under JUMP and DOWN, and they rise only if they must. Never on JUMP, DOWN, the hotbar or the bottom row.
 *
 * MAIN's bottom is drawn with the classes TerrainView, Hotbar, AirStepper, TouchControls and TerrainDock render and the
 * app's own stylesheet, in headless Chromium (playwright). Nothing is fetched: the page is set from a string. The menu's
 * columns are stood in for as desktopTouchLayout.test.ts does. Skipped, saying so, where Playwright's Chromium is not
 * installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('airStripLayout: Playwright Chromium is not installed here; the layout test is skipped')

const slot = (n: number): string => `<button class="terrain-slot"><span class="terrain-slot__num">${n}</span><span class="terrain-slot__count"></span></button>`

function page(touch: boolean, menu: boolean): string {
  const root = menu ? '--hud-cover-l: 336px; --hud-cover-r: 316px; --terrain-keys-h: 33px;' : '--terrain-keys-h: 14px;'
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head><body>`
    + '<div class="app">'
    + `<div class="hud hud--menu" style="display:none">${menu ? '<div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div>' : ''}</div>`
    + '<div class="terrainview">'
    + `<div class="terrain-hotbar">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(slot).join('')}<button type="button" class="terrain-gravity chamfered">GRAVITY<kbd class="terrain-key">Z</kbd></button></div>`
    + '<div class="terrain-tools">'
    + '<button class="terrain-act terrain-act--place">PLACE<kbd class="terrain-key">E</kbd></button>'
    + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash">SMASH<kbd class="terrain-key">F</kbd></button></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--air"><span class="terrain-air"><button class="terrain-air__btn"></button><button class="terrain-air__value">3</button><button class="terrain-air__btn"></button></span><span class="terrain-air__hint">WHEEL</span></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">SURVEY<kbd class="terrain-key">G</kbd></button></span>'
    + '</div>'
    + `<div class="terraindock${touch ? ' terraindock--touch' : ''}">`
    + '<span class="terraindock__plate terraindock__plate--menu chamfered"></span><span class="terraindock__plate terraindock__plate--chat chamfered"></span>'
    + '<button class="terraindock__btn terraindock__btn--star chamfered"></button>'
    + '<button class="terraindock__btn terraindock__btn--bag chamfered"></button><button class="terraindock__btn terraindock__btn--view chamfered"><span class="terraindock__word">VIEW</span></button>'
    + '</div>'
    + '</div>'
    + '<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span></button>'
    + '<button class="touchpad__key touchpad__key--down is-gravity"><span class="touchpad__sub">GRAVITY</span></button></div></div>'
    + '</div></body></html>'
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }
interface Seen { strip: Box; jump: Box | null; down: Box | null; hotbar: Box; others: Box[] }

function measure(): Seen {
  const box = (e: Element, name: string): Box | null => {
    const b = e.getBoundingClientRect()
    if (getComputedStyle(e).display === 'none' || b.width === 0) return null
    return { name, left: b.left, top: b.top, right: b.right, bottom: b.bottom }
  }
  const all = (sel: string, name: string): Box[] => Array.from(document.querySelectorAll(sel)).map((e) => box(e, name)).filter((b): b is Box => b !== null)
  const slots = all('.terrain-hotbar > .terrain-slot', 'the hotbar')
  return {
    strip: box(document.querySelector('.terrain-air')!, 'strip')!,
    jump: box(document.querySelector('.touchpad__key--jump')!, 'JUMP'),
    down: box(document.querySelector('.touchpad__key--down')!, 'DOWN'),
    hotbar: { name: 'hotbar', left: Math.min(...slots.map((b) => b.left)), top: slots[0].top, right: Math.max(...slots.map((b) => b.right)), bottom: slots[0].bottom },
    others: [...all('.touchpad__key--jump, .touchpad__key--down', 'JUMP or DOWN'), ...slots, ...all('.terraindock > *', 'the bottom row')],
  }
}

const meet = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
const at = (b: Box | null): number[] => (b ? [b.left, b.top, b.right, b.bottom].map(Math.round) : [])

/** v2's own JUMP, DOWN and strip (left, top, right, bottom), measured on origin/v2 before this change. */
const V2: Record<string, { jump: number[]; down: number[]; strip?: number[] }> = {
  '412x915': { jump: [276, 655, 340, 719], down: [346, 683, 398, 735], strip: [271, 764, 403, 808] },
  '360x800': { jump: [224, 542, 288, 606], down: [294, 570, 346, 622], strip: [219, 649, 351, 693] },
  '844x390': { jump: [708, 174, 772, 238], down: [778, 202, 830, 254] },
}
/**
 * A big touch screen (a tablet; owner, 2026-12-09: "note the button positions when the menu is closed"): the right
 * thumb's cluster stands beside the hotbar, as on a phone, DOWN's right edge 140px right of the hotbar's (room for the
 * strip's 132px and its 8px gap), not at the screen's edge. JUMP and DOWN keep v2's height (top, bottom).
 */
const BIG: Record<string, { jumpY: number[]; downY: number[] }> = {
  '928x969': { jumpY: [753, 817], downY: [781, 833] },
  '1280x800': { jumpY: [584, 648], downY: [612, 664] },
  '1920x1080': { jumpY: [864, 928], downY: [892, 944] },
}

describe.skipIf(!HAVE_CHROMIUM)('the ghost block\'s distance in MAIN, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const look = async (width: number, height: number, touch: boolean, menu = false): Promise<Seen> => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch })
    try {
      const p = await ctx.newPage()
      await p.route('**/*', (r) => r.abort())
      await p.setContent(page(touch, menu))
      return await p.evaluate(measure)
    } finally {
      await ctx.close()
    }
  }

  for (const [w, h] of [[412, 915], [360, 800], [844, 390]] as const) {
    it(`a finger at ${w}x${h}: on nothing; on the hotbar's row exactly when it fits there; JUMP and DOWN v2's`, async () => {
      const seen = await look(w, h, true)
      const { strip, jump, down, hotbar } = seen
      expect(seen.others.filter((b) => meet(strip, b)).map((b) => b.name)).toEqual([])
      const fits = down!.right - hotbar.right >= 132 + 8 - 0.5
      expect(Math.abs(strip.bottom - hotbar.bottom) < 0.5).toBe(fits)
      const v2 = V2[`${w}x${h}`]
      expect(at(jump)).toEqual(v2.jump)
      expect(at(down)).toEqual(v2.down)
      if (fits) expect(strip.right).toBeCloseTo(down!.right, 0)
      else expect(at(strip)).toEqual(v2.strip)
    }, 30_000)
  }

  it('where it goes: on the row on the owner\'s tablet (928x969), a desktop-sized touch screen and a phone on its side; under DOWN on narrow phones', async () => {
    for (const [w, h, row] of [[928, 969, true], [1280, 800, true], [844, 390, true], [412, 915, false], [360, 800, false]] as const) {
      const seen = await look(w, h, true)
      expect(Math.abs(seen.strip.bottom - seen.hotbar.bottom) < 0.5, `${w}x${h}`).toBe(row)
    }
  }, 60_000)

  for (const [w, h] of [[928, 969], [1280, 800], [1920, 1080]] as const) {
    it(`a finger at ${w}x${h}: the cluster beside the hotbar, the strip on the hotbar's row, JUMP and DOWN at v2's height`, async () => {
      const seen = await look(w, h, true)
      const { strip, jump, down, hotbar } = seen
      expect(seen.others.filter((b) => meet(strip, b)).map((b) => b.name)).toEqual([])
      expect(down!.right - hotbar.right).toBeCloseTo(140, 0)
      expect(strip.bottom).toBeCloseTo(hotbar.bottom, 0)
      expect(strip.right).toBeCloseTo(down!.right, 0)
      expect(strip.left - hotbar.right).toBeGreaterThanOrEqual(8 - 0.5)
      const big = BIG[`${w}x${h}`]
      expect([jump!.top, jump!.bottom].map(Math.round)).toEqual(big.jumpY)
      expect([down!.top, down!.bottom].map(Math.round)).toEqual(big.downY)
    }, 30_000)
  }

  // The stand-in columns: 336px of the left, 316px of the right (as the app measures them), each 16px from its edge.
  it('the menu\'s columns open on a 1920x1080 touch screen: the cluster rides with the hotbar, the strip still on its row, nothing rises', async () => {
    const seen = await look(1920, 1080, true, true)
    const shut = await look(1920, 1080, true, false)
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
    expect(seen.down!.right - seen.hotbar.right).toBeCloseTo(140, 0)
    expect(seen.strip.bottom).toBeCloseTo(seen.hotbar.bottom, 0)
    expect(seen.jump!.top).toBeCloseTo(shut.jump!.top, 0)
    expect(seen.down!.right).toBeLessThanOrEqual(1920 - 316 - 16 + 0.5)
  }, 30_000)

  it('the menu\'s columns open on a 1280x800 touch screen: the cluster stops 16px short of the right column, the strip under JUMP and DOWN, on nothing', async () => {
    const seen = await look(1280, 800, true, true)
    const shut = await look(1280, 800, true, false)
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
    expect(seen.down!.right).toBeCloseTo(1280 - 316 - 16, 0)
    // No room on the hotbar's row: the strip under JUMP and DOWN, which rise just enough, as on a phone held upright.
    expect(seen.strip.bottom).toBeLessThan(seen.hotbar.top)
    expect(seen.strip.top).toBeGreaterThanOrEqual(Math.max(seen.jump!.bottom, seen.down!.bottom) - 0.5)
    expect(seen.jump!.top).toBeLessThan(shut.jump!.top)
  }, 30_000)

  it('a mouse at 1280x800: the distance beside PLACE\'s cell as on v2, on nothing', async () => {
    const seen = await look(1280, 800, false)
    expect(seen.jump).toBeNull()
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
  }, 30_000)
})
