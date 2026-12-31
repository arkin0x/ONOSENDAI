/**
 * wallText.test.ts - words written on a wall sit still on the wall's own
 * gibsons (scene/wallText.ts; owner, 2026-12-27: "the h13+ boundary walls
 * don't let you look at the text on them directly, or it rearranges the text
 * so it's never in the center of your field of view (reticle)"): the label
 * grid, its pin to the wall whatever the frame's origin, which way the words
 * read, and the shader's nothing-from-the-camera layout.
 */
import { describe, expect, it } from 'vitest'
import { CELL_H, CELL_W, FLIP_HYSTERESIS, WALL_TEXT_GLSL, labelCentre, readsFlipped, wallTextAnchor, wallTextBox } from '../wallText'

const TILE = [7, 2.5] as const

describe('the label grid', () => {
  it('a label in each cell, each other row shifted half a cell along', () => {
    expect(labelCentre(0.1, 0.1, TILE)).toEqual([3.5, 1.25])
    expect(labelCentre(6.9, 2.4, TILE)).toEqual([3.5, 1.25])
    expect(labelCentre(7.1, 0.1, TILE)).toEqual([10.5, 1.25])
    // The next row up, shifted half a cell: its cells run 3.5 to 10.5.
    expect(labelCentre(3.6, 2.6, TILE)).toEqual([7, 3.75])
    expect(labelCentre(3.4, 2.6, TILE)).toEqual([0, 3.75])
    // Below zero too, as GLSL's floor and mod have it: the row below is shifted.
    expect(labelCentre(-0.1, -0.1, TILE)).toEqual([0, -1.25])
    expect(labelCentre(-3.6, -0.1, TILE)).toEqual([-7, -1.25])
  })

  it('every point of a cell answers the same label: one label, whole, wherever in it you look', () => {
    const c = labelCentre(10, 6, TILE)
    for (let u = c[0] - TILE[0] / 2 + 0.01; u < c[0] + TILE[0] / 2; u += 0.37) {
      for (let v = c[1] - TILE[1] / 2 + 0.01; v < c[1] + TILE[1] / 2; v += 0.29) expect(labelCentre(u, v, TILE)).toEqual(c)
    }
  })

  it('a box as the label\'s characters take, its type a fixed share of its height', () => {
    const [w, h] = wallTextBox(12, 0.72)
    expect(h).toBe(0.72)
    expect(w).toBeCloseTo(12 * 0.72 * CELL_W / CELL_H, 9)
  })
})

describe('pinned to the wall', () => {
  it('the shift is the origin\'s gibson mod the grid\'s period, for huge coordinates too', () => {
    expect(wallTextAnchor(0n, 7)).toBe(0)
    expect(wallTextAnchor(15n, 7)).toBe(1)
    expect(wallTextAnchor(-1n, 5)).toBe(4)
    const big = (1n << 84n) + 123n
    expect(wallTextAnchor(big, 7)).toBe(Number(big % 7n))
  })

  it('the same labels at the same gibsons of the wall from any origin: a moved frame moves no label', () => {
    // A wall point by its absolute gibson coordinates (bigints), seen from frames with different origins.
    const period = [TILE[0], 2 * TILE[1]] as const
    const absoluteCentre = (origin: [bigint, bigint], frame: [number, number]): [bigint, number, bigint, number] => {
      const g = [frame[0] + wallTextAnchor(origin[0], period[0]), frame[1] + wallTextAnchor(origin[1], period[1])] as const
      const c = labelCentre(g[0], g[1], TILE)
      // The centre in the frame, back to absolute: whole gibsons as a bigint, the rest as a fraction.
      const fu = c[0] - wallTextAnchor(origin[0], period[0]), fv = c[1] - wallTextAnchor(origin[1], period[1])
      return [origin[0] + BigInt(Math.floor(fu)), fu - Math.floor(fu), origin[1] + BigInt(Math.floor(fv)), fv - Math.floor(fv)]
    }
    const B = (1n << 40n) + 9n
    const point: [bigint, bigint] = [B + 100n, B + 40n]
    const seen = new Set<string>()
    for (const shift of [0n, 1n, 3n, 6n, 13n, 2000n, 4097n]) {
      const origin: [bigint, bigint] = [point[0] - 30n - shift, point[1] - 20n + shift]
      const frame: [number, number] = [Number(point[0] - origin[0]) + 0.4, Number(point[1] - origin[1]) + 0.6]
      seen.add(absoluteCentre(origin, frame).map(String).join(','))
    }
    expect(seen.size).toBe(1)
  })
})

describe('which way the words read', () => {
  it('turns over only past the hysteresis, so a wall seen edge on never flickers', () => {
    expect(readsFlipped(0, 1)).toBe(0)
    expect(readsFlipped(0, -1)).toBe(1)
    expect(readsFlipped(0, -FLIP_HYSTERESIS / 2)).toBe(0)
    expect(readsFlipped(1, FLIP_HYSTERESIS / 2)).toBe(1)
    expect(readsFlipped(1, FLIP_HYSTERESIS * 2)).toBe(0)
  })

  it('the shader turns a label over in its own box: the box is found before the flip', () => {
    expect(WALL_TEXT_GLSL).toMatch(/vec2 t = \(g - centre\) \/ box \+ 0\.5;\s*t\.x = mix\(t\.x, 1\.0 - t\.x, flip\.x\);/)
  })
})

describe('nothing from the camera', () => {
  it('the layout reads no eye, no line of sight, no aim: a label never moves or fades for where you look', () => {
    expect(WALL_TEXT_GLSL).not.toMatch(/uEye|uLook|uAim|acos|cameraPosition/)
  })
})
