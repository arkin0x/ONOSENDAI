/**
 * desktopTouchLayout.test.ts - MAIN's bottom on a desktop with a touch screen as well (terrain/TerrainDock.tsx
 * touchCapable: the thumb buttons stay), measured in a real browser: JUMP, DOWN and the stick's W A S D never stand on
 * the hotbar's slots or the right thumb's column (SMASH, SURVEY, PLACE, the ghost block's distance), and the column never
 * stands on the hotbar, at 680 to 1920 wide (and a window 500px tall) with the menu's columns closed and open (owner, 2026-12-03: JUMP and DOWN
 * over the hotbar's slots at 1280 wide, the menu open). Phones keep their layout, checked the same way.
 *
 * MAIN's bottom is drawn as the app draws it (the classes TerrainView, Hotbar, AirStepper, TouchControls and
 * TerrainDock render), with the app's own stylesheet, in headless Chromium (playwright). The menu's columns are stood
 * in for by what the app sets while they are open: a .hud__col in the page and --hud-cover-l / --hud-cover-r on the
 * root (hooks/useMenuInset.ts), with the key line's height (--terrain-keys-h) as TerrainDock measures it. Nothing is
 * fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('desktopTouchLayout: Playwright Chromium is not installed here; the layout test is skipped')

const slot = (n: number, cls = ''): string => `<button class="terrain-slot${cls}"><span class="terrain-slot__num">${n}</span><span class="terrain-slot__count"></span></button>`

/** MAIN's bottom: the hotbar, the right thumb's column (the distance shown), the walk pad, JUMP and DOWN, the bottom row. */
function page(touch: boolean, menu: boolean, pulse = false): string {
  const slots = [slot(1, ' terrain-slot--compiler'), slot(2, ' is-on'), ...[3, 4, 5, 6, 7, 8, 9].map((n) => slot(n))].join('')
  const root = menu ? '--hud-cover-l: 336px; --hud-cover-r: 316px; --terrain-keys-h: 33px;' : '--terrain-keys-h: 14px;'
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head><body>`
    + '<div class="app">'
    + (menu ? '<div class="hud hud--menu" style="display:none"><div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div></div>' : '')
    + '<div class="terrainview">'
    + `<div class="terrain-hotbar">${slots}<button type="button" class="terrain-gravity chamfered">GRAVITY<kbd class="terrain-key">Z</kbd></button></div>`
    + '<div class="terrain-tools">'
    + '<button class="terrain-act terrain-act--place">PLACE<kbd class="terrain-key">E</kbd></button>'
    + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash is-bare">SMASH<kbd class="terrain-key">F</kbd><span class="terrain-act__bar"></span></button></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--air"><span class="terrain-air"><button class="terrain-air__btn"></button><button class="terrain-air__value">3</button><button class="terrain-air__btn"></button></span><span class="terrain-air__hint">WHEEL</span></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">SURVEY<kbd class="terrain-key">G</kbd><span class="terrain-act__bar"></span></button></span>'
    + '</div>'
    + `<div class="terraindock${touch ? ' terraindock--touch' : ''}"></div>`
    + '</div>'
    + '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="walkstick-home walkstick-home--keys is-terrain"><span class="walkstick-home__caps"><span class="walkstick-home__cap walkstick-home__cap--w">W</span><span class="walkstick-home__cap walkstick-home__cap--a">A</span><span class="walkstick-home__cap walkstick-home__cap--s">S</span><span class="walkstick-home__cap walkstick-home__cap--d">D</span></span><span class="walkstick-home__word">MOVE</span></div></span></div></div>'
    // HOSAKA's mark while a job computes (hud/HosakaPulse.tsx), when asked for.
    + (pulse ? '<img class="hosaka-pulse" alt="HOSAKA job in progress" width="308" height="334">' : '')
    + '<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span><span class="touchpad__keyhint">SPACE</span></button><button class="touchpad__key touchpad__key--down"><span class="touchpad__sub">DOWN</span><span class="touchpad__keyhint">C</span></button></div></div>'
    + '</div></body></html>'
}

interface Seen { thumbs: number; overlaps: string[]; mark: { shown: boolean; onScreen: boolean; meets: string[] } | null }

describe.skipIf(!HAVE_CHROMIUM)('MAIN\'s bottom on a desktop with a touch screen, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const look = async (viewport: { width: number; height: number }, touch: boolean, menu: boolean, phone = false, pulse = false): Promise<Seen> => {
    const ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone })
    try {
      const p = await ctx.newPage()
      await p.route('**/*', (r) => r.abort())
      await p.setContent(page(touch, menu, pulse))
      return await p.evaluate(() => {
        const shown = (e: Element): boolean => {
          const s = getComputedStyle(e)
          const b = e.getBoundingClientRect()
          return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0
        }
        const boxes = (sel: string, name: string) => Array.from(document.querySelectorAll(sel)).filter(shown).map((e) => ({ name: `${name} ${String(e.className).split(' ').slice(0, 2).join('.')}`, r: e.getBoundingClientRect() }))
        const thumbs = [...boxes('.walkside .touchpad__key', 'thumb'), ...boxes('.walkstick-home', 'stick')]
        const tools = boxes('.terrain-tools > *', 'tools')
        const bar = boxes('.terrain-hotbar > *', 'hotbar')
        const meet = (a: DOMRect, b: DOMRect): boolean => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
        const overlaps: string[] = []
        for (const a of thumbs) for (const b of [...bar, ...tools]) if (meet(a.r, b.r)) overlaps.push(`${a.name} on ${b.name}`)
        for (const a of tools) for (const b of bar) if (meet(a.r, b.r)) overlaps.push(`${a.name} on ${b.name}`)
        const markEl = document.querySelector('.hosaka-pulse')
        const mark = markEl ? (() => {
          const r = markEl.getBoundingClientRect()
          const all = [...thumbs, ...tools, ...bar]
          return { shown: shown(markEl), onScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, meets: all.filter((x) => meet(r, x.r)).map((x) => x.name) }
        })() : null
        return { thumbs: thumbs.length, overlaps, mark }
      })
    } finally {
      await ctx.close()
    }
  }

  // A small desktop window too: under 700px wide, and under 521px tall.
  for (const [w, h] of [[680, 800], [1280, 500], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]] as const) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      it(`${w}x${h}, the menu ${menu ? 'open' : 'closed'}: JUMP, DOWN and the stick on nothing; the column off the hotbar`, async () => {
        const seen = await look({ width: w, height: h }, true, menu)
        expect(seen.thumbs).toBe(3)
        expect(seen.overlaps).toEqual([])
      }, 30_000)
    }
  }

  it('a desktop with a mouse only: no thumb buttons at all (the key line instead)', async () => {
    const seen = await look({ width: 1280, height: 800 }, false, true)
    expect(seen.thumbs).toBe(0)
    expect(seen.overlaps).toEqual([])
  }, 30_000)

  // HOSAKA's mark in MAIN (review of #1132: 21px over slots 1 and 2 at 412 and 360 wide, where it stood over the menu
  // button): over the hotbar's left end, clear of the bar, the right thumb's column, JUMP, DOWN and the stick.
  for (const [w, h, phone] of [[360, 800, true], [412, 915, true], [840, 1000, true], [844, 390, true], [1000, 800, false], [1280, 800, false]] as const) {
    it(`MAIN at ${w}x${h}${phone ? ', a finger' : ', a mouse'}: the HOSAKA mark on screen and on nothing`, async () => {
      const seen = await look({ width: w, height: h }, phone, false, phone, true)
      expect(seen.mark?.shown).toBe(true)
      expect(seen.mark?.onScreen).toBe(true)
      expect(seen.mark?.meets).toEqual([])
    }, 30_000)
  }

  for (const [w, h] of [[360, 740], [412, 915], [844, 390]] as const) {
    it(`a phone at ${w}x${h} keeps its layout: nothing on anything`, async () => {
      const seen = await look({ width: w, height: h }, true, false, true)
      expect(seen.thumbs).toBeGreaterThan(0)
      expect(seen.overlaps).toEqual([])
    }, 30_000)
  }
})
