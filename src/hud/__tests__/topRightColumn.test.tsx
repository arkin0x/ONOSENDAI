/**
 * topRightColumn.test.tsx - the column under the compass, measured in a real browser (owner, 2026-12-05: "this target
 * button has weird edges and no explanation. unacceptable. i-space is not vertically centered as it should be").
 *
 * The compass's box, the plane (hud/PlaneChip.tsx) and RECENTER (hud/RecentreButton.tsx, after a pan), as the app
 * draws them in VIEW (a cursor, not first person) with its own stylesheet and the house chamfer, in headless Chromium
 * at 412x915, 360x800, 390x844 and 840x1000 upright and 844x390 and 740x360 on its side with a finger, and at 1280x800
 * and 1920x1080 with a mouse:
 *   - the plane is the letter inside the compass, never a plate under it (owner, 2026-12-05: the I-SPACE plate goes in
 *     VIEW too, "agree, yes");
 *   - RECENTER is the compass's width on its left and right edges, 6px under it, in the box the plate held, never
 *     meeting it (on a phone on its side too, where it stood left of the compass beside the plate);
 *   - RECENTER's words and crosshair, as one block, sit in its middle within 1px by their ink, top to bottom and side
 *     to side (centred by their font boxes the capitals read 1.5px high: the owner's report);
 *   - nothing in the column has a border that is not solid: no button's own outset bevel under the chamfer's line;
 *   - RECENTER says RECENTER, and with a mouse prints its key (0) under the word; on a finger, no key;
 *   - under the /demo coach's (or the tutorial's) panel, RECENTER moves down with the compass.
 * scripts/plane-letter-layout.mjs checks the same in the whole app, in MAIN and in VIEW after a real pan.
 * Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})
// The button's press moves the camera; only its markup is drawn here.
vi.mock('../../scene/ViewFly', () => ({ viewRig: { recentre: () => true } }))

import { PlaneChip } from '../PlaneChip'
import { RecentreButton } from '../RecentreButton'
import { useViewPan } from '../../lib/viewCamera'
import { useCyberspace } from '../../store/useCyberspace'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('topRightColumn: Playwright Chromium is not installed here; the top right column test is skipped')

const SIZES = [
  { name: '360x800 touch', w: 360, h: 800, touch: true },
  { name: '412x915 touch', w: 412, h: 915, touch: true },
  { name: '390x844 touch', w: 390, h: 844, touch: true },
  { name: '840x1000 touch', w: 840, h: 1000, touch: true },
  { name: '844x390 touch', w: 844, h: 390, touch: true },
  { name: '740x360 touch', w: 740, h: 360, touch: true },
  { name: '1280x800 mouse', w: 1280, h: 800, touch: false },
  { name: '1920x1080 mouse', w: 1920, h: 1080, touch: false },
]

type Box = { l: number; t: number; r: number; b: number }
type Plate = { box: Box; ink: Box | null; shown: string[] }
type Measured = { compass: Box; chip: Plate | null; letter: Box | null; letterText: string | null; recentre: Plate; borders: string[] }

let browser: Browser | null = null
let markup = ''

beforeAll(async () => {
  // VIEW (a cursor, not first person) after a pan: the chip and RECENTER both up.
  useCyberspace.setState({ walking: false, plane: 1, headPlane: 1, anchorPlane: 1 })
  useViewPan.setState({ panned: true })
  // The compass's canvas stands in as its box (scene/Compass3D draws into a .compass-3d of the compass's size).
  markup = `<div class="compassdock"><div class="compass-3d"></div>${renderToString(createElement(PlaneChip))}</div>`
    + renderToString(createElement(RecentreButton))
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

/** `coach`: the /demo coach's or the tutorial's panel over the top, as hud/DemoCoach.tsx sets its height on the root. */
async function measure(w: number, h: number, touch: boolean, coach = 0): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  // A finger's screen as a phone reports it (hover: none, pointer: coarse): Chromium's mobile emulation alone keeps a mouse's.
  if (touch) await (await ctx.newCDPSession(tab)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] })
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(`<!doctype html><html${coach ? ` style="--demo-coach-h: ${coach}px; --demo-coach-c: ${coach}px;"` : ''}><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head><body><div class="app">${markup}</div></body></html>`)
  const out = await tab.evaluate(() => {
    const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const cv = document.createElement('canvas').getContext('2d')!
    // A text run's ink: its baseline is its top plus the font's ascent; the glyphs reach the actual ascent above it and
    // the actual descent below it.
    const ink = (el: Element): Box | null => {
      const rs: Box[] = []
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
      for (let n: Node | null = walk.currentNode; n; n = walk.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) {
          const text = (n.textContent ?? '').trim()
          const cs = getComputedStyle(n.parentElement!)
          if (!text || cs.display === 'none' || cs.visibility === 'hidden') continue
          cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
          const m = cv.measureText(text)
          const range = document.createRange(); range.selectNodeContents(n)
          for (const r of range.getClientRects()) {
            if (r.width <= 0) continue
            const base = r.top + m.fontBoundingBoxAscent * (r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent))
            rs.push({ l: r.left, r: r.right, t: base - m.actualBoundingBoxAscent, b: base + m.actualBoundingBoxDescent })
          }
        } else if ((n as Element).tagName === 'svg') {
          rs.push(box(n as Element))
        }
      }
      if (!rs.length) return null
      return { l: Math.min(...rs.map((r) => r.l)), t: Math.min(...rs.map((r) => r.t)), r: Math.max(...rs.map((r) => r.r)), b: Math.max(...rs.map((r) => r.b)) }
    }
    const plate = (sel: string): Plate | null => {
      const e = document.querySelector(sel)
      if (!e) return null
      const shown = [...e.querySelectorAll('span')].filter((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().width > 0).map((s) => (s.textContent ?? '').trim())
      return { box: box(e), ink: ink(e), shown }
    }
    const borders: string[] = []
    for (const e of document.querySelectorAll('.compassdock, .compassdock *, .recentre, .recentre *')) {
      const cs = getComputedStyle(e)
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        const st = cs.getPropertyValue(`border-${side.toLowerCase()}-style`)
        if (st !== 'none' && st !== 'solid' && parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0) borders.push(`${String((e as HTMLElement).className)} ${side} ${st}`)
      }
    }
    const letter = document.querySelector('.planeletter')
    return { compass: box(document.querySelector('.compass-3d')!), chip: plate('.planechip'), letter: letter ? box(letter) : null, letterText: letter?.textContent ?? null, recentre: plate('.recentre')!, borders }
  })
  await ctx.close()
  return out
}

const mid = (b: Box): [number, number] => [(b.l + b.r) / 2, (b.t + b.b) / 2]

describe.skipIf(!HAVE_CHROMIUM)('the top right column in a real browser', () => {
  for (const { name, w, h, touch } of SIZES) {
    it(`${name}: the plane a letter inside the compass, no plate; RECENTER right under it, its words in the middle, no bevel`, async () => {
      const m = await measure(w, h, touch)
      expect(m.borders, 'borders that are not solid').toEqual([])
      // VIEW has a cursor (not first person): the letter all the same, never a plate under the compass.
      expect(m.chip, 'a plane plate under the compass').toBeNull()
      expect(m.letterText).toBe('I')
      expect(m.letter, 'the plane letter').not.toBeNull()
      const l = m.letter!, c = m.compass
      expect(l.l >= c.l && l.r <= c.r && l.t >= c.t && l.b <= c.b, `letter ${JSON.stringify(l)} inside the compass ${JSON.stringify(c)}`).toBe(true)
      const p = m.recentre
      // Where the plate stood, at every size: the compass's width, the dock's 6px under it.
      expect(Math.abs(p.box.l - c.l), 'RECENTER\'s left edge on the compass\'s').toBeLessThanOrEqual(1)
      expect(Math.abs(p.box.r - c.r), 'RECENTER\'s right edge on the compass\'s').toBeLessThanOrEqual(1)
      expect(p.box.t - c.b, 'RECENTER 6px under the compass').toBeCloseTo(6, 0)
      expect(p.box.b - p.box.t, 'RECENTER 44px tall').toBeCloseTo(44, 0)
      expect(p.ink, 'RECENTER shows words').not.toBeNull()
      const [bx, by] = mid(p.box); const [ix, iy] = mid(p.ink!)
      expect(Math.abs(iy - by), `RECENTER's words top to bottom (${(iy - by).toFixed(2)}px)`).toBeLessThanOrEqual(1)
      expect(Math.abs(ix - bx), `RECENTER's words side to side (${(ix - bx).toFixed(2)}px)`).toBeLessThanOrEqual(1)
      expect(m.recentre.shown).toContain('RECENTER')
      if (touch) expect(m.recentre.shown).not.toContain('0')
      else expect(m.recentre.shown).toContain('0')
    }, 30_000)
  }

  // Review of #1136: on a phone in /demo RECENTER stayed at y 120 under the tour panel while the compass and the chip
  // moved down by the panel's height.
  for (const { name, w, h, touch } of SIZES.filter((s) => s.name === '412x915 touch' || s.name === '1280x800 mouse')) {
    it(`${name}, under the /demo coach's panel: RECENTER moves down with the compass, 6px under it`, async () => {
      const coach = 180
      const plain = await measure(w, h, touch)
      const m = await measure(w, h, touch, coach)
      expect(m.compass.t - plain.compass.t, 'the compass moves down by the panel').toBeCloseTo(coach + 8, 0)
      expect(m.recentre.box.t - plain.recentre.box.t, 'RECENTER moves down with it').toBeCloseTo(coach + 8, 0)
      expect(m.recentre.box.t - m.compass.b, 'RECENTER 6px under the compass').toBeCloseTo(6, 0)
      expect(Math.abs(m.recentre.box.r - m.compass.r), 'RECENTER on the compass\'s right edge').toBeLessThanOrEqual(1)
    }, 30_000)
  }
})
