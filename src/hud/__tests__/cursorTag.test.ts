/**
 * cursorTag.test.ts - where VIEW's cursor readout stands beside the cursor, and how big it is (hud/cursorTag.ts; owner,
 * 2026-12-27: "this info used to be in the scene next to the cursor. that's where i wanted it", smaller as the orbit
 * pulls back, the same at every 2^x zoom).
 *
 * Beside the cube, never over it or the cursor's mark; wholly on screen and clear of the HUD, changing side at an edge or a
 * control and only there, so a drag never makes it hop; its size the orbit's alone.
 */

import { describe, expect, it } from 'vitest'
import type { Box } from '../../lib/coverBand'
import {
  heldBox, MARK_HALF, nearCube, placeTag, standOff, TAG_GAP, TAG_MARGIN, TAG_SCALE_MAX, TAG_SCALE_MIN, TAG_SCALE_REF, tagScale,
  type TagSide,
} from '../cursorTag'

const VW = 412, VH = 915
const W = 150, H = 48
const cubeAt = (x: number, y: number, half = 10): Box => ({ left: x - half, top: y - half, right: x + half, bottom: y + half })
const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const onScreen = (b: Box, vw = VW, vh = VH) => b.left >= TAG_MARGIN && b.top >= TAG_MARGIN && b.right <= vw - TAG_MARGIN && b.bottom <= vh - TAG_MARGIN

describe('where it stands', () => {
  it('right of the cube by default, centred on it, a gap off it', () => {
    const cube = cubeAt(150, 300)
    const { side, box } = placeTag(cube, W, H, VW, VH, [], null)
    expect(side).toBe('e')
    expect(box.left).toBe(cube.right + TAG_GAP)
    expect(Math.abs((box.top + box.bottom) / 2 - 300)).toBeLessThanOrEqual(1)
    expect(meets(box, cube)).toBe(false)
  })

  it('flips to the left near the right edge, slides along its side at the top and bottom, and stays on screen', () => {
    const cases: Array<[number, number, TagSide[]]> = [
      [VW - 30, 400, ['w']],
      [30, 400, ['e']],
      [VW / 2, 12, ['e']],
      [VW / 2, VH - 12, ['e']],
      [VW - 12, 12, ['w']],
      [VW - 12, VH - 12, ['w']],
      [12, 12, ['e']],
      [12, VH - 12, ['e']],
    ]
    for (const [x, y, sides] of cases) {
      const cube = cubeAt(x, y)
      const { side, box } = placeTag(cube, W, H, VW, VH, [], null)
      expect(sides).toContain(side)
      expect(onScreen(box)).toBe(true)
      expect(meets(box, cube)).toBe(false)
    }
  })

  it('keeps clear of a HUD control, taking the next side', () => {
    const cube = cubeAt(150, 300)
    const right = placeTag(cube, W, H, VW, VH, [], null).box
    const control = { box: { left: right.left + 10, top: right.top, right: right.left + 60, bottom: right.bottom } }
    const { side, box } = placeTag(cube, W, H, VW, VH, [control], null)
    expect(side).not.toBe('e')
    expect(meets(box, control.box)).toBe(false)
    // A folded guard (the pad folded away) is not there.
    expect(placeTag(cube, W, H, VW, VH, [{ box: control.box, folds: true }], null).side).toBe('e')
  })

  it('keeps the side it stood on while that stays good: a drag across the middle never makes it hop', () => {
    let prev: TagSide | null = 'w'
    const sides: TagSide[] = []
    const lefts: number[] = []
    for (let x = 180; x <= 260; x += 2) {
      const { side, box } = placeTag(cubeAt(x, 400), W, H, VW, VH, [], prev)
      prev = side
      sides.push(side)
      lefts.push(box.left)
    }
    expect(new Set(sides)).toEqual(new Set(['w']))
    // Moving with the cube, by whole pixels, never jumping.
    for (let i = 1; i < lefts.length; i++) expect(lefts[i] - lefts[i - 1]).toBe(2)
  })

  it('changes side once at an edge, and does not flip back while the cursor dithers there', () => {
    let prev: TagSide | null = null
    const sides: TagSide[] = []
    for (const x of [200, 230, 250, 252, 250, 252, 250, 240, 230]) {
      prev = placeTag(cubeAt(x, 400), W, H, VW, VH, [], prev).side
      sides.push(prev)
    }
    const changes = sides.filter((s, i) => i > 0 && s !== sides[i - 1]).length
    expect(changes).toBe(1)
    expect(sides.at(-1)).toBe('w')
  })

  it('in a corner with nowhere good, still wholly on screen', () => {
    const big = { box: { left: 0, top: 0, right: VW, bottom: 200 } }
    const { box } = placeTag(cubeAt(20, 20), W, H, VW, VH, [big], null)
    expect(box.left).toBeGreaterThanOrEqual(TAG_MARGIN)
    expect(box.right).toBeLessThanOrEqual(VW - TAG_MARGIN)
    expect(box.bottom).toBeLessThanOrEqual(VH - TAG_MARGIN)
  })

  it('stands clear of the cursor\'s mark round a small cube too, wherever the cursor is', () => {
    for (const [x, y] of [[VW / 2, VH / 2], [60, 120], [VW - 40, VH - 60]]) {
      const cube = cubeAt(x, y, 4)
      const off = standOff(cube, x, y)
      expect(off).toEqual({ left: x - MARK_HALF, top: y - MARK_HALF, right: x + MARK_HALF, bottom: y + MARK_HALF })
      const { box } = placeTag(off, W, H, VW, VH, [], null)
      expect(meets(box, off)).toBe(false)
    }
    // A cube drawn bigger than the mark is its own stand-off.
    const big = cubeAt(200, 300, 90)
    expect(standOff(big, 200, 300)).toEqual(big)
  })

  it('holds at a zoomed-in cube bigger than the screen: near its middle, still on screen', () => {
    const huge = cubeAt(VW / 2, VH / 2, 600)
    const { box } = placeTag(standOff(nearCube(huge, VW / 2, VH / 2), VW / 2, VH / 2), W, H, VW, VH, [], null)
    expect(onScreen(box)).toBe(true)
  })
})

describe('how big it is', () => {
  it('shrinks as the orbit pulls back, as a label fixed in the scene would', () => {
    const at = (d: number) => tagScale(d) as number
    expect(at(26)).toBe(1)
    expect(at(40)).toBeCloseTo(TAG_SCALE_REF / 40, 2)
    expect(at(40)).toBeLessThan(at(30))
  })

  it('no bigger than its full size up close', () => {
    for (const d of [0.5, 2, 10, 20, TAG_SCALE_REF / TAG_SCALE_MAX]) expect(tagScale(d)).toBe(TAG_SCALE_MAX)
  })

  it('not drawn once pulled back past the point it would be too small to read', () => {
    expect(tagScale(TAG_SCALE_REF / TAG_SCALE_MIN - 0.5)).not.toBeNull()
    expect(tagScale(TAG_SCALE_REF / TAG_SCALE_MIN + 1)).toBeNull()
    expect(tagScale(96)).toBeNull()
  })

  it('the orbit\'s length alone: the same at every 2^x zoom, which keeps the orbit (lib/zoomOrbit.ts)', () => {
    // tagScale takes nothing else: a zoom that keeps the orbit's length keeps the size.
    expect(tagScale.length).toBe(1)
  })
})

describe('sliding past a control', () => {
  it('slides along its side the least that clears a control, and follows smoothly as the cursor moves', () => {
    // A control just under where the readout would stand to the right of the cube.
    const control = { box: { left: 160, top: 318, right: 400, bottom: 360 } }
    let prev: TagSide | null = null
    const tops: number[] = []
    for (let y = 290; y <= 300; y += 2) {
      const r = placeTag(cubeAt(120, y), W, H, VW, VH, [control], prev)
      prev = r.side
      expect(r.side).toBe('e')
      expect(meets(r.box, control.box)).toBe(false)
      tops.push(r.box.top)
    }
    // Pressed up against the control's top, it holds still rather than hop as the cursor creeps down.
    for (let i = 1; i < tops.length; i++) expect(Math.abs(tops[i] - tops[i - 1])).toBeLessThanOrEqual(2)
  })
})

describe('a moment\'s crowding', () => {
  it('waits on its side kept wholly on screen (a step\'s glide), never off it', () => {
    const cube = standOff(cubeAt(VW - 150, 400, 4), VW - 150, 400)
    expect(placeTag(cube, W, H, VW, VH, [], 'e').side).not.toBe('e')
    const held = heldBox('e', cube, W, H, VW, VH)
    expect(onScreen(held)).toBe(true)
    expect(held.right).toBe(VW - TAG_MARGIN)
  })
})

describe('keeping its side as the cursor glides toward it', () => {
  it('stays on its side over the mark, clear of the cube, rather than flip across', () => {
    const y = 400
    // At the middle of a phone, right of the cursor with its mark.
    let x = VW / 2
    let r = placeTag(standOff(cubeAt(x, y, 4), x, y), W, H, VW, VH, [], null, cubeAt(x, y, 4))
    expect(r.side).toBe('e')
    // A step's glide carries the cursor 30 px right: no room beside the mark, room beside the cube.
    x += 30
    const cube = cubeAt(x, y, 4)
    expect(placeTag(standOff(cube, x, y), W, H, VW, VH, [], null).side).not.toBe('e')
    r = placeTag(standOff(cube, x, y), W, H, VW, VH, [], 'e', cube)
    expect(r.side).toBe('e')
    expect(meets(r.box, cube)).toBe(false)
    expect(onScreen(r.box)).toBe(true)
  })
})

describe('the black sun', () => {
  it('stands outside the sun\'s ring when the ring is round the cursor, as in the canonical view', () => {
    const x = 1000, y = 624
    const sun = { left: x - 130, top: y - 130, right: x + 130, bottom: y + 130 }
    const cube = cubeAt(x, y, 6)
    const off = standOff(cube, x, y, sun)
    expect(off).toEqual(sun)
    const { box } = placeTag(off, W, H, 2000, 1248, [{ box: sun }], null, cube)
    expect(meets(box, sun)).toBe(false)
  })

  it('a sun away from the cursor only keeps the readout off it', () => {
    const cube = cubeAt(200, 300, 6)
    const sun = { left: 600, top: 100, right: 800, bottom: 300 }
    expect(standOff(cube, 200, 300, sun)).toEqual(standOff(cube, 200, 300))
  })
})
