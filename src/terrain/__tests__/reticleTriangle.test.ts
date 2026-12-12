/**
 * reticleTriangle.test.ts - MAIN's centre reticle is the mouse's triangle (owner, 2026-12-10: "replace the + reticle with
 * it"), drawn as the colour inversion of what is behind it (owner, 2026-12-11: "let's make the reticle a color inversion
 * of what is behind it rather than yellow").
 *
 * In a real page with the app's style sheet and the cursor art (public/cursor/), laid out as the app is (the scene's
 * WebGL canvas, then the reticle beside MAIN's box, not in it), at a phone's size and pixel ratio and at a desktop's:
 * - the triangle's own centre (RETICLE_CENTRE) stands exactly on the middle of the screen, the aim, by the element's box
 *   and by the pixels drawn (their centroid, within half a pixel), at 1x, 2x and 3x (owner, 2026-12-11: "i want the new
 *   reticle to be exactly centered"); centred in a hold's ring;
 * - it stands out from the scene behind it whatever its colour (owner, 2026-12-11: "boost contrast regardless of the
 *   underlying color"): pure white over dark space and over Driftsilt, pure black over a bright block, either over a
 *   mid grey with its hairline of the other (the WebGL canvas cleared to each in turn): backdrop-filter really reads
 *   the scene's canvas; no yellow anywhere;
 * - a SMASH or SURVEY hold's ring holds the whole triangle with room round it;
 * - it hides while the drawn triangle stands in for a captured mouse over a card (:root[data-vcursor]), under the open
 *   bag and the phone's open menu, and while the mouse is free (:root[data-mouse-free]), the tutorial's pulse too unless
 *   it is kept (PULSE_SHOWS_WHEN_FREE), save while it lets go;
 * - the handoff's motion (hooks/cursorHandoff.ts): the attribute gives the reticle's layers their animation, length and
 *   delay; reduced motion gives none; the real cursor is none for a free's handoff.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { ON_ATTR, RETICLE_CENTRE } from '../../hooks/virtualCursor'
import { FREE_ATTR } from '../../hooks/useMouseLock'
import { HANDOFF_ATTR, MOTION_ATTR } from '../../hooks/cursorHandoff'
import { THRESHOLD_CLASS } from '../../lib/reticleEngine'
import { RING_R } from '../holdProgress'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const ART = (name: string): Buffer => readFileSync(fileURLToPath(new URL(`../../../public/cursor/${name}`, import.meta.url)))
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('reticleTriangle: Playwright Chromium is not installed here; the test is skipped')

/** The scene's canvas, cleared to a colour (0 to 1 each) by `paint` in the page. */
const PAGE = '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CSS}\nbody{background:#000}</style></head>`
  + '<body><div class="app"><div class="scene-view" style="position:relative;width:100%;height:100%;overflow:hidden">'
  + '<canvas data-scene="main" style="display:block;width:100%;height:100%"></canvas></div>'
  + '<span class="terrain-crosshair" aria-hidden="true"></span><span class="terrain-crosshair-ring" aria-hidden="true"></span>'
  + '<div class="terrainview">'
  // A SMASH or SURVEY hold's ring round it, as terrain/HoldRing.tsx draws it (its art on a 48-unit square), in blue so
  // no pixel of it reads as the triangle's.
  + '<div class="hold-ring" style="--hold-colour:#08f"><svg class="hold-ring__svg" viewBox="0 0 48 48" width="48" height="48">'
  + `<circle class="hold-ring__track" cx="24" cy="24" r="${RING_R}"></circle></svg>`
  + '<span class="hold-ring__label"><span class="hold-ring__word">SURVEY</span><span class="hold-ring__secs">3s</span></span></div>'
  + '</div></div><script>'
  + 'window.paint=function(r,g,b){var c=document.querySelector("canvas");c.width=c.clientWidth*devicePixelRatio;c.height=c.clientHeight*devicePixelRatio;'
  + 'var gl=c.getContext("webgl",{preserveDrawingBuffer:true});gl.clearColor(r,g,b,1);gl.clear(gl.COLOR_BUFFER_BIT)};paint(0,0,0)'
  + '</script></body></html>'

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }) }, 60_000)
afterAll(async () => { await browser?.close() })

/** What the triangle drew over one colour of scene. */
interface Drawn {
  /** The centroid of the triangle's pixels (each weighted by how far it is from the scene's colour), in CSS pixels from the middle; null when none. */
  centre: { x: number; y: number } | null
  /** The farthest of its pixels from the middle, in CSS pixels. */
  reach: number
  /** How many of its pixels, and their mean brightness (0 to 255). */
  count: number
  mean: number
  /** Whether any pixel near the middle is yellow (red and green high, blue low). */
  yellow: boolean
  /** The share of its pixels that are near pure black or pure white (their mean under 40 or over 215). */
  pure: number
}

interface Seen {
  /** Where the reticle's centre is by the element's box, and the screen's middle, in CSS pixels. */
  hot: { x: number; y: number }
  mid: { x: number; y: number }
  /** Over dark space (black) and over a bright block (a light grey-yellow). */
  dark: Drawn
  light: Drawn
  /** Over Driftsilt's face (#946100) and a mid grey (#808080): colours an inversion turned grey. */
  driftsilt: Drawn
  midGrey: Drawn
  /** The inner edge of the hold ring's line, in CSS pixels. */
  ringInner: number
  /** The top of the ring's name plate under it, below the middle, in CSS pixels. */
  labelTop: number
  /** The box's mix-blend-mode, and the triangle layer's backdrop-filter. */
  blend: string
  backdrop: string
  hiddenOnCard: boolean
  hiddenFree: boolean
  pulsedFree: boolean
  /** The same with the pulse kept while free (PULSE_SHOWS_WHEN_FREE, FREE_ATTR="keep-pulse"): the reticle, and its ring. */
  pulsedKept: boolean
  ringFree: boolean
  ringKept: boolean
  /** The pulse's ring with the mouse captured (as ever). */
  ringCaptured: boolean
  /** Whether the kept pulse ever shows over the drawn triangle, the bag or the phone's menu (never). */
  keptOverHides: boolean
  /** Under the open bag (.terrainview.is-bag), and under the phone's open menu (.is-covered). */
  hiddenBag: boolean
  hiddenCovered: boolean
  /** The box's top left corner, in CSS pixels: whole pixels, so the mask is never resampled. */
  corner: { x: number; y: number }
  /** Free and letting go (the handoff): still drawn, fading. */
  releasingFree: boolean
  /** The animation each handoff value gives, as name, length and delay; and under reduced motion. */
  motion: Record<string, string>
  reducedMotion: string
  /** The real cursor over the page during a free's handoff (none), and outside one. */
  handoffCursor: string
  cursor: string
}

/** A pixel of the triangle: far from the scene's own colour, and not the hold ring's blue. */
async function drawnOver(tab: Page, mid: { x: number; y: number }, scale: number, bg: [number, number, number]): Promise<Drawn> {
  await tab.evaluate(([r, g, b]) => (window as unknown as { paint: (r: number, g: number, b: number) => void }).paint(r, g, b), bg)
  await tab.waitForTimeout(100)
  const half = 60
  const shot = await tab.screenshot({ clip: { x: mid.x - half, y: mid.y - half, width: 2 * half, height: 2 * half } })
  return tab.evaluate(async ({ b64, half, scale, bg }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    const base = bg.map((v) => v * 255)
    const blue = (i: number): boolean => d[i + 2] > 150 && d[i] < 80
    // Only round the middle, clear of the hold ring's line and its name plate (more than 40 px out).
    const near = (x: number, y: number): boolean => Math.abs((x + 0.5) / scale - half) < 30 && Math.abs((y + 0.5) / scale - half) < 30
    const mine = (x: number, y: number): boolean => {
      const i = (y * c.width + x) * 4
      if (blue(i) || !near(x, y)) return false
      return Math.abs(d[i] - base[0]) + Math.abs(d[i + 1] - base[1]) + Math.abs(d[i + 2] - base[2]) > 300
    }
    let wx = 0
    let wy = 0
    let wsum = 0
    let reach = 0
    let count = 0
    let sum = 0
    let yellow = false
    let pure = 0
    // How far a pixel is from the scene's colour, 0 to 1: the triangle's coverage of it, its edges' part included.
    const cover = (i: number): number => Math.min(1, (Math.abs(d[i] - base[0]) + Math.abs(d[i + 1] - base[1]) + Math.abs(d[i + 2] - base[2])) / (3 * 0.85 * 255))
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4
        if (d[i] > 150 && d[i + 1] > 150 && d[i + 2] < 90) yellow = true
        if (near(x, y) && !blue(i)) { const k = cover(i); wx += k * ((x + 0.5) / scale - half); wy += k * ((y + 0.5) / scale - half); wsum += k }
        if (!mine(x, y)) continue
        count++
        const v = (d[i] + d[i + 1] + d[i + 2]) / 3
        sum += v
        if (v < 40 || v > 215) pure++
        reach = Math.max(reach, Math.hypot((x + 0.5) / scale - half, (y + 0.5) / scale - half))
      }
    }
    return { centre: wsum > 0 ? { x: wx / wsum, y: wy / wsum } : null, reach, count, mean: count ? sum / count : NaN, yellow, pure: count ? pure / count : 0 }
  }, { b64: shot.toString('base64'), half, scale, bg })
}

async function look(w: number, h: number, scale: number, touch: boolean, threshold: boolean): Promise<Seen> {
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
    // The engine's class, as lib/reticleEngine.ts sets it at boot (Blink), or none (WebKit, and anything unproven).
    if (threshold) await tab.evaluate((c) => document.documentElement.classList.add(c), THRESHOLD_CLASS)
    // Let the mask image arrive and draw.
    await tab.waitForTimeout(200)
    const box = await tab.evaluate((spot) => {
      const r = document.querySelector('.terrain-crosshair')!.getBoundingClientRect()
      return { hot: { x: r.left + spot.x, y: r.top + spot.y }, mid: { x: innerWidth / 2, y: innerHeight / 2 }, corner: { x: r.left, y: r.top } }
    }, RETICLE_CENTRE)
    const dark = await drawnOver(tab, box.mid, scale, [0, 0, 0])
    const light = await drawnOver(tab, box.mid, scale, [0.92, 0.9, 0.82])
    const driftsilt = await drawnOver(tab, box.mid, scale, [0x94 / 255, 0x61 / 255, 0])
    const midGrey = await drawnOver(tab, box.mid, scale, [0.5, 0.5, 0.5])
    await tab.evaluate(() => (window as unknown as { paint: (r: number, g: number, b: number) => void }).paint(0, 0, 0))
    const ring = await tab.evaluate(() => {
      const circle = document.querySelector('.hold-ring__track')!
      const r = circle.getBoundingClientRect()
      const svg = document.querySelector('.hold-ring__svg')!.getBoundingClientRect()
      // Its line's width in the art's units (computed as calc(1.091px)), scaled to the page.
      const line = Number(/[\d.]+/.exec(getComputedStyle(circle).strokeWidth)?.[0] ?? NaN) * (svg.width / 48)
      const label = document.querySelector('.hold-ring__label')!.getBoundingClientRect()
      return { inner: r.width / 2 - line / 2, labelTop: label.top - innerHeight / 2 }
    })
    const blend = await tab.evaluate(() => getComputedStyle(document.querySelector('.terrain-crosshair')!).mixBlendMode)
    const backdrop = await tab.evaluate(() => getComputedStyle(document.querySelector('.terrain-crosshair')!, '::after').backdropFilter)
    const shownWith = (attrs: Record<string, string>, pulse = false, { ring = false, bag = false, covered = false } = {}): Promise<boolean> => tab.evaluate(({ attrs, pulse, ring, bag, covered }) => {
      const root = document.documentElement
      const r = document.querySelector('.terrain-crosshair')!
      const box = document.querySelector('.terrainview')!
      for (const [k, v] of Object.entries(attrs)) root.setAttribute(k, v)
      if (pulse) r.classList.add('demo-pulse')
      if (bag) box.classList.add('is-bag')
      if (covered) r.classList.add('is-covered')
      const shown = getComputedStyle(ring ? document.querySelector('.terrain-crosshair-ring')! : r).visibility === 'visible'
      for (const k of Object.keys(attrs)) root.removeAttribute(k)
      r.classList.remove('demo-pulse', 'is-covered')
      box.classList.remove('is-bag')
      return shown
    }, { attrs, pulse, ring, bag, covered })
    const hiddenOnCard = !(await shownWith({ [ON_ATTR]: '' }))
    const hiddenFree = !(await shownWith({ [FREE_ATTR]: '' }))
    // The tutorial pulsing it (the MINE step): free, it hides too (the yellow cursor the only triangle), ring and all,
    // unless the pulse is kept (PULSE_SHOWS_WHEN_FREE).
    const pulsedFree = await shownWith({ [FREE_ATTR]: '' }, true)
    const pulsedKept = await shownWith({ [FREE_ATTR]: 'keep-pulse' }, true)
    const ringFree = await shownWith({ [FREE_ATTR]: '' }, true, { ring: true })
    const ringKept = await shownWith({ [FREE_ATTR]: 'keep-pulse' }, true, { ring: true })
    const ringCaptured = await shownWith({}, true, { ring: true })
    // Kept, it never beats the drawn triangle, the bag or the phone's open menu.
    const keptOverHides = (await shownWith({ [FREE_ATTR]: 'keep-pulse', [ON_ATTR]: '' }, true))
      || (await shownWith({ [FREE_ATTR]: 'keep-pulse' }, true, { bag: true }))
      || (await shownWith({ [FREE_ATTR]: 'keep-pulse' }, true, { covered: true }))
    const hiddenBag = !(await shownWith({}, false, { bag: true }))
    const hiddenCovered = !(await shownWith({}, false, { covered: true }))
    const releasingFree = await shownWith({ [FREE_ATTR]: '', [MOTION_ATTR]: 'release-scale' })
    const animation = (value: string): Promise<string> => tab.evaluate(({ attr, value }) => {
      const root = document.documentElement
      const r = document.querySelector<HTMLElement>('.terrain-crosshair')!
      // Set on the reticle, as hooks/cursorHandoff.ts sets them; both layers move alike.
      r.style.setProperty('--reticle-ms', '130ms')
      r.style.setProperty('--reticle-delay', '60ms')
      root.setAttribute(attr, value)
      const read = (layer: string | null): string => { const st = getComputedStyle(r, layer); return `${st.animationName} ${st.animationDuration} ${st.animationDelay}` }
      // The threshold's two layers move together; the blend's box moves.
      const out = !root.classList.contains('reticle-threshold') ? read(null)
        : read('::after') === read('::before') ? read('::after') : `${read('::after')} / ${read('::before')}`
      root.removeAttribute(attr)
      return out
    }, { attr: MOTION_ATTR, value })
    const motion: Record<string, string> = {}
    for (const v of ['settle', 'settle-scale', 'release', 'release-scale']) motion[v] = await animation(v)
    const cursorWith = (on: boolean): Promise<string> => tab.evaluate(({ attr, on }) => {
      if (on) document.documentElement.setAttribute(attr, '')
      const c = getComputedStyle(document.querySelector('.terrainview')!).cursor
      document.documentElement.removeAttribute(attr)
      return c
    }, { attr: HANDOFF_ATTR, on })
    const handoffCursor = await cursorWith(true)
    const cursor = await cursorWith(false)
    await tab.emulateMedia({ reducedMotion: 'reduce' })
    const reducedMotion = await animation('settle-scale')
    return { ...box, dark, light, driftsilt, midGrey, backdrop, ringInner: ring.inner, labelTop: ring.labelTop, blend, hiddenOnCard, hiddenFree, pulsedFree, pulsedKept, ringFree, ringKept, ringCaptured, keptOverHides, hiddenBag, hiddenCovered, releasingFree, motion, reducedMotion, handoffCursor, cursor }
  } finally {
    await ctx.close()
  }
}

describe.skipIf(!HAVE_CHROMIUM)('the centre reticle is the triangle, white or black against the scene, its centre on the aim (owner, 2026-12-10, 2026-12-11)', () => {
  for (const [name, w, h, scale, touch] of [['phone 390x844', 390, 844, 3, true], ['desktop 1440x900', 1440, 900, 1, false], ['laptop 1280x800 at 2x', 1280, 800, 2, false]] as const) {
   for (const [way, threshold] of [['the threshold (Blink)', true], ['the blend (no engine class: WebKit, and anything unproven)', false]] as const) {
    it(`${name}, ${way}: its centre is the screen's middle, exactly; light over dark space, dark over a bright block, never yellow, never blank; inside a hold's ring; hidden while the drawn triangle shows or the mouse is free; the handoff's motion`, async () => {
      const seen = await look(w, h, scale, touch, threshold)
      // By the box: on whole pixels (crisp at 1x, 2x and 3x), its centre within half a pixel of the aim.
      expect(Number.isInteger(seen.corner.x)).toBe(true)
      expect(Number.isInteger(seen.corner.y)).toBe(true)
      expect(Math.abs(seen.hot.x - seen.mid.x)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(seen.hot.y - seen.mid.y)).toBeLessThanOrEqual(0.5)
      if (threshold) {
        // Thresholded, then inverted: the triangle is white or black, whichever stands out from what is behind it.
        expect(seen.backdrop).toBe('grayscale(1) contrast(1000) invert(1)')
        expect(seen.blend).toBe('normal')
      } else {
        // Without the class, the blend that shipped first: the colour inversion, and no backdrop layer at all.
        expect(seen.blend).toBe('difference')
        expect(seen.backdrop).toBe('none')
      }
      for (const drawn of [seen.dark, seen.light]) {
        expect(drawn.count).toBeGreaterThan(20 * scale * scale)
        expect(drawn.yellow).toBe(false)
        // Exactly centred (owner, 2026-12-11): the drawn triangle's centroid on the aim, within half a pixel.
        expect(drawn.centre).not.toBeNull()
        expect(Math.abs(drawn.centre!.x)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(drawn.centre!.y)).toBeLessThanOrEqual(0.5)
        // A hold's ring holds the whole triangle with room round it (4 px at least).
        expect(drawn.reach + 4).toBeLessThanOrEqual(seen.ringInner)
      }
      expect(seen.dark.mean).toBeGreaterThan(170)
      expect(seen.light.mean).toBeLessThan(80)
      if (threshold) {
        // A colour an inversion turned grey: pure white over Driftsilt (darker than half), and pure black or white over
        // a mid grey, the hairline of the other round it. Each drawn about as fully as over black (backdrop-filter reads
        // the canvas; at 1x its edge pixels, half covered, are nearer the scene's colour and fewer count).
        expect(seen.driftsilt.count).toBeGreaterThan(seen.dark.count * 0.55)
        expect(seen.driftsilt.mean).toBeGreaterThan(235)
        expect(seen.driftsilt.pure).toBeGreaterThan(0.8)
        expect(seen.midGrey.count).toBeGreaterThan(seen.dark.count * 0.55)
        expect(seen.midGrey.pure).toBeGreaterThan(0.8)
      } else {
        // The blend is drawn over Driftsilt too (its inversion, a blue): never blank.
        expect(seen.driftsilt.count).toBeGreaterThan(20 * scale * scale)
      }
      expect(seen.labelTop).toBeGreaterThan(seen.ringInner)
      expect(seen.hiddenOnCard).toBe(true)
      // Free with a mouse: hidden, the real cursor the only triangle.
      expect(seen.hiddenFree).toBe(true)
      expect(seen.pulsedFree).toBe(false)
      expect(seen.ringFree).toBe(false)
      expect(seen.pulsedKept).toBe(true)
      expect(seen.ringKept).toBe(true)
      expect(seen.ringCaptured).toBe(true)
      expect(seen.keptOverHides).toBe(false)
      expect(seen.hiddenBag).toBe(true)
      expect(seen.hiddenCovered).toBe(true)
      expect(seen.releasingFree).toBe(true)
      expect(seen.motion).toEqual({
        settle: 'reticle-settle 0.13s 0.06s',
        'settle-scale': 'reticle-settle-scale 0.13s 0.06s',
        release: 'reticle-release 0.13s 0.06s',
        'release-scale': 'reticle-release-scale 0.13s 0.06s',
      })
      expect(seen.reducedMotion.split(' ')[0]).toBe('none')
      if (!touch) {
        expect(seen.handoffCursor).toBe('none')
        expect(seen.cursor).toContain('triangle-20.png')
      }
    }, 60_000)
   }
  }
})
