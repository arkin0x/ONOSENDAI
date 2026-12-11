/**
 * placingMoveLayout.test.ts - the MOVE card on the one placing layout (hud/DeployBar.tsx deploybar--placing; styles.css
 * "MOVE stacked while placing"), measured in a real browser. The owner, 2026-12-11, from his phone: "the nudge buttons
 * must be stacked, not inline; having left/down/right inline is super confusing."
 *
 * So: up, left and right, down as a cross; FAR and NEAR as their own pair beside it, FAR level with up and NEAR with
 * down; the distance beside them; in VIEW the zoom in a column at the right, kept in its place (hidden) in GO. All of it
 * inside the card, the keys 32px at the least, on the panel's 228px.
 *
 * The bar is drawn with the classes DeployBar and DeployCards render and the app's own stylesheet, in headless Chromium
 * (playwright). Nothing is fetched. Skipped, saying so, where Playwright's Chromium is not installed (set
 * PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('placingMoveLayout: Playwright Chromium is not installed here; the layout test is skipped')

const key = (cell: string, glyph: string): string => `<button type="button" class="dcard__btn dmove__key dmove__key--${cell} chamfered" data-cell="${cell}">${glyph}</button>`
const zoom = (which: string, glyph: string): string => `<button type="button" class="dcard__btn dmove__key dmove__zoom dmove__zoom--${which} chamfered">${glyph}</button>`

function page(inMain: boolean): string {
  const tiles = ['MOVE', 'TURN', 'SCALE', 'HEIGHT', 'STEP'].map((l, i) => `<button role="tab" class="dcards__tile${i === 0 ? ' is-on' : ''}" aria-label="${l}"><span class="dcards__face chamfered"><span class="dcards__tile-name">${l}</span></span></button>`).join('')
  const card = '<section class="dcard chamfered dcard--moves is-current" data-card-i="0">'
    + '<div class="dcard__art chamfered"></div>'
    + '<div class="dcard__head"><span class="dcard__label">MOVE</span><span class="dcard__n">1/5</span></div>'
    + '<div class="dcard__value">2</div>'
    + '<div class="dcard__foot">GIBSONS AWAY</div>'
    + '<div class="dcard__controls" role="group">'
    + `<span class="dmove dmove--top">${key('away', 'F')}${key('up', '▲')}${key('toward', 'N')}</span>`
    + `<span class="dmove dmove--low">${key('left', '◀')}${key('down', '▼')}${key('right', '▶')}</span>`
    + `<span class="dmove dmove--zoom${inMain ? ' dmove--away' : ''}">${zoom('in', '−')}${zoom('reset', '2<sup>0</sup>')}${zoom('out', '+')}</span>`
    + '</div></section>'
  const other = '<section class="dcard chamfered" data-card-i="1"><div class="dcard__art chamfered"></div><div class="dcard__head"><span class="dcard__label">TURN</span></div><div class="dcard__value">AS BUILT</div><div class="dcard__controls"><button class="dcard__btn chamfered">X</button></div></section>'
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head><body>`
    + '<div class="app" style="--dock-bottom: 12px; --dock-slot: 44px; --dock-row: 44px; --dock-w: 0px; --dock-gap: 6px;">'
    + `<div class="deploybar${inMain ? ' deploybar--main' : ''} deploybar--placing chamfered" role="dialog">`
    + '<div class="deploybar__head">'
    + '<div class="deploybar__titleline"><span class="deploybar__title"><strong>Checkered flag</strong></span></div>'
    + '<div class="deploybar__actions"><button class="deploybar__deploy chamfered">HIDE</button><button class="deploybar__cancel chamfered">CANCEL</button></div>'
    + '<div class="dstrip__wrap"><div class="dstrip chamfered"><b class="dstrip__label">FOUND BY</b> anyone viewing here</div></div>'
    + '</div>'
    + `<div class="dcards"><div class="dcards__pager" role="tablist">${tiles}</div><fieldset class="dcards__track">${card}${other}</fieldset></div>`
    + '</div></div></body></html>'
}

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number; hidden: boolean }
interface Seen { bar: Box; card: Box; keys: Record<string, Box>; value: Box; unit: string }

function measure(): Seen {
  const box = (e: Element): Box => {
    const b = e.getBoundingClientRect()
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height, hidden: getComputedStyle(e).visibility === 'hidden' }
  }
  const keys: Record<string, Box> = {}
  for (const b of document.querySelectorAll('.dcard--moves .dmove__key')) keys[(b as HTMLElement).dataset.cell ?? b.className.match(/dmove__zoom--(\w+)/)![1]] = box(b)
  const value = document.querySelector('.dcard--moves > .dcard__value')!
  return { bar: box(document.querySelector('.deploybar')!), card: box(document.querySelector('.dcard--moves')!), keys, value: box(value), unit: getComputedStyle(value, '::after').content }
}

const inside = (a: Box, b: Box): boolean => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5
const meet = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
const mid = (b: Box): { x: number; y: number } => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 })

describe.skipIf(!HAVE_CHROMIUM)('the MOVE card while placing on a touch screen, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const look = async (width: number, height: number, inMain: boolean): Promise<Seen> => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true })
    try {
      const p = await ctx.newPage()
      await p.route('**/*', (r) => r.abort())
      await p.setContent(page(inMain))
      return await p.evaluate(measure)
    } finally {
      await ctx.close()
    }
  }

  for (const [w, h] of [[412, 915], [360, 800], [390, 844], [360, 640]] as const) {
    for (const inMain of [true, false]) {
      it(`${w}x${h} in ${inMain ? 'GO' : 'VIEW'}: a cross, FAR and NEAR beside it, the distance, all inside the card`, async () => {
        const { bar, card, keys, value, unit } = await look(w, h, inMain)
        expect(Math.round(bar.height)).toBe(228)
        const { up, left, right, down, away, toward } = keys
        // The cross: up over the middle, left and right on the middle row, down under the middle.
        expect(up.bottom).toBeLessThanOrEqual(left.top + 0.5)
        expect(Math.abs(mid(left).y - mid(right).y)).toBeLessThan(0.5)
        expect(down.top).toBeGreaterThanOrEqual(left.bottom - 0.5)
        expect(Math.abs(mid(up).x - mid(down).x)).toBeLessThan(0.5)
        expect(mid(up).x).toBeGreaterThan(left.right)
        expect(mid(up).x).toBeLessThan(right.left)
        // FAR and NEAR, a pair of their own right of the cross: FAR level with up, NEAR with down.
        expect(away.left).toBeGreaterThan(right.right)
        expect(Math.abs(away.left - toward.left)).toBeLessThan(0.5)
        expect(Math.abs(away.top - up.top)).toBeLessThan(0.5)
        expect(Math.abs(toward.top - down.top)).toBeLessThan(0.5)
        // Every key a finger's size, inside the card, on no other.
        const six = [up, left, right, down, away, toward]
        for (const k of six) {
          expect(k.width).toBeGreaterThanOrEqual(32)
          expect(k.height).toBeGreaterThanOrEqual(32)
          expect(inside(k, card)).toBe(true)
          expect(k.hidden).toBe(false)
        }
        for (let i = 0; i < six.length; i++) for (let j = i + 1; j < six.length; j++) expect(meet(six[i], six[j])).toBe(false)
        // The distance, its unit under it, right of the pair, on no key.
        expect(unit).toBe('"AWAY"')
        expect(value.left).toBeGreaterThanOrEqual(away.right - 0.5)
        expect(inside(value, card)).toBe(true)
        for (const k of Object.values(keys)) if (!k.hidden) expect(meet(value, k)).toBe(false)
        // The zoom in its column at the right, + over the scale over −: shown in VIEW, kept hidden in its place in GO.
        const { in: finer, reset, out: coarser } = keys
        expect(coarser.bottom).toBeLessThanOrEqual(reset.top + 0.5)
        expect(reset.bottom).toBeLessThanOrEqual(finer.top + 0.5)
        expect(coarser.left).toBeGreaterThanOrEqual(value.right - 0.5)
        for (const z of [finer, reset, coarser]) {
          expect(inside(z, card)).toBe(true)
          expect(z.hidden).toBe(inMain)
        }
      }, 30_000)
    }
  }

  it('GO and VIEW draw the six arrows and the distance in the same places: nothing moves across the toggle', async () => {
    const go = await look(412, 915, true)
    const view = await look(412, 915, false)
    for (const k of ['up', 'left', 'right', 'down', 'away', 'toward']) expect([go.keys[k].left, go.keys[k].top]).toEqual([view.keys[k].left, view.keys[k].top])
    expect([go.value.left, go.value.top]).toEqual([view.value.left, view.value.top])
  }, 30_000)
})
