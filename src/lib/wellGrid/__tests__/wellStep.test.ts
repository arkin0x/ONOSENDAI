/**
 * wellStep.test.ts - the placing cursor's arrows on a well step in the well face's own frame where the cursor is, at the
 * top, a side, the underside, over a seam and at a corner: up and down are the well's own up there, right and forward
 * are the camera's as they lie on the face, and nothing goes along the world's Y (owner, 2026-12-31).
 */

import { describe, expect, it } from 'vitest'
import { cellCentre, gridOf, sameCell, type Cell } from '../wellGrid'
import { cellAxes, moveNameOf, offsetCell, stepCell, type WellLook } from '../wellStep'
import { wellFrameAt, wellShardMatrix } from '../shardPose'
import type { MoveName } from '../../moves'

const g = gridOf(32)!
const N = g.N
type V = [number, number, number]
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a: readonly number[], b: readonly number[]): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l] }
const cross = (a: readonly number[], b: readonly number[]): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/**
 * A player standing on cell `c`, looking along the face at a slant down (as one aims at the ground ahead): forward is
 * the cell's `toward` way tipped a little into the well, right is forward x up, and the screen's up is right x forward.
 */
function lookAt(c: Cell, toward: 'across' | 'down', flip = false): WellLook {
  const ax = cellAxes(g, c)
  const f0 = flip ? ax[toward].map((v) => -v) : ax[toward]
  const forward = unit([f0[0] - 0.4 * ax.up[0], f0[1] - 0.4 * ax.up[1], f0[2] - 0.4 * ax.up[2]])
  const right = unit(cross(forward, ax.up))
  const up = unit(cross(right, forward))
  return { forward, right, up }
}

/** Where each arrow takes the cursor from `c`, as a move of its middle in the cell's frame there. */
function moves(c: Cell, look: WellLook): Record<MoveName, { cell: Cell; d: V }> {
  const out = {} as Record<MoveName, { cell: Cell; d: V }>
  for (const m of ['up', 'down', 'left', 'right', 'away', 'toward'] as MoveName[]) {
    const n = stepCell(g, c, m, look)
    out[m] = { cell: n, d: sub(cellCentre(g, n), cellCentre(g, c)) }
  }
  return out
}

const PLACES: Array<[string, Cell]> = [
  ['top (+y face, its middle)', { f: 2, i: N >> 1, j: N >> 1, k: 2 }],
  ['side (+x face)', { f: 0, i: 10, j: 20, k: 2 }],
  ['underside (-y face)', { f: 3, i: 12, j: 7, k: 2 }],
  ['seam (+z face, last column)', { f: 4, i: N - 1, j: 15, k: 2 }],
  ['corner (-x face, last cell)', { f: 1, i: N - 1, j: N - 1, k: 2 }],
]

describe('the placing cursor’s arrows on a well', () => {
  for (const [name, c] of PLACES) {
    for (const toward of ['across', 'down'] as const) {
      it(`${name}, looking ${toward}: up and down are the well's up there, the rest one cell along the face as the camera sees it`, () => {
        const look = lookAt(c, toward)
        const up = cellAxes(g, c).up
        const m = moves(c, look)
        // up and down: the same column, a layer out or in, along the well's own up (never the world's Y).
        expect(m.up.cell).toEqual({ ...c, k: c.k + 1 })
        expect(m.down.cell).toEqual({ ...c, k: c.k - 1 })
        expect(dot(unit(m.up.d), up)).toBeGreaterThan(0.999)
        // right, left, away, toward: one cell over on the same layer, along the camera's right or forward on the face.
        const width = g.h * 1.6
        for (const [mv, way, sign] of [['right', look.right, 1], ['left', look.right, -1], ['away', look.forward, 1], ['toward', look.forward, -1]] as const) {
          const { cell, d } = m[mv]
          expect(cell.k).toBe(c.k)
          expect(sameCell(cell, c)).toBe(false)
          expect(Math.hypot(...d)).toBeLessThan(width)
          // Along the face, not out of it.
          expect(Math.abs(dot(unit(d), up))).toBeLessThan(0.1)
          // The way the arrow means: well within 45 degrees of the camera's own way on the face.
          const flat = unit(sub(way, up.map((u) => u * dot(way, up))))
          expect(sign * dot(unit(d), flat)).toBeGreaterThan(0.6)
        }
        // Back again: right then left, away then toward, is where it started.
        expect(stepCell(g, m.right.cell, 'left', look)).toEqual(c)
        expect(stepCell(g, m.away.cell, 'toward', look)).toEqual(c)
      })
    }
  }

  it('over a seam and round a corner the step lands on the next face, beside the cell it left', () => {
    // On the +z face's last column, looking along +i (over the seam onto the -x... the face whose edge it is).
    const seam: Cell = { f: 4, i: N - 1, j: 15, k: 0 }
    const over = stepCell(g, seam, 'away', lookAt(seam, 'across'))
    expect(over.f).not.toBe(seam.f)
    expect(Math.hypot(...sub(cellCentre(g, over), cellCentre(g, seam)))).toBeLessThan(g.h * 1.6)
    const corner: Cell = { f: 1, i: N - 1, j: N - 1, k: 0 }
    for (const toward of ['across', 'down'] as const) {
      const next = stepCell(g, corner, 'away', lookAt(corner, toward))
      expect(next.f).not.toBe(corner.f)
      expect(Math.hypot(...sub(cellCentre(g, next), cellCentre(g, corner)))).toBeLessThan(g.h * 1.6)
    }
  })

  it('up past the top layer and down past the ground stay inside the layers', () => {
    const look = lookAt(PLACES[1][1], 'across')
    expect(stepCell(g, { f: 0, i: 3, j: 3, k: g.layers - 1 }, 'up', look).k).toBe(g.layers - 1)
    expect(stepCell(g, { f: 0, i: 3, j: 3, k: 0 }, 'down', look).k).toBe(0)
  })

  it('looking straight down at the face, forward is the screen’s up as it lies on the face', () => {
    const c = PLACES[0][1]
    const ax = cellAxes(g, c)
    const look: WellLook = { forward: ax.up.map((v) => -v) as V, right: ax.across, up: ax.down.map((v) => -v) as V }
    const away = stepCell(g, c, 'away', look)
    expect(away).toEqual({ ...c, j: c.j - 1 })
  })

  it('a VIEW looking along a side face from beside the well (its right out of the well): right and left go along the face, square to forward', () => {
    const c = PLACES[1][1]
    const ax = cellAxes(g, c)
    // The camera's right along the well's up there; forward along the face; its up the rest of a frame like the camera's.
    const right = ax.up
    const forward = ax.down
    const up = cross(right, forward)
    const look: WellLook = { forward, right, up }
    for (const [mv, sign] of [['right', 1], ['left', -1]] as const) {
      const n = stepCell(g, c, mv, look)
      expect(n.k).toBe(c.k)
      expect(sameCell(n, c)).toBe(false)
      const d = unit(sub(cellCentre(g, n), cellCentre(g, c)))
      expect(Math.abs(dot(d, ax.up))).toBeLessThan(0.1)
      expect(Math.abs(dot(d, forward))).toBeLessThan(0.2)
      // Turned as the camera's own right is from its forward and up: toward its screen-up's side as the camera's frame has it.
      const want = unit(cross(forward, ax.up)).map((v) => v * (dot(cross(forward, up), right) < 0 ? -1 : 1))
      expect(sign * dot(d, want)).toBeGreaterThan(0.6)
    }
    expect(stepCell(g, stepCell(g, c, 'right', look), 'left', look)).toEqual(c)
    expect(stepCell(g, c, 'away', look)).not.toEqual(c)
  })

  it('a camera whose right and forward both lie half out of the face (its up along the face): the four arrows still go four ways, square', () => {
    for (const [, c] of PLACES) {
      const ax = cellAxes(g, c)
      const u = ax.across
      const forward = unit([ax.down[0] * 0.6 - ax.up[0] * 0.8, ax.down[1] * 0.6 - ax.up[1] * 0.8, ax.down[2] * 0.6 - ax.up[2] * 0.8])
      const right = cross(forward, u)
      const look: WellLook = { forward, right, up: u }
      const d = (m: MoveName): V => unit(sub(cellCentre(g, stepCell(g, c, m, look)), cellCentre(g, c)))
      const cells = (['right', 'left', 'away', 'toward'] as MoveName[]).map((m) => JSON.stringify(stepCell(g, c, m, look)))
      expect(new Set(cells).size).toBe(4)
      expect(Math.abs(dot(d('right'), d('away')))).toBeLessThan(0.3)
      expect(dot(d('right'), d('left'))).toBeLessThan(-0.8)
      expect(dot(d('away'), d('toward'))).toBeLessThan(-0.8)
      // Away is the camera's forward on the face.
      expect(dot(d('away'), unit(sub(forward, ax.up.map((v) => v * dot(forward, ax.up)))))).toBeGreaterThan(0.6)
    }
  })

  it('MAIN’s offset over the cross: up first, then right, then away, each a step of the cell it starts from', () => {
    const c = PLACES[1][1]
    const look = lookAt(c, 'down')
    const at = offsetCell(g, c, { away: 2, right: -1, up: 1 }, look)
    let e = stepCell(g, { ...c, k: c.k + 1 }, 'left', look)
    e = stepCell(g, e, 'away', look)
    e = stepCell(g, e, 'away', look)
    expect(at).toEqual(e)
    expect(offsetCell(g, c, { away: 0, right: 0, up: 99 }, look).k).toBe(g.layers - 1)
  })

  it('a screen step reads as the arrow it is, against the axes on screen', () => {
    const axes = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: -1 }, out: { axis: 'y', dir: 1 } } as const
    expect(moveNameOf({ axis: 'z', dir: -1 }, axes)).toBe('up')
    expect(moveNameOf({ axis: 'z', dir: 1 }, axes)).toBe('down')
    expect(moveNameOf({ axis: 'x', dir: -1 }, axes)).toBe('left')
    expect(moveNameOf({ axis: 'y', dir: 1 }, axes)).toBe('toward')
    expect(moveNameOf({ axis: 'y', dir: -1 }, axes)).toBe('away')
  })

  it('a shard stands on the well’s own up at every one of these cells', () => {
    for (const [, c] of PLACES) {
      const { frame } = wellFrameAt(g, c)
      const radial = unit(cellCentre(g, c))
      expect(dot(frame.up, radial)).toBeGreaterThan(0.999)
      // Its matrix's +Y column is that up, whatever the spin.
      for (const spin of [0, 90, 180, 270]) {
        const m = wellShardMatrix(g, c, spin)
        expect(dot([m[4], m[5], m[6]], radial)).toBeGreaterThan(0.999)
      }
    }
  })
})
