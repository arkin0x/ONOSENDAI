/**
 * benchCornerLanding.test.ts - a block built on the workshop's bench and
 * hidden as a "corner" shard lands in the cell the cursor shows, and TURN
 * turns it in place (review of #988, B1).
 *
 * The other corner tests build their cube in the wire's frame. This one
 * builds it the way a person does: the bench's own STAMP, a size-1 block in
 * the cell next to the bench's origin toward +X and the blue arrow (+Z),
 * through useWorkshop.placeStamp. Then it is hidden as the deploy hides it
 * (cornerDeployPoint, turnForDeploy) and drawn as the world draws it
 * (WorldShards placeShard), and compared with the cursor's cell: the block
 * cell (DECK-0009 §2.1) the terrain draws at that coordinate, and the
 * cursor cube's own cell.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { Matrix4, Vector3 } from 'three'
import { flatten, type ShardModel } from 'sno-core/shards'
import { placedPose } from '../../lib/pose'
import { fieldMatrix } from '../TerrainLayer'
import { placeShard } from '../WorldShards'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { aimCentres, cornerDeployPoint, type Position, type ViewAxes } from '../../lib/space'
import { turnForDeploy, type Turns } from '../../lib/turn'
import { originIsCorner } from '../../lib/shardOrigin'
import { useWorkshop } from '../../store/useWorkshop'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
/** The view frame WorldShards draws in by default: render Z is cyberspace -Z. */
const FLIPPED: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } } as ViewAxes

const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
const field = { world: { origin: ORIGIN } } as never
const anchor = { x: ORIGIN.x + 40n, y: ORIGIN.y + 10n, z: ORIGIN.z + 40n }
const D: [number, number, number] = [44, 12, 36]
const G = (k = 0): Position => {
  const s = BigInt(k)
  const a = (v: bigint): bigint => (v >> s) << s
  return { x: a(ORIGIN.x + BigInt(D[0])), y: a(ORIGIN.y + BigInt(D[1])), z: a(ORIGIN.z + BigInt(D[2])) }
}

/** The bench's STAMP: a fresh NEW shard, a size-1 block at the bench's origin, which fills the cell toward +X, +Y and the blue arrow. */
function benchBlock(unit = 0): ShardModel {
  useWorkshop.setState({ shards: [], currentId: null, past: [], future: [], tool: 'stamp', stampKind: 'block', stampSize: 1, stampFacing: 0, stampMode: 'shape', plane: 1, level: 0, color: [1, 1, 1] } as never)
  useWorkshop.getState().create('bench block')
  if (unit) useWorkshop.getState().setUnit(unit)
  useWorkshop.getState().placeStamp([0, 0, 0])
  const s = useWorkshop.getState().current()!
  expect(s.vertices).toHaveLength(8)
  expect(originIsCorner(s)).toBe(true)
  return s
}

/** Where `shard` hidden at `at` is drawn, in render units: low and high corners. */
function drawnBounds(shard: ShardModel, at: Position, scaleExp: number, axes: ViewAxes): [number[], number[]] {
  const p = placeShard({ key: 'k', at, height: 10, plane: 0, shard }, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  const pos = flatten(shard, placedPose(axes)).positions
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let j = 0; j < pos.length; j += 3) for (let i = 0; i < 3; i++) {
    const v = p.centre[i] + pos[j + i] * p.scale
    lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v)
  }
  return [lo, hi]
}

const TURNS: Turns[] = [
  [0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0],
  [1, 0, 0], [2, 0, 0], [3, 0, 0],
  [0, 0, 1], [0, 0, 2], [0, 0, 3],
  [1, 1, 0], [1, 0, 1], [3, 2, 1],
] as Turns[]

beforeEach(() => {
  useWorkshop.setState({ shards: [], currentId: null })
})

describe('a block built on the bench lands in the cursor\'s cell', () => {
  for (const axes of [FLIPPED, AXES]) for (const k of [0, 1, 3]) {
    it(`at step ${k}, ${axes.out.dir === 1 ? 'forward' : 'flipped'} Z: the block fills the cell the cursor shows, and every TURN keeps it there`, () => {
      const scaleExp = k
      useCyberspace.setState({ anchor, scaleExp })
      commitAnchor(anchor)
      commitScale(scaleExp)
      const block = benchBlock(k)
      // Hidden as the deploy hides a corner shard at step k, the cursor inside the step's cell.
      const cursor = { x: G(k).x + BigInt((1 << k) - 1), y: G(k).y, z: G(k).z + BigInt(k ? 1 : 0) }
      const at = cornerDeployPoint(cursor, k, 10)
      // The cell the cursor shows: the block cell (terrain's matrix) spanning 2^k gibsons from G(k).
      const m = fieldMatrix(field, axes, scaleExp, new Matrix4())
      const g = G(k)
      const d = [Number(g.x - ORIGIN.x), Number(g.y - ORIGIN.y), Number(g.z - ORIGIN.z)]
      const s = 2 ** k
      const a = new Vector3(d[0], d[1], d[2]).applyMatrix4(m), b = new Vector3(d[0] + s, d[1] + s, d[2] + s).applyMatrix4(m)
      // And the cursor cube's own cell at this zoom: one render unit about its centre.
      const cell = aimCentres(cursor, alignedOrigin(anchor, scaleExp), scaleExp, axes).cell
      for (const turns of TURNS) {
        const [lo, hi] = drawnBounds(turnForDeploy(block, turns, true), at, scaleExp, axes)
        for (let i = 0; i < 3; i++) {
          const want = `turn ${turns} axis ${i}`
          expect(lo[i] * s, want).toBeCloseTo(Math.min(a.getComponent(i), b.getComponent(i)) * s, 9)
          expect(hi[i] * s, want).toBeCloseTo(Math.max(a.getComponent(i), b.getComponent(i)) * s, 9)
          expect(lo[i], `${want}, cursor cube`).toBeCloseTo(cell[i] - 0.5, 9)
          expect(hi[i], `${want}, cursor cube`).toBeCloseTo(cell[i] + 0.5, 9)
        }
      }
    })
  }
})
