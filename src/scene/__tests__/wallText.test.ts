/**
 * wallText.test.ts - words written on a wall sit still on the wall's own
 * gibsons (scene/wallText.ts; owner, 2026-12-27: "the h13+ boundary walls
 * don't let you look at the text on them directly, or it rearranges the text
 * so it's never in the center of your field of view (reticle)"): the label
 * grid, its pin to the wall whatever the frame's origin, which way the words
 * read, and the shader's nothing-from-the-camera layout.
 */
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { CELL_H, CELL_W, FLIP_HYSTERESIS, WALL_TEXT_GLSL, labelCentre, readsFlipped, wallFlips, wallTextAnchor, wallTextBox } from '../wallText'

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

/** A WALK eye at (0, 1.6, 0) facing -z, tilted down by `downDeg` (walkLookBy(0, 18) in the shots). */
function eye(downDeg: number, yawDeg = 0): PerspectiveCamera {
  const cam = new PerspectiveCamera(70, 1440 / 900, 0.05, 1000)
  cam.position.set(0, 1.6, 0)
  cam.rotation.order = 'YXZ'
  cam.rotation.set(-downDeg * Math.PI / 180, yawDeg * Math.PI / 180, 0)
  cam.updateMatrixWorld()
  return cam
}
const right = (c: PerspectiveCamera): Vector3 => new Vector3().setFromMatrixColumn(c.matrixWorld, 0).normalize()
const up = (c: PerspectiveCamera): Vector3 => new Vector3().setFromMatrixColumn(c.matrixWorld, 1).normalize()
/**
 * How a label reads on screen at the wall point `q` (in front of the camera): its along (u turned by flip x) and up
 * (v turned by flip y) projected. Reads right when the two make a screen frame that is not mirrored and up runs up.
 */
function reads(c: PerspectiveCamera, q: Vector3, u: Vector3, v: Vector3, flip: { x: number; y: number }): { mirrored: boolean; upsideDown: boolean } {
  const s = q.clone().project(c)
  const a = q.clone().addScaledVector(u, (flip.x ? -1 : 1) * 0.01).project(c).sub(s)
  const b = q.clone().addScaledVector(v, (flip.y ? -1 : 1) * 0.01).project(c).sub(s)
  return { mirrored: a.x * b.y - a.y * b.x < 0, upsideDown: b.y < 0 }
}
/** The flips as they were worked before wallFlips: each axis against the camera's right or up alone. */
function oldFlips(flip: { x: number; y: number }, c: PerspectiveCamera, u: Vector3, v: Vector3): void {
  flip.x = readsFlipped(flip.x, u.dot(right(c)))
  flip.y = readsFlipped(flip.y, v.dot(up(c)))
}

describe('which way a patch reads where it is (wallFlips)', () => {
  // The Chunk face at your left as you walk down -z (FACE_AXES x: along z, up y), the patch's centre beside you.
  const U = new Vector3(0, 0, 1), V = new Vector3(0, 1, 0)
  const centre = new Vector3(-2, 0.5, 0)
  const ahead = new Vector3(-2, 1.2, -3)

  it('the repro: a wall you look along kept the survey\'s flip and read mirrored; now it never does', () => {
    const c = eye(18)
    // Back home the wall's along axis is square to the camera's right: the old test answered neither way and kept
    // whatever the slot held (the survey's orbit, another face), and one of the two reads mirrored.
    const held = [0, 1].map((x) => { const f = { x, y: 0 }; oldFlips(f, c, U, V); return f })
    expect(held.map((f) => f.x)).toEqual([0, 1])
    expect(held.map((f) => reads(c, ahead, U, V, f).mirrored)).toEqual([true, false])
    for (const was of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]) {
      const flip = { ...was }
      wallFlips(flip, U, V, centre.clone().sub(c.position), right(c), up(c))
      expect(reads(c, ahead, U, V, flip)).toEqual({ mirrored: false, upsideDown: false })
    }
  })

  it('the wall on your right, and seen from its other side, read right too', () => {
    const c = eye(18)
    for (const x of [2, -2]) for (const uz of [1, -1]) {
      const u = new Vector3(0, 0, uz)
      const flip = { x: 1, y: 1 }
      wallFlips(flip, u, V, new Vector3(x, 0.5, 0).sub(c.position), right(c), up(c))
      expect(reads(c, new Vector3(x, 1.2, -3), u, V, flip)).toEqual({ mirrored: false, upsideDown: false })
    }
  })

  it('the floor under a level eye reads far side up, whatever was left in the slot', () => {
    const c = eye(0)
    const u = new Vector3(1, 0, 0), v = new Vector3(0, 0, 1)
    for (const was of [{ x: 0, y: 0 }, { x: 1, y: 1 }]) {
      const flip = { ...was }
      wallFlips(flip, u, v, new Vector3(0, 0, 0).sub(c.position), right(c), up(c))
      expect(reads(c, new Vector3(0.5, 0, -3), u, v, flip)).toEqual({ mirrored: false, upsideDown: false })
    }
  })

  it('a wall straight ahead reads as it always did, and a mirrored frame (ViewAxes dir -1) changes nothing', () => {
    for (const yaw of [0, 30, -30]) {
      const c = eye(18, yaw)
      for (const u of [new Vector3(1, 0, 0), new Vector3(-1, 0, 0)]) {
        const flip = { x: 0, y: 0 }
        wallFlips(flip, u, V, new Vector3(0, 0.5, -4).sub(c.position), right(c), up(c))
        const old = { x: 0, y: 0 }
        oldFlips(old, c, u, V)
        expect(flip).toEqual(old)
        expect(reads(c, new Vector3(0, 1.2, -4), u, V, flip)).toEqual({ mirrored: false, upsideDown: false })
      }
    }
  })

  it('held as it was with the eye in the wall\'s plane', () => {
    const c = eye(0)
    const flip = { x: 1, y: 0 }
    wallFlips(flip, new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -3), right(c), up(c))
    expect(flip).toEqual({ x: 1, y: 0 })
  })
})

describe('nothing from the camera', () => {
  it('the layout reads no eye, no line of sight, no aim: a label never moves or fades for where you look', () => {
    expect(WALL_TEXT_GLSL).not.toMatch(/uEye|uLook|uAim|acos|cameraPosition/)
  })
})
