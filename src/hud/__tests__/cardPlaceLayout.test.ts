/**
 * cardPlaceLayout.test.ts - the NEW BLUEPRINT card never on a control (hud/cardPlace.ts; 2026-12-22: on a phone on its
 * side it lay on MOVE, the hotbar and the menu button, and at 320px wide on its own ✕).
 *
 * The reckoning alone, over the controls' boxes as the app drew them at each size (scripts/blueprint-card-shots.mjs
 * reads the same from the running app); then the card's three sizes as the stylesheet draws them, in Chromium.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { LineBox } from '../../terrain/HudLine'
import { Matrix4, PerspectiveCamera, Vector4 } from 'three'
import { screenBox, type Seen } from '../../store/finishChestBox'
import { CARD_CLEAR, CARD_EDGE, CARD_GAP, CARD_MIDDLE, CARD_SIZES, CARD_TIGHT, planCard, readCard, type CardSpot } from '../cardPlace'

const O = { sizes: CARD_SIZES, gap: CARD_GAP, tight: CARD_TIGHT, middle: CARD_MIDDLE, edge: CARD_EDGE }
const box = (left: number, top: number, right: number, bottom: number): LineBox => ({ left, top, right, bottom })
const at = (s: CardSpot): LineBox => box(s.left, s.top, s.left + CARD_SIZES[s.size]!.w, s.top + CARD_SIZES[s.size]!.h)
const on = (a: LineBox, b: LineBox): boolean => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5

/** MAIN's controls on a phone on its side: MOVE, the hotbar and its row, the tools, JUMP and DOWN, the compass, the cross. */
const main = (w: number, h: number): LineBox[] => {
  const l = (w - 394) / 2
  return [
    box(12, h - 199, 134, h - 77), box(l, h - 99, l + 394, h - 55), box(l, h - 50, l + 394, h - 6),
    box(w - 206, h - 253, w - 144, h - 107), box(w - 136, h - 204, w - 72, h - 140), box(w - 66, h - 176, w - 14, h - 124),
    box(w - 124, 12, w - 12, 122), box(w / 2 - 10, h / 2 - 8, w / 2 + 10, h / 2 + 12),
  ]
}
/** The tutorial's box over it (styles.css .demo.tutorial on a short screen). */
const tutorial = (w: number, h: number): LineBox => {
  const right = w - 214, width = Math.min(460, right - 8, Math.max(400, right - 124))
  const left = Math.min((w - width) / 2, right - width)
  return box(left, 8, left + width, h / 2 - 14)
}
const SIDEWAYS = [[568, 320], [640, 310], [667, 331], [740, 310], [740, 360], [844, 390]] as const

describe('where the card stands', () => {
  it('is its own place while that is clear, and nothing else is looked for', () => {
    expect(planCard({ vw: 390, vh: 844 }, { left: 8, top: 162 }, [box(8, 12, 120, 56), box(8, 600, 130, 722)], null, O)).toEqual({ left: 8, top: 162, size: 0, home: true })
  })

  for (const [w, h] of SIDEWAYS) for (const open of [false, true]) for (const top of [66, 150, h - 160]) {
    it(`${w}x${h}${open ? ', the tutorial open' : ''}, the stack ending at ${top}`, () => {
      const boxes = [...main(w, h), ...(open ? [tutorial(w, h)] : [])]
      const spot = planCard({ vw: w, vh: h }, { left: 142, top }, boxes, null, O)
      expect(spot, 'there is room').not.toBeNull()
      const r = at(spot!)
      expect(boxes.filter((b) => on(r, b)), 'on no control, the cross or the tutorial').toEqual([])
      expect(r.left >= 8 && r.top >= 8 && r.right <= w - 8 && r.bottom <= h - 8, 'on the screen').toBe(true)
      if (!open && w > 600) expect(spot!.size, 'at its full size with the tutorial closed').toBe(0)
    })
  }

  it('keeps the place it moved to while that is clear, though its own is clear again', () => {
    const boxes = [...main(844, 390), tutorial(844, 390)]
    const moved = planCard({ vw: 844, vh: 390 }, { left: 8, top: 256 }, boxes, null, O)!
    expect(moved.home).toBe(false)
    expect(planCard({ vw: 844, vh: 390 }, { left: 8, top: 60 }, main(844, 390), moved, O)).toBe(moved)
    const covered = planCard({ vw: 844, vh: 390 }, { left: 8, top: 60 }, [...main(844, 390), at(moved)], moved, O)!
    expect(on(at(covered), at(moved))).toBe(false)
  })

  it('finds the gap between the LIVE chip and the compass on the smallest phone, the tutorial open', () => {
    const boxes = [box(8, 219, 48, 263), box(180, 219, 308, 347), box(40, 518, 73, 562), box(12, 320, 134, 442), box(184, 314, 248, 378), box(254, 342, 306, 394), box(8, 8, 312, 207), box(150, 276, 170, 296), box(122, 407, 176, 461), box(122, 311, 176, 461), box(179, 417, 311, 461), box(8, 467, 312, 562)]
    const spot = planCard({ vw: 320, vh: 568 }, { left: 8, top: 270 }, boxes, null, O)!
    expect(spot.size).toBe(2)
    expect(boxes.filter((b) => on(at(spot), b))).toEqual([])
  })

  it('leaves the middle of the screen open when there is room elsewhere (your ship, seen from behind)', () => {
    const boxes = [...main(844, 390).slice(0, 3), box(720, 12, 832, 122), box(12, 130, 134, 313)]
    const r = at(planCard({ vw: 844, vh: 390 }, { left: 142, top: 200 }, boxes, null, O)!)
    expect(on(r, box(362, 135, 482, 255))).toBe(false)
  })

  // The tutorial's finish chest at the cross, its loot over it, at each size (scene/FinishChestBox.tsx says where it is).
  for (const [w, h, left, top, controls] of [[390, 844, 8, 156, []], [844, 390, 142, 150, main(844, 390)], [1440, 900, 16, 150, []]] as const) {
    it(`never on the finish chest at ${w}x${h}, wherever a look round puts it`, () => {
      for (let dx = -w / 2; dx <= w / 2; dx += w / 12) for (let dy = -h / 3; dy <= h / 3; dy += h / 12) {
        const chest = box(w / 2 - 70 + dx, h / 2 - 90 + dy, w / 2 + 70 + dx, h / 2 + 50 + dy)
        const spot = planCard({ vw: w, vh: h }, { left, top }, [...controls, chest], null, O)
        if (spot) expect(on(at(spot), chest)).toBe(false)
        else expect(w, 'only a short screen has no room').toBe(844)
      }
    })
  }

  it('waits where there is no room at any size', () => {
    expect(planCard({ vw: 400, vh: 200 }, { left: 8, top: 8 }, [box(100, 0, 300, 200)], null, O)).toBeNull()
  })
})

const read = (p: string): string => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const CSS = [read('../ui/chamfer.css'), read('../../styles.css'), read('../blueprint/unlock.css')].join('\n')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
const card = (size: number, thumb: number): string => `<div class="bp-unlock${size ? ' bp-unlock--small' : ''}" data-item="1" style="--card-w:${CARD_SIZES[size]!.w}px"><div class="bp-unlock__plate chamfered"><button class="bp-unlock__open">`
  + `<span class="bp-unlock__thumb"><span class="chamfer" style="--chamfer-size:${thumb}px"></span></span><span class="bp-unlock__text"><span class="bp-unlock__kicker">NEW BLUEPRINT</span><span class="bp-unlock__rule"></span>`
  + '<span class="bp-unlock__name">The Quarry Charge</span><span class="bp-unlock__act"><span class="bp-unlock__go chamfered">OPEN<svg width="12" height="12"></svg></span></span></span></button><button class="bp-unlock__close">✕</button></div></div>'

describe.skipIf(!HAVE_CHROMIUM)('the card as drawn', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })
  const open = async (w: number, h: number, html: string) => {
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await page.setContent(`<!doctype html><style>${CSS}</style><div class="app"><div class="instruments">${html}</div></div>`)
    return page
  }

  for (const [size, thumb] of [[0, 80], [1, 40], [2, 34]] as const) for (const [w, h] of [[320, 568], [844, 390]] as const) {
    it(`size ${size} at ${w}x${h} is the box reckoned with, its name whole and clear of the ✕`, async () => {
      const page = await open(w, h, `<div class="bpunlock-line">${card(size, thumb)}</div>`)
      const got = await page.evaluate(() => {
        const q = (s: string) => document.querySelector(s)!, r = q('.bp-unlock').getBoundingClientRect(), name = q('.bp-unlock__name'), x = q('.bp-unlock__close').getBoundingClientRect(), go = q('.bp-unlock__go').getBoundingClientRect()
        const words = [...document.querySelectorAll('.bp-unlock__kicker, .bp-unlock__name')].flatMap((e) => { const t = document.createRange(); t.selectNodeContents(e); return [...t.getClientRects()] })
        return { w: r.width, h: r.height, cut: name.scrollHeight - name.clientHeight, foot: r.bottom - go.bottom, onX: words.some((c) => c.right > x.left && c.bottom > x.top + 1 && c.top < x.bottom - 1) }
      })
      await page.close()
      expect({ w: got.w, h: got.h }).toEqual(CARD_SIZES[size])
      expect(got.cut, 'the name whole, on two lines').toBeLessThanOrEqual(0)
      expect(got.onX, 'words under the ✕').toBe(false)
      expect(got.foot, 'OPEN inside the plate').toBeGreaterThanOrEqual(1)
    }, 60_000)
  }

  it('makes the stack no wider, so the tutorial opening pushes no chip down for it', async () => {
    const page = await open(844, 390, `<div style="width:44px;height:44px"></div><div class="bpunlock-line">${card(0, 80)}</div>`)
    const w = await page.evaluate(() => document.querySelector('.instruments')!.getBoundingClientRect().width)
    await page.close()
    // Its line is a row of its own in a stack that runs across (owner, 2027-01-02): at most the stack's 6px gap before
    // it, as wide as nothing; the card itself adds no width.
    expect(w).toBeLessThanOrEqual(44 + 6)
  }, 60_000)

  it("counts MOVE's place while a thumb hides it, and nothing of its own or hidden", async () => {
    const page = await open(844, 390, `<div class="bpunlock-line">${card(0, 80)}</div>`)
    const n = await page.evaluate(([fn, sel]) => {
      const b = (cls: string, css: string) => { const e = document.createElement('button'); e.className = cls; e.style.cssText = `position:fixed;left:400px;top:200px;width:44px;height:44px;${css}`; document.body.append(e) }
      b('walkstick-home', 'visibility:hidden'); b('terrain-act', ''); b('terrain-act', 'visibility:hidden'); b('terrain-act', 'opacity:0')
      return (new Function(`return ${fn}`)() as typeof readCard)(document, window, document.querySelector('.bpunlock-line'), sel).length
    }, [readCard.toString(), CARD_CLEAR] as const)
    await page.close()
    expect(n).toBe(2)
  }, 60_000)
})

describe('where the finish chest is on the screen', () => {
  /** The chest, one gibson, `far` in front of a player at heading 0, seen at `deg`: its box, and whether any of it is in sight. */
  const seen = (w: number, h: number, far: number, deg: number, fov = 60) => {
    const cam = new PerspectiveCamera(fov, w / h, 0.01, 1000), a = (deg * Math.PI) / 180
    cam.position.set(0, 0.6, 0)
    cam.lookAt(Math.sin(a), 0.6, -Math.cos(a))
    cam.updateMatrixWorld()
    const m = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    const at = (x: number, y: number, z: number): Seen => { const p = new Vector4(x, y, z, 1).applyMatrix4(m); return [p.x, p.y, p.w] }
    const box = screenBox(Array.from({ length: 8 }, (_, c) => at(c & 1 ? 0.5 : -0.5, c & 2 ? 1 : 0, -far + (c & 4 ? 0.5 : -0.5))), { left: 0, top: 0, w, h })
    const dots: Array<[number, number]> = []
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) for (let k = 0; k <= 12; k++) {
      const p = at(-0.5 + i / 12, j / 12, -far - 0.5 + k / 12)
      if (p[2] > 0 && Math.abs(p[0]) <= p[2] && Math.abs(p[1]) <= p[2]) dots.push([((p[0] / p[2] + 1) / 2) * w, ((1 - p[1] / p[2]) / 2) * h])
    }
    return { box, dots }
  }

  for (const [w, h, left, top] of [[390, 844, 8, 156], [844, 390, 142, 150], [1440, 900, 16, 150]] as const) for (const far of [1.5, 2, 3, 4, 6]) {
    it(`turning all the way round ${far} gibsons from it at ${w}x${h}: it counts only where it is in sight, and the card never blinks`, () => {
      let was: CardSpot | null = null
      for (let deg = 0; deg < 360; deg += 5) {
        const { box: b, dots } = seen(w, h, far, deg)
        if (dots.length === 0) {
          // A sliver between two of the dots looked at may still show: never more than that.
          expect(b === null || b.right - b.left < w / 10, `heading ${deg}: out of sight`).toBe(true)
        } else {
          for (const [x, y] of dots) expect(x >= b!.left - 0.5 && x <= b!.right + 0.5 && y >= b!.top - 0.5 && y <= b!.bottom + 0.5, `heading ${deg}`).toBe(true)
          expect(b!.left >= -0.5 && b!.top >= -0.5 && b!.right <= w + 0.5 && b!.bottom <= h + 0.5).toBe(true)
        }
        was = planCard({ vw: w, vh: h }, { left, top }, [...(w === 844 ? main(w, h) : []), ...(b ? [b] : [])], was, O)
        expect(was, `heading ${deg}: there is a place for the card`).not.toBeNull()
        if (b) expect(on(at(was!), b)).toBe(false)
      }
    })
  }

  it('is the whole view with the camera inside it', () => {
    const { box: b } = seen(400, 200, 0, 0)
    expect([b!.left, b!.top, b!.right, b!.bottom].map(Math.round)).toEqual([0, 0, 400, 200])
  })
})
