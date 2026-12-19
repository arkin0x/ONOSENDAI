/**
 * walkAnchor.test.ts - the pure part of movement anchoring (arkinox, RULED
 * 2026-12-18): how a walk's way is cut into as few published hops as can be,
 * each one clear (DECK-0003 §1.12: no straight hop through a wall). `clear`
 * here is a toy wall: a hop is clear unless its straight line passes through
 * one of the blocked cells.
 */
import { describe, expect, it } from 'vitest'
import { anchorMisses, anchorPath, cornerPaths, resetAnchorMisses, splitStep, viaOf, viaPoints, type Clear } from '../walkAnchor'
import type { Position } from '../space'

const P = (x: number, y: number, z: number): Position => ({ x: BigInt(x), y: BigInt(y), z: BigInt(z) })
const key = (p: Position): string => `${p.x},${p.y},${p.z}`

/** Clear unless the line from a to b, sampled finely, comes within 0.5 of a blocked cell's centre on every axis (a unit box). */
function boxes(blocked: Array<[number, number, number]>): Clear {
  return (a, b) => {
    const n = 200
    for (let i = 1; i < n; i++) {
      const t = i / n
      const p = [Number(a.x) + (Number(b.x) - Number(a.x)) * t, Number(a.y) + (Number(b.y) - Number(a.y)) * t, Number(a.z) + (Number(b.z) - Number(a.z)) * t]
      for (const c of blocked) if (Math.abs(p[0] - c[0]) < 0.5 && Math.abs(p[1] - c[1]) < 0.5 && Math.abs(p[2] - c[2]) < 0.5) return false
    }
    return true
  }
}

describe('splitStep: one step that a straight hop cannot take', () => {
  it('a clear step is itself', () => {
    expect(splitStep(P(0, 0, 0), P(1, 0, 1), boxes([]), 'y')).toEqual([P(1, 0, 1)])
  })

  it('a diagonal past a wall’s corner goes round it: the corner on the open side, then the end', () => {
    // The block at (1,0,0) is in the way of x-first; z-first is open.
    const clear = boxes([[1, 0, 0], [0.5, 0, 0.5]])
    const legs = splitStep(P(0, 0, 0), P(1, 0, 1), clear, 'y')!
    expect(legs).toEqual([P(0, 0, 1), P(1, 0, 1)])
    let from = P(0, 0, 0)
    for (const to of legs) { expect(clear(from, to)).toBe(true); from = to }
  })

  it('a riser is climbed, then stepped onto: up first', () => {
    // The riser's nose at (0, 0.5, 0.5) holds the diagonal; straight up then along is clear.
    const clear = boxes([[0, 0.5, 0.5]])
    expect(splitStep(P(0, 0, 0), P(0, 1, 1), clear, 'y')).toEqual([P(0, 1, 0), P(0, 1, 1)])
  })

  it('down a step: along first, then down', () => {
    const clear = boxes([[0, 0.5, 0.5]])
    expect(splitStep(P(0, 1, 0), P(0, 0, 1), boxes([[0, 0.5, 0.5]]), 'y')).not.toBeNull()
    const legs = splitStep(P(0, 1, 0), P(0, 0, 1), clear, 'y')!
    expect(legs[0]).toEqual(P(0, 1, 1))
  })

  it('no clear way: null, for the caller to publish as walked and count', () => {
    const clear: Clear = () => false
    expect(splitStep(P(0, 0, 0), P(1, 1, 1), clear, 'y')).toBeNull()
  })

  it('the same place is nothing to publish', () => {
    expect(splitStep(P(2, 2, 2), P(2, 2, 2), boxes([]), 'y')).toEqual([])
  })
})

describe('viaPoints and cornerPaths', () => {
  it('a corner or a lift, never either end', () => {
    const a = P(0, 0, 0)
    const b = P(2, 3, 0)
    const vs = viaPoints(a, b, 'y')
    expect(vs.map(key)).not.toContain(key(a))
    expect(vs.map(key)).not.toContain(key(b))
    // Climbing: the corner at b's height comes first.
    expect(vs[0]).toEqual(P(0, 3, 0))
    // Lifts above the higher end.
    expect(vs.map(key)).toContain(key(P(0, 4, 0)))
    expect(vs.map(key)).toContain(key(P(2, 5, 0)))
  })

  it('viaOf: null via for a clear hop, a via when one point round is clear', () => {
    expect(viaOf(P(0, 0, 0), P(3, 0, 0), boxes([]), 'y')).toEqual({ via: null })
    const way = viaOf(P(0, 0, 0), P(2, 0, 2), boxes([[1, 0, 1]]), 'y')
    expect(way?.via).not.toBeNull()
  })

  it('cornerPaths: every axis order, up first', () => {
    const paths = cornerPaths(P(0, 0, 0), P(1, 1, 1), 'y')
    expect(paths).toHaveLength(6)
    expect(paths[0][0]).toEqual(P(0, 1, 0))
  })
})

describe('anchorPath: a fall or a ride’s way, string-pulled', () => {
  it('a straight fall is one hop, to where it lands', () => {
    const pts = [P(0, -1, 0), P(0, -2, 0), P(0, -3, 0)]
    expect(anchorPath(P(0, 0, 0), pts, boxes([]), 'y')).toEqual([P(0, -3, 0)])
  })

  it('off a ledge and down: round the ledge’s edge, never through it', () => {
    // A ledge you stand on (cells y 0 below you, x 0..2) and the fall beyond it.
    const ledge: Array<[number, number, number]> = [[0, -1, 0], [1, -1, 0], [2, -1, 0], [0, -2, 0], [1, -2, 0], [2, -2, 0], [0, -3, 0], [1, -3, 0], [2, -3, 0]]
    const clear = boxes(ledge)
    const pts = [P(1, 0, 0), P(2, 0, 0), P(3, 0, 0), P(3, -1, 0), P(3, -2, 0), P(3, -3, 0), P(3, -4, 0)]
    const hops = anchorPath(P(0, 0, 0), pts, clear, 'y')
    expect(hops[hops.length - 1]).toEqual(P(3, -4, 0))
    let from = P(0, 0, 0)
    for (const to of hops) { expect(clear(from, to)).toBe(true); from = to }
    // Along the top, then down past the edge: two hops, not seven.
    expect(hops.length).toBeLessThanOrEqual(3)
  })

  it('counts a step with no clear way, and still ends where the walker is', () => {
    resetAnchorMisses()
    const hops = anchorPath(P(0, 0, 0), [P(1, 1, 1)], () => false, 'y')
    expect(hops).toEqual([P(1, 1, 1)])
    expect(anchorMisses()).toBe(1)
    resetAnchorMisses()
  })

  it('a way that comes back to its start is no hop', () => {
    expect(anchorPath(P(0, 0, 0), [P(1, 0, 0), P(0, 0, 0)], boxes([]), 'y')).toEqual([])
  })
})
