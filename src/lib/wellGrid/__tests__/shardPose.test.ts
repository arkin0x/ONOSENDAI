/**
 * shardPose.test.ts - a shard standing on a gravity well (owner, 2026-12-30: "shards are not acceptable in the current
 * state. they are always Y+ up, not oriented to the gravity well's surface"). The world matrix of a shard at the top,
 * the sides, the underside, a face seam and a cube corner: its +Y out from the centre through its cell, never world Y;
 * right handed (never mirrored); its spin a bearing about that up from the face's own north; its default facing turned
 * to the player in quarter steps; on a moving well, carried with the well's frame.
 */

import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { cellOf, gridOf, neighbour, pointAt, type Cell } from '../wellGrid'
import { facingSpin, shardSpin, wellFrameAt, wellShardMatrix } from '../shardPose'

const g = gridOf(32)!
const N = g.N

const col = (m: number[], c: number): Vector3 => new Vector3(m[4 * c], m[4 * c + 1], m[4 * c + 2])

/** Cells round the sphere: each face's middle, a seam's both sides, a cube corner's three cells. */
const spots: Array<[string, Cell]> = [
  ['top (+y face middle)', { f: 2, i: N / 2, j: N / 2, k: 0 }],
  ['side (+x face middle)', { f: 0, i: N / 2, j: N / 2, k: 0 }],
  ['side (-x face middle)', { f: 1, i: N / 2, j: N / 2, k: 0 }],
  ['side (+z face middle)', { f: 4, i: N / 2, j: N / 2, k: 0 }],
  ['side (-z face middle)', { f: 5, i: N / 2, j: N / 2, k: 0 }],
  ['underside (-y face middle)', { f: 3, i: N / 2, j: N / 2, k: 0 }],
  ['seam, +y side', { f: 2, i: N - 1, j: N / 2, k: 0 }],
  ['seam, the cell across it', neighbour(g, { f: 2, i: N - 1, j: N / 2, k: 0 }, 1, 0)],
  ['seam, three layers up', { f: 2, i: N - 1, j: N / 2, k: 3 }],
  ...[[1, 1, 1], [-1, 1, -1], [1, -1, 1], [-1, -1, -1]].map(([x, y, z]): [string, Cell] => [`cube corner ${x},${y},${z}`, cellOf(g, x * 20 + 0.01, y * 20 + 0.02, z * 20 + 0.03)]),
]

describe('a shard standing on a well', () => {
  for (const [name, c] of spots) {
    it(`${name}: +Y out of the centre through the cell, right handed, foot on the cell's floor, at every spin`, () => {
      const foot = new Vector3(...pointAt(g, c.f, c.i + 0.5, c.j + 0.5, c.k))
      const up = foot.clone().normalize()
      for (const spin of [0, 90, 180, 270, 37]) {
        const m = wellShardMatrix(g, c, spin)
        const x = col(m, 0), y = col(m, 1), z = col(m, 2)
        expect(y.distanceTo(up)).toBeLessThan(1e-9)
        expect(Math.abs(x.length() - 1)).toBeLessThan(1e-9)
        expect(Math.abs(z.length() - 1)).toBeLessThan(1e-9)
        expect(Math.abs(x.dot(y))).toBeLessThan(1e-9)
        expect(Math.abs(z.dot(y))).toBeLessThan(1e-9)
        // Right handed: a shard on a well is the shard on the bench, never its mirror.
        expect(new Matrix4().fromArray(m).determinant()).toBeCloseTo(1, 9)
        expect(new Vector3(m[12], m[13], m[14]).distanceTo(foot)).toBeLessThan(1e-9)
      }
      // Never world Y+ away from the top: on a side it lies along the world's horizontal, under the well it hangs.
      const y0 = col(wellShardMatrix(g, c, 0), 1)
      if (c.f === 0 || c.f === 1 || c.f === 4 || c.f === 5) expect(Math.abs(y0.y)).toBeLessThan(0.75)
      if (c.f === 3) expect(y0.y).toBeLessThan(-0.7)
    })

    it(`${name}: spin is a bearing about up from north, east across the face, north = east x up`, () => {
      const { frame } = wellFrameAt(g, c)
      const east = new Vector3(...frame.east), north = new Vector3(...frame.north), up = new Vector3(...frame.up)
      expect(new Vector3().crossVectors(east, up).distanceTo(north)).toBeLessThan(1e-9)
      // East is the face's across direction at the cell, flattened.
      const across = new Vector3(...pointAt(g, c.f, c.i + 1, c.j + 0.5, c.k)).sub(new Vector3(...pointAt(g, c.f, c.i, c.j + 0.5, c.k)))
      expect(across.sub(up.clone().multiplyScalar(across.dot(up))).normalize().distanceTo(east)).toBeLessThan(1e-9)
      // 0 north, 90 east, 180 south, 270 west: its +Z faces that way, its +X to the right of it.
      const z = (spin: number): Vector3 => col(wellShardMatrix(g, c, spin), 2)
      expect(z(0).distanceTo(north)).toBeLessThan(1e-9)
      expect(z(90).distanceTo(east)).toBeLessThan(1e-9)
      expect(z(180).distanceTo(north.clone().negate())).toBeLessThan(1e-9)
      expect(z(270).distanceTo(east.clone().negate())).toBeLessThan(1e-9)
      expect(col(wellShardMatrix(g, c, 0), 0).distanceTo(east)).toBeLessThan(1e-9)
    })

    it(`${name}: by default it faces the player in quarter steps, its -Z to them, wherever they stand round it`, () => {
      const foot = new Vector3(...pointAt(g, c.f, c.i + 0.5, c.j + 0.5, c.k))
      const { frame } = wellFrameAt(g, c)
      const east = new Vector3(...frame.east), north = new Vector3(...frame.north), up = new Vector3(...frame.up)
      for (let a = 0; a < 360; a += 15) {
        // The player 3 gibsons off round the cell, eye 1.6 up, looking at its foot.
        const r = (a * Math.PI) / 180
        const eye = foot.clone().add(north.clone().multiplyScalar(3 * Math.cos(r))).add(east.clone().multiplyScalar(3 * Math.sin(r))).add(up.clone().multiplyScalar(1.6))
        const sight = foot.clone().sub(eye).normalize()
        const spin = facingSpin(g, c, [sight.x, sight.y, sight.z])
        expect(spin % 90).toBe(0)
        const z = col(wellShardMatrix(g, c, spin), 2)
        const flat = sight.clone().sub(up.clone().multiplyScalar(sight.dot(up))).normalize()
        // Its +Z along the sight within half a quarter: its front, the -Z side, to the player.
        expect(z.dot(flat)).toBeGreaterThanOrEqual(Math.cos(Math.PI / 4) - 1e-9)
      }
      // Looking straight down at it: north.
      expect(facingSpin(g, c, [-up.x, -up.y, -up.z])).toBe(0)
    })
  }

  it('the TURN card\'s quarter turns go on top of the facing, and the spin wraps', () => {
    expect(shardSpin(0, 0)).toBe(0)
    expect(shardSpin(90, 1)).toBe(180)
    expect(shardSpin(270, 1)).toBe(0)
    expect(shardSpin(180, 3)).toBe(90)
  })

  it('at a seam the two cells either side stand on their own ups, and both face the same player the same way within a quarter', () => {
    const a: Cell = { f: 2, i: N - 1, j: N / 2, k: 0 }
    const b = neighbour(g, a, 1, 0)
    expect(b.f).toBe(0)
    const sight = new Vector3(0.3, -0.5, 0.8).normalize()
    for (const c of [a, b]) {
      const up = new Vector3(...wellFrameAt(g, c).frame.up)
      const z = col(wellShardMatrix(g, c, facingSpin(g, c, [sight.x, sight.y, sight.z])), 2)
      const flat = sight.clone().sub(up.clone().multiplyScalar(sight.dot(up))).normalize()
      expect(z.dot(flat)).toBeGreaterThanOrEqual(Math.cos(Math.PI / 4) - 1e-9)
    }
  })

  it('on a moving well it moves and turns with the well\'s frame: its world matrix is the frame\'s times its own', () => {
    const c: Cell = { f: 0, i: 10, j: 50, k: 1 }
    const own = new Matrix4().fromArray(wellShardMatrix(g, c, 90))
    const foot = new Vector3(...pointAt(g, c.f, c.i + 0.5, c.j + 0.5, c.k))
    // The well's frame at two moments of its orbit, and one turned (a frame that turns carries the shard round with it).
    const frames = [
      new Matrix4().makeTranslation(100, -20, 7),
      new Matrix4().makeTranslation(140, -5, -30),
      new Matrix4().makeRotationY(0.7).setPosition(140, -5, -30),
    ]
    for (const f of frames) {
      const world = f.clone().multiply(own)
      const centre = new Vector3().setFromMatrixPosition(f)
      const at = new Vector3().setFromMatrixPosition(world)
      const upWorld = new Vector3().setFromMatrixColumn(world, 1).normalize()
      // Its foot where the cell is now, and its up from the well's centre now through that foot.
      expect(at.distanceTo(foot.clone().applyMatrix4(f))).toBeLessThan(1e-9)
      expect(upWorld.distanceTo(at.clone().sub(centre).normalize())).toBeLessThan(1e-9)
      expect(world.determinant()).toBeCloseTo(1, 9)
    }
  })
})
