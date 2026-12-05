/**
 * airStripLayout.test.ts - the ghost block's distance in MAIN (terrain/AirStepper.tsx, the − / distance / + strip),
 * measured in a real browser (owner, 2026-12-05: "why is the air placement button overlapping the gravity button? there
 * should be consistent spacing between the air placement button and the gravity/jump buttons ... it looks like there is
 * enough room to bump down the air placement button to the same row as the hotbar").
 *
 * At phones upright and on their side, tablets and desktops, with a finger, a mouse, and a desktop with a touch screen as
 * well (terrain/TerrainDock.tsx touchCapable), DOWN's face reading DOWN and GRAVITY, and the menu's columns open where
 * they open (1101px and up): the strip never stands on JUMP, DOWN, the right thumb's column (SMASH, SURVEY, PLACE), the
 * hotbar, the bottom row (MENU, CHAT, the star, BAG, VIEW) or the compass. Where the hotbar leaves room on its right it
 * stands on the hotbar's row, its bottom the hotbar's, at least the gap past the hotbar's end and under DOWN; where it
 * does not, it hangs exactly the gap (8px, the column's own gap from JUMP and DOWN) under DOWN, the same gap right of
 * PLACE, and at least the gap over the hotbar.
 *
 * MAIN's bottom is drawn as the app draws it (the classes TerrainView, Hotbar, AirStepper, TouchControls, TerrainDock
 * and Compass3D render), with the app's own stylesheet, in headless Chromium (playwright). The menu's columns are stood
 * in for as desktopTouchLayout.test.ts does: a .hud__col in the page and --hud-cover-l / --hud-cover-r on the root.
 * Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('airStripLayout: Playwright Chromium is not installed here; the layout test is skipped')

/** The gap the column keeps from JUMP and DOWN, and the strip from both. */
const GAP = 8

/** How the screen is used: a finger only (a phone, a tablet), a mouse only, or a desktop with a touch screen as well. */
type Input = 'touch' | 'mouse' | 'desktop-touch'

const slot = (n: number, cls = ''): string => `<button class="terrain-slot${cls}"><span class="terrain-slot__num">${n}</span><span class="terrain-slot__count"></span></button>`

function page(touchDock: boolean, gravity: boolean, menu: boolean): string {
  const slots = [slot(1, ' terrain-slot--compiler'), slot(2, ' is-on'), ...[3, 4, 5, 6, 7, 8, 9].map((n) => slot(n))].join('')
  const root = menu ? '--hud-cover-l: 336px; --hud-cover-r: 316px; --terrain-keys-h: 33px;' : '--terrain-keys-h: 14px;'
  const down = gravity
    ? '<button class="touchpad__key touchpad__key--down is-gravity"><span class="touchpad__sub">GRAVITY</span><span class="touchpad__keyhint">C</span></button>'
    : '<button class="touchpad__key touchpad__key--down"><span class="touchpad__sub">DOWN</span><span class="touchpad__keyhint">C</span></button>'
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head><body>`
    + '<div class="app">'
    + (menu ? '<div class="hud hud--menu" style="display:none"><div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div></div>' : '')
    + '<div class="compassdock"><div class="compass-3d"></div></div>'
    + '<div class="terrainview">'
    + `<div class="terrain-hotbar">${slots}<button type="button" class="terrain-gravity chamfered">GRAVITY<kbd class="terrain-key">Z</kbd></button></div>`
    + '<div class="terrain-tools">'
    + '<button class="terrain-act terrain-act--place">PLACE<kbd class="terrain-key">E</kbd></button>'
    + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash is-bare">SMASH<kbd class="terrain-key">F</kbd><span class="terrain-act__bar"></span></button></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--air"><span class="terrain-air"><button class="terrain-air__btn"></button><button class="terrain-air__value">3</button><button class="terrain-air__btn"></button></span><span class="terrain-air__hint">WHEEL</span></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">SURVEY<kbd class="terrain-key">G</kbd><span class="terrain-act__bar"></span></button></span>'
    + '</div>'
    + `<div class="terraindock${touchDock ? ' terraindock--touch' : ''}">`
    + '<span class="terraindock__plate terraindock__plate--menu chamfered"></span><span class="terraindock__plate terraindock__plate--chat chamfered"></span>'
    + '<button class="terraindock__btn terraindock__btn--star chamfered"></button><span class="terraindock__cell terraindock__cell--back"></span><span class="terraindock__cell terraindock__cell--stop"></span>'
    + '<button class="terraindock__btn terraindock__btn--bag chamfered"></button><button class="terraindock__btn terraindock__btn--view chamfered"><span class="terraindock__word">VIEW</span></button>'
    + '</div>'
    + '</div>'
    + '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="walkstick-home is-terrain"><span class="walkstick-home__word">MOVE</span></div></span></div></div>'
    + `<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span><span class="touchpad__keyhint">SPACE</span></button>${down}</div></div>`
    + '</div></body></html>'
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }
interface Seen {
  strip: Box | null
  hint: Box | null
  jump: Box | null
  down: Box | null
  place: Box | null
  hotbar: Box
  others: Box[]
  vw: number
  vh: number
}

describe.skipIf(!HAVE_CHROMIUM)('the ghost block\'s distance in MAIN, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const look = async (viewport: { width: number; height: number }, input: Input, gravity: boolean, menu: boolean): Promise<Seen> => {
    const phone = input === 'touch'
    const ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone })
    try {
      const p = await ctx.newPage()
      await p.route('**/*', (r) => r.abort())
      await p.setContent(page(input !== 'mouse', gravity, menu))
      return await p.evaluate(() => {
        const box = (e: Element | null, name: string): Box | null => {
          if (!e) return null
          const s = getComputedStyle(e)
          const b = e.getBoundingClientRect()
          if (s.display === 'none' || s.visibility === 'hidden' || b.width === 0 || b.height === 0) return null
          return { name, left: b.left, top: b.top, right: b.right, bottom: b.bottom }
        }
        const all = (sel: string, name: string): Box[] => Array.from(document.querySelectorAll(sel))
          .map((e) => box(e, `${name} ${String(e.className).split(' ').slice(0, 2).join('.')}`))
          .filter((b): b is Box => b !== null)
        const slots = all('.terrain-hotbar > .terrain-slot', 'hotbar')
        const hotbar: Box = {
          name: 'hotbar',
          left: Math.min(...slots.map((b) => b.left)),
          top: Math.min(...slots.map((b) => b.top)),
          right: Math.max(...slots.map((b) => b.right)),
          bottom: Math.max(...slots.map((b) => b.bottom)),
        }
        return {
          strip: box(document.querySelector('.terrain-tools__slot--air .terrain-air'), 'strip'),
          hint: box(document.querySelector('.terrain-air__hint'), 'wheel hint'),
          jump: box(document.querySelector('.touchpad__key--jump'), 'JUMP'),
          down: box(document.querySelector('.touchpad__key--down'), 'DOWN'),
          place: box(document.querySelector('.terrain-act--place'), 'PLACE'),
          hotbar,
          others: [
            ...all('.touchpad__key--jump, .touchpad__key--down', 'thumb'),
            ...all('.terrain-tools > .terrain-act--place, .terrain-tools > .terrain-tools__slot--smash, .terrain-tools > .terrain-tools__slot--survey', 'column'),
            ...slots,
            ...all('.terrain-hotbar > .terrain-gravity', 'hotbar'),
            ...all('.terraindock > *', 'row'),
            ...all('.compass-3d', 'compass'),
          ],
          vw: innerWidth,
          vh: innerHeight,
        }
      })
    } finally {
      await ctx.close()
    }
  }

  const meet = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
  const overlaps = (seen: Seen): string[] => {
    const out: string[] = []
    for (const a of [seen.strip, seen.hint]) if (a) for (const b of seen.others) if (meet(a, b)) out.push(`${a.name} on ${b.name}`)
    return out
  }
  const onScreen = (b: Box, seen: Seen): boolean => b.left >= 0 && b.top >= 0 && b.right <= seen.vw && b.bottom <= seen.vh

  /** A finger's screen (a phone, a tablet, a desktop with a touch screen as well): the strip by JUMP and DOWN. */
  const checkThumbs = (seen: Seen): 'row' | 'under' => {
    const { strip, jump, down, place, hotbar } = seen
    expect(strip && jump && down && place).toBeTruthy()
    if (!strip || !jump || !down || !place) throw new Error('missing')
    expect(overlaps(seen)).toEqual([])
    expect(onScreen(strip, seen)).toBe(true)
    // 44px tall, three cells of at least 44px.
    expect(strip.bottom - strip.top).toBeCloseTo(44, 0)
    expect(strip.right - strip.left).toBeGreaterThanOrEqual(132 - 0.5)
    // Its left edge on JUMP's, the column's gap right of PLACE.
    expect(strip.left).toBeCloseTo(jump.left, 0)
    expect(strip.left - place.right).toBeCloseTo(GAP, 0)
    // It shares the hotbar's row whenever the hotbar leaves the gap on its right.
    const fits = jump.left - hotbar.right >= GAP - 0.5
    const where = Math.abs(strip.bottom - hotbar.bottom) < 0.5 ? 'row' : 'under'
    expect(where).toBe(fits ? 'row' : 'under')
    if (where === 'row') {
      expect(strip.left - hotbar.right).toBeGreaterThanOrEqual(GAP - 0.5)
      expect(down.bottom).toBeLessThanOrEqual(strip.top - GAP + 0.5)
    } else {
      // Exactly the gap under DOWN, and at least the gap over the hotbar.
      expect(strip.top - down.bottom).toBeCloseTo(GAP, 0)
      expect(hotbar.top - strip.bottom).toBeGreaterThanOrEqual(GAP - 0.5)
    }
    return where
  }

  const SIZES = [[390, 844], [412, 915], [360, 740], [667, 375], [844, 390], [768, 1024], [928, 969], [1024, 768], [1280, 800], [1920, 1080]] as const
  for (const [w, h] of SIZES) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      for (const gravity of [false, true]) {
        it(`a finger at ${w}x${h}, ${gravity ? 'GRAVITY' : 'DOWN'} shown, the menu ${menu ? 'open' : 'closed'}: by JUMP and DOWN on nothing, the gap kept`, async () => {
          checkThumbs(await look({ width: w, height: h }, 'touch', gravity, menu))
        }, 30_000)
      }
    }
  }

  for (const [w, h] of [[680, 800], [1024, 768], [1280, 500], [1280, 800], [1920, 1080]] as const) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      it(`a desktop with a touch screen at ${w}x${h}, the menu ${menu ? 'open' : 'closed'}: by JUMP and DOWN on nothing, the gap kept`, async () => {
        checkThumbs(await look({ width: w, height: h }, 'desktop-touch', true, menu))
      }, 30_000)
    }
  }

  for (const [w, h] of [[1024, 768], [1280, 800], [1920, 1080]] as const) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      it(`a mouse at ${w}x${h}, the menu ${menu ? 'open' : 'closed'}: beside PLACE's cell, on nothing`, async () => {
        const seen = await look({ width: w, height: h }, 'mouse', false, menu)
        expect(seen.strip).toBeTruthy()
        expect(seen.jump).toBeNull()
        expect(overlaps(seen)).toEqual([])
        expect(onScreen(seen.strip!, seen)).toBe(true)
      }, 30_000)
    }
  }

  it('the owner\'s screen (a tablet about 928x969): on the hotbar\'s row, right of it; a phone upright: the gap under DOWN', async () => {
    expect(checkThumbs(await look({ width: 928, height: 969 }, 'touch', true, false))).toBe('row')
    expect(checkThumbs(await look({ width: 844, height: 390 }, 'touch', false, false))).toBe('row')
    expect(checkThumbs(await look({ width: 412, height: 915 }, 'touch', true, false))).toBe('under')
    expect(checkThumbs(await look({ width: 390, height: 844 }, 'touch', false, false))).toBe('under')
  }, 60_000)

  it('JUMP and DOWN keep v2\'s places wherever DOWN already stands clear (the raise is only for no room and DOWN too low)', async () => {
    // DOWN's bottom edge as v2 draws it with a finger (measured before this change), and so after.
    for (const [w, h, bottom] of [[390, 844, 664], [412, 915, 735], [844, 390, 254], [928, 969, 833], [1280, 800, 664]] as const) {
      const seen = await look({ width: w, height: h }, 'touch', false, false)
      expect(seen.down!.bottom).toBeCloseTo(bottom, 0)
    }
    // 667 wide on its side: no room on the row and DOWN too low to hang the strip under it clear of the hotbar, so JUMP
    // and DOWN rise just enough: the strip the gap over the hotbar, DOWN the gap over the strip.
    const short = await look({ width: 667, height: 375 }, 'touch', false, false)
    expect(short.hotbar.top - short.strip!.bottom).toBeCloseTo(GAP, 0)
    expect(short.strip!.top - short.down!.bottom).toBeCloseTo(GAP, 0)
  }, 60_000)
})
