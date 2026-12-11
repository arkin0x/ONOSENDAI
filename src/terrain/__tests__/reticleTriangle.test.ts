/**
 * reticleTriangle.test.ts - MAIN's centre reticle is the yellow triangle, the mouse's own cursor (owner, 2026-12-10:
 * "ship the yellow triangle as the permanent cursor for the mouse in onosendai, and replace the + reticle with it").
 *
 * In a real page with the app's style sheet and the cursor art (public/cursor/), at a phone's size and pixel ratio and
 * at a desktop's: the triangle's lower point, the hotspot, stands on the middle of the screen where the + crossed, so
 * the aim is unchanged. Measured twice: by the element's box (its hotspot, hooks/virtualCursor.ts CURSOR_HOTSPOT, from
 * its top left) and by the pixels drawn (the lowest yellow pixels of the screenshot, round the middle). A SMASH or
 * SURVEY hold's ring holds the whole triangle with room round it. And it hides while the drawn triangle stands in for
 * a captured mouse over a card (:root[data-vcursor]) and while a mouse MAIN wants is free (:root[data-mouse-free]).
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { CURSOR_HOTSPOT, ON_ATTR } from '../../hooks/virtualCursor'
import { FREE_ATTR } from '../../hooks/useMouseLock'
import { RING_R } from '../holdProgress'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const ART = (name: string): Buffer => readFileSync(fileURLToPath(new URL(`../../../public/cursor/${name}`, import.meta.url)))
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('reticleTriangle: Playwright Chromium is not installed here; the test is skipped')

const PAGE = '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CSS}\nbody{background:#000}</style></head>`
  + '<body><div class="app"><div class="terrainview"><span class="terrain-crosshair" aria-hidden="true"></span>'
  // A SMASH or SURVEY hold's ring round it, as terrain/HoldRing.tsx draws it (its art on a 48-unit square), in blue so
  // no pixel of it reads as the triangle's yellow.
  + '<div class="hold-ring" style="--hold-colour:#08f"><svg class="hold-ring__svg" viewBox="0 0 48 48" width="48" height="48">'
  + `<circle class="hold-ring__track" cx="24" cy="24" r="${RING_R}"></circle></svg>`
  + '<span class="hold-ring__label"><span class="hold-ring__word">SURVEY</span><span class="hold-ring__secs">3s</span></span></div>'
  + '</div></div></body></html>'

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await chromium.launch() }, 60_000)
afterAll(async () => { await browser?.close() })

interface Seen {
  /** Where the hotspot is by the element's box, and the screen's middle, in CSS pixels. */
  hot: { x: number; y: number }
  mid: { x: number; y: number }
  /** The lowest row of yellow pixels drawn and the middle of that row's yellow, in CSS pixels; null when none. */
  tip: { x: number; y: number } | null
  /** The farthest yellow pixel from the middle, and the inner edge of the hold ring's line, in CSS pixels. */
  reach: number
  ringInner: number
  /** The top of the ring's name plate under it, below the middle, in CSS pixels. */
  labelTop: number
  hiddenOnCard: boolean
  hiddenFree: boolean
  pulsedFree: boolean
}

async function look(w: number, h: number, scale: number, touch: boolean): Promise<Seen> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => {
      const url = r.request().url()
      const name = /\/cursor\/(triangle-\d+\.png)$/.exec(url)?.[1]
      if (name) return r.fulfill({ contentType: 'image/png', body: ART(name) })
      return url === 'http://reticle.test/' ? r.fulfill({ contentType: 'text/html', body: PAGE }) : r.abort()
    })
    await tab.goto('http://reticle.test/', { waitUntil: 'load' })
    // Let the background image arrive and draw.
    await tab.waitForTimeout(200)
    const box = await tab.evaluate((spot) => {
      const r = document.querySelector('.terrain-crosshair')!.getBoundingClientRect()
      return { hot: { x: r.left + spot.x, y: r.top + spot.y }, mid: { x: innerWidth / 2, y: innerHeight / 2 } }
    }, CURSOR_HOTSPOT)
    // The pixels round the middle, read back through a canvas in the page.
    const half = 60
    const shot = await tab.screenshot({ clip: { x: box.mid.x - half, y: box.mid.y - half, width: 2 * half, height: 2 * half } })
    const drawn = await tab.evaluate(async ({ b64, half, scale }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      // Yellow over black: red and green up together, blue down.
      const yellow = (x: number, y: number): boolean => { const i = (y * c.width + x) * 4; return d[i] > 60 && d[i + 1] > 60 && d[i + 2] < d[i] / 2 }
      let tip: { x: number; y: number } | null = null
      let reach = 0
      for (let y = c.height - 1; y >= 0; y--) {
        const xs: number[] = []
        for (let x = 0; x < c.width; x++) if (yellow(x, y)) {
          xs.push(x)
          reach = Math.max(reach, Math.hypot((x + 0.5) / scale - half, (y + 0.5) / scale - half))
        }
        if (xs.length && !tip) tip = { x: (xs[0] + xs[xs.length - 1] + 1) / 2 / scale - half, y: (y + 1) / scale - half }
      }
      return { tip, reach }
    }, { b64: shot.toString('base64'), half, scale })
    const ring = await tab.evaluate(() => {
      const circle = document.querySelector('.hold-ring__track')!
      const r = circle.getBoundingClientRect()
      const svg = document.querySelector('.hold-ring__svg')!.getBoundingClientRect()
      // Its line's width in the art's units (computed as calc(1.091px)), scaled to the page.
      const line = Number(/[\d.]+/.exec(getComputedStyle(circle).strokeWidth)?.[0] ?? NaN) * (svg.width / 48)
      const label = document.querySelector('.hold-ring__label')!.getBoundingClientRect()
      return { inner: r.width / 2 - line / 2, labelTop: label.top - innerHeight / 2 }
    })
    const tip = drawn.tip
    const hiddenUnder = (attr: string): Promise<boolean> => tab.evaluate((attr) => {
      document.documentElement.setAttribute(attr, '')
      const hidden = getComputedStyle(document.querySelector('.terrain-crosshair')!).visibility === 'hidden'
      document.documentElement.removeAttribute(attr)
      return hidden
    }, attr)
    const hiddenOnCard = await hiddenUnder(ON_ATTR)
    const hiddenFree = await hiddenUnder(FREE_ATTR)
    // The tutorial pulsing it (the MINE step) keeps it shown while the mouse is free.
    const pulsedFree = await tab.evaluate((attr) => {
      const r = document.querySelector('.terrain-crosshair')!
      r.classList.add('demo-pulse')
      document.documentElement.setAttribute(attr, '')
      const shown = getComputedStyle(r).visibility === 'visible'
      document.documentElement.removeAttribute(attr)
      r.classList.remove('demo-pulse')
      return shown
    }, FREE_ATTR)
    return { ...box, tip: tip ? { x: box.mid.x + tip.x, y: box.mid.y + tip.y } : null, reach: drawn.reach, ringInner: ring.inner, labelTop: ring.labelTop, hiddenOnCard, hiddenFree, pulsedFree }
  } finally {
    await ctx.close()
  }
}

describe.skipIf(!HAVE_CHROMIUM)('the centre reticle is the yellow triangle, its point on the aim (owner, 2026-12-10)', () => {
  for (const [name, w, h, scale, touch] of [['phone 390x844', 390, 844, 3, true], ['desktop 1440x900', 1440, 900, 1, false]] as const) {
    it(`${name}: the hotspot is the screen's middle, by its box and by the pixels drawn; inside a hold's ring; hidden while the drawn triangle shows or the mouse is free`, async () => {
      const seen = await look(w, h, scale, touch)
      expect(seen.hot.x).toBeCloseTo(seen.mid.x, 5)
      expect(seen.hot.y).toBeCloseTo(seen.mid.y, 5)
      expect(seen.tip).not.toBeNull()
      // The art's point ends a hair under its hotspot (29.86 of 32, scripts/cursor-art.mjs): within a pixel.
      expect(Math.abs(seen.tip!.x - seen.mid.x)).toBeLessThanOrEqual(1)
      expect(seen.tip!.y - seen.mid.y).toBeGreaterThanOrEqual(-0.5)
      expect(seen.tip!.y - seen.mid.y).toBeLessThanOrEqual(1.5)
      expect(seen.hiddenOnCard).toBe(true)
      // Free in MAIN with a mouse (Esc): hidden, the real cursor the only triangle.
      expect(seen.hiddenFree).toBe(true)
      expect(seen.pulsedFree).toBe(true)
      // A hold's ring holds the whole triangle with room round it (4 px at least), and its plate starts under the ring.
      expect(seen.reach + 4).toBeLessThanOrEqual(seen.ringInner)
      expect(seen.labelTop).toBeGreaterThan(seen.ringInner)
    }, 60_000)
  }
})
