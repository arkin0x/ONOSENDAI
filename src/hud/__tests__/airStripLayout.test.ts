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
import { layoutBrowser } from '../../test/layoutBrowser'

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
interface Seen { strip: Box; jump: Box | null; down: Box | null; hotbar: Box; tools: Box[]; others: Box[] }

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
    tools: all('.terrain-act--smash, .terrain-act--survey, .terrain-act--place', 'SMASH, SURVEY or PLACE'),
    others: [...all('.touchpad__key--jump, .touchpad__key--down', 'JUMP or DOWN'), ...slots, ...all('.terraindock > *', 'the bottom row')],
  }
}

const meet = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
const at = (b: Box | null): number[] => (b ? [b.left, b.top, b.right, b.bottom].map(Math.round) : [])

/** v2's own JUMP, DOWN and strip (left, top, right, bottom), measured on origin/v2 before this change. */
const V2: Record<string, { jump: number[]; down: number[]; strip?: number[] }> = {
  '412x915': { jump: [276, 655, 340, 719], down: [346, 683, 398, 735], strip: [271, 764, 403, 808] },
  '360x800': { jump: [224, 542, 288, 606], down: [294, 570, 346, 622], strip: [219, 649, 351, 693] },
  '928x969': { jump: [792, 753, 856, 817], down: [862, 781, 914, 833] },
  '1280x800': { jump: [1142, 584, 1206, 648], down: [1212, 612, 1264, 664] },
  '844x390': { jump: [708, 174, 772, 238], down: [778, 202, 830, 254] },
}

describe.skipIf(!HAVE_CHROMIUM)('the ghost block\'s distance in MAIN, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await layoutBrowser() }, 30_000)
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

  for (const [w, h] of [[412, 915], [360, 800], [928, 969], [1280, 800], [844, 390]] as const) {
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

  it('every point of its box is its own, the cut corners too, the distance at least 44px wide; hidden, it takes none, and JUMP and DOWN\'s box keeps the rest of its own', async () => {
    for (const [w, h] of [[412, 915], [390, 844], [360, 740], [844, 390], [928, 969]] as const) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })
      try {
        const p = await ctx.newPage()
        await p.route('**/*', (r) => r.abort())
        await p.setContent(page(true, false))
        const seen = await p.evaluate(() => {
          const strip = document.querySelector('.terrain-air')!.getBoundingClientRect()
          const own = (): number[] => {
            let mine = 0, all = 0
            for (let y = strip.top + 0.5; y < strip.bottom; y += 4) for (let x = strip.left + 0.5; x < strip.right; x += 4) { all++; if (document.elementFromPoint(x, y)?.closest('.terrain-tools__slot--air')) mine++ }
            return [mine, all]
          }
          const jump = document.querySelector('.touchpad__key--jump')!.getBoundingClientRect(), down = document.querySelector('.touchpad__key--down')!.getBoundingClientRect()
          const on = (b: DOMRect): string => document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('button')?.className ?? ''
          const near = (): string => document.elementFromPoint(down.right - 2, jump.top + 2)?.className ?? ''
          const shown = own(), keys = [on(jump), on(down)], miss = near()
          const cells = Array.from(document.querySelectorAll('.terrain-air > button')).map((b) => b.getBoundingClientRect()).map((b) => [b.width, b.height])
          document.querySelector('.terrain-tools__slot--air')!.classList.add('is-off')
          return { shown, keys, miss, cells, hidden: own()[0], keysOff: [on(jump), on(down)] }
        })
        expect(seen.shown[0], `${w}x${h}`).toBe(seen.shown[1])
        expect(seen.hidden, `${w}x${h}`).toBe(0)
        for (const [cw, ch] of seen.cells) { expect(cw, `${w}x${h}`).toBeGreaterThanOrEqual(43.9); expect(ch, `${w}x${h}`).toBeGreaterThanOrEqual(43.9) }
        for (const k of [seen.keys, seen.keysOff]) { expect(k[0]).toContain('--jump'); expect(k[1]).toContain('--down') }
        expect(seen.miss, `${w}x${h}`).toBe('walkside')
      } finally {
        await ctx.close()
      }
    }
  }, 60_000)

  it('JUMP and DOWN\'s box takes every touch in it that no key does and that is not on the distance: between DOWN and the distance, beside it, and under DOWN where the distance is on the hotbar\'s row', async () => {
    for (const [w, h] of [[412, 915], [390, 844], [360, 740], [844, 390], [820, 1180], [928, 969]] as const) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })
      try {
        const p = await ctx.newPage()
        await p.route('**/*', (r) => r.abort())
        await p.setContent(page(true, false))
        const seen = await p.evaluate(() => {
          const box = document.querySelector('.walkside')!.getBoundingClientRect(), strip = document.querySelector('.terrain-air')!.getBoundingClientRect(), down = document.querySelector('.touchpad__key--down')!.getBoundingClientRect()
          const whose = (x: number, y: number): string => {
            const e = document.elementFromPoint(x, y)
            return e?.closest('.terrain-tools__slot--air') ? 'air' : e?.closest('.touchpad__key') ? 'key' : e?.closest('.walkside') ? 'box' : 'through'
          }
          let through = 0, all = 0
          for (let y = box.top + 0.5; y < box.bottom; y++) for (let x = box.left + 0.5; x < box.right; x++) {
            all++
            const on = x >= strip.left && x <= strip.right && y >= strip.top && y <= strip.bottom, got = whose(x, y)
            if (on ? got !== 'air' : got === 'air' || got === 'through') through++
          }
          const foot = Math.min(box.bottom, Math.max(strip.top, down.bottom))
          return { all, through, under: [0.1, 0.5, 0.9].map((k) => whose(down.left + down.width / 2, down.bottom + (foot - down.bottom) * k)), gap: foot - down.bottom, on: whose(strip.left + strip.width / 2, strip.top + 1) }
        })
        expect(seen.all, `${w}x${h}`).toBeGreaterThan(10_000)
        expect(seen.through, `${w}x${h}`).toBe(0)
        expect(seen.gap, `${w}x${h}`).toBeGreaterThan(5)
        expect(seen.under, `${w}x${h}`).toEqual(['box', 'box', 'box'])
        expect(seen.on, `${w}x${h}`).toBe('air')
      } finally {
        await ctx.close()
      }
    }
  }, 60_000)

  it('with No HUD on, where the distance is not there, JUMP and DOWN\'s box takes every touch in it', async () => {
    for (const [w, h] of [[412, 915], [390, 844], [360, 740], [844, 390], [820, 1180]] as const) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })
      try {
        const p = await ctx.newPage()
        await p.route('**/*', (r) => r.abort())
        // The controls' box as the app has it (App.tsx .hudpad).
        await p.setContent(page(true, false).replace('<div class="app">', '<div class="app app--nohud">').replace('<div><div class="walkside">', '<div class="hudpad"><div class="walkside">'))
        const seen = await p.evaluate(() => {
          const box = document.querySelector('.walkside')!.getBoundingClientRect()
          let mine = 0, all = 0
          for (let y = box.top + 0.5; y < box.bottom; y += 2) for (let x = box.left + 0.5; x < box.right; x += 2) { all++; if (document.elementFromPoint(x, y)?.closest('.walkside')) mine++ }
          return { mine, all, air: document.querySelector('.terrain-air')!.getClientRects().length }
        })
        expect(seen.all, `${w}x${h}`).toBeGreaterThan(2_000)
        expect(seen.mine, `${w}x${h}`).toBe(seen.all)
        expect(seen.air, `${w}x${h}`).toBe(0)
      } finally {
        await ctx.close()
      }
    }
  }, 60_000)

  it('where it goes: on the row on the owner\'s tablet (928x969), a desktop-sized touch screen and a phone on its side; under DOWN on narrow phones', async () => {
    for (const [w, h, row] of [[928, 969, true], [1280, 800, true], [844, 390, true], [412, 915, false], [360, 800, false]] as const) {
      const seen = await look(w, h, true)
      expect(Math.abs(seen.strip.bottom - seen.hotbar.bottom) < 0.5, `${w}x${h}`).toBe(row)
    }
  }, 60_000)

  // The stand-in columns (page() above): the right one reaches 316px over the scene, its inner edge 316px from the
  // screen's right; the cluster keeps 16px inside it.
  const COVER_R = 316

  it('the menu\'s columns open on a 1280x800 touch screen: the whole cluster slides inboard clear of the right column; no room on the row, so the strip goes under JUMP and DOWN, which rise for it', async () => {
    const seen = await look(1280, 800, true, true)
    const shut = await look(1280, 800, true, false)
    const edge = 1280 - COVER_R
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
    // SMASH, SURVEY, PLACE, JUMP and DOWN 16px inside the column, by the same slide; the strip, centred under JUMP and
    // DOWN and 132px wide (a few px past their edges, as on a phone), still a gap short of it.
    for (const b of [...seen.tools, seen.jump!, seen.down!]) expect(b.right, b.name).toBeLessThanOrEqual(edge - 16 + 0.5)
    expect(seen.strip.right).toBeLessThanOrEqual(edge - 8)
    expect(seen.down!.right).toBeCloseTo(shut.down!.right - COVER_R, 0)
    expect(seen.tools[0].right).toBeCloseTo(shut.tools[0].right - COVER_R, 0)
    // The strip under JUMP and DOWN, as on a phone held upright, and they rise just enough for it.
    expect(seen.strip.bottom).toBeLessThan(seen.hotbar.top)
    expect(seen.strip.top).toBeGreaterThanOrEqual(Math.max(seen.jump!.bottom, seen.down!.bottom) - 0.5)
    expect(seen.jump!.top).toBeLessThan(shut.jump!.top)
    expect((seen.strip.left + seen.strip.right) / 2).toBeCloseTo((seen.jump!.left + seen.down!.right) / 2, 0)
  }, 30_000)

  it('the menu\'s columns open on a 1920x1080 touch screen: the cluster slides inboard as one group, the strip still on the hotbar\'s row, nothing rises', async () => {
    const seen = await look(1920, 1080, true, true)
    const shut = await look(1920, 1080, true, false)
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
    for (const b of [...seen.tools, seen.jump!, seen.down!, seen.strip]) expect(b.right, b.name).toBeLessThanOrEqual(1920 - COVER_R - 16 + 0.5)
    for (const [a, b] of [[seen.down!, shut.down!], [seen.strip, shut.strip], [seen.tools[0], shut.tools[0]]]) expect(a.right).toBeCloseTo(b.right - COVER_R, 0)
    expect(seen.strip.bottom).toBeCloseTo(seen.hotbar.bottom, 0)
    expect(seen.jump!.top).toBeCloseTo(shut.jump!.top, 0)
  }, 30_000)

  it('a mouse at 1280x800: the distance beside PLACE\'s cell as on v2, on nothing', async () => {
    const seen = await look(1280, 800, false)
    expect(seen.jump).toBeNull()
    expect(seen.others.filter((b) => meet(seen.strip, b)).map((b) => b.name)).toEqual([])
  }, 30_000)
})
