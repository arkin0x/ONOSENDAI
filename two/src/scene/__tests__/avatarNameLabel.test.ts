/**
 * avatarNameLabel.test.ts: the name over someone's avatar sits over the
 * top of what it wears (owner, 2026-11-30: "it's overlapping people with
 * custom avatars taller than 1 gibson"), measured once per model; the
 * marker's name keeps its place.
 *
 * The label's own rule (WorldLabel `clear` with the thing itself) is
 * pointsTopPx plus LABEL_GAP_PX: run here through real three objects, a
 * camera placed as Cyberspace TV places it (above, looking down at the
 * avatar from a few cells off), with a synthetic avatar three gibsons tall.
 */
import { describe, expect, it } from 'vitest'
import { Group, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { newShard, vertexAt, type ShardModel } from 'sno-core/shards'
import { NAME_OVER_MARKER, avatarNamePoints, shardCorners } from '../../lib/avatarNameLabel'
import { avatarDrawKept } from '../../lib/avatar'
import { LABEL_GAP_PX } from '../../lib/markerSize'
import { pointsTopPx } from '../WorldLabel'

const C: [number, number, number] = [1, 1, 1]

/** A column `w` across and `h` tall, its feet on the origin, in ticks (120 to a unit). */
function column(w: number, h: number): ShardModel {
  const a = (w * 120) / 2
  const top = h * 120
  const vertices = []
  for (const x of [-a, a]) for (const y of [0, top]) for (const z of [-a, a]) vertices.push(vertexAt([x, y, z], C))
  return { ...newShard('tall'), unit: 0, mode: 'solid', vertices, faces: [[0, 1, 2]] }
}

const H = 720
const W = 1280

/** A camera `dist` cells off, `pitch` degrees above level, `yaw` round, looking at `look`. */
function tvCamera(dist: number, pitchDeg: number, yawDeg: number, look: Vector3): PerspectiveCamera {
  const cam = new PerspectiveCamera(50, W / H, 0.05, 1000)
  const p = (pitchDeg * Math.PI) / 180
  const y = (yawDeg * Math.PI) / 180
  cam.position.set(look.x + dist * Math.cos(p) * Math.sin(y), look.y + dist * Math.sin(p), look.z + dist * Math.cos(p) * Math.cos(y))
  cam.lookAt(look)
  cam.updateMatrixWorld()
  return cam
}

/** How high up the screen a point of the drawn group is, CSS px from the middle. */
function screenY(local: readonly [number, number, number], frame: Object3D, cam: PerspectiveCamera): number {
  const v = new Vector3(...local).applyMatrix4(frame.matrixWorld).project(cam)
  return (v.y * H) / 2
}

/** The avatar as OtherAvatar holds it: the placed group, the drawn group under it (turned), and the label's anchor at the origin. */
function rig(turn?: Quaternion): { drawn: Group; anchor: Object3D } {
  const placed = new Group()
  const drawn = new Group()
  if (turn) drawn.quaternion.copy(turn)
  const anchor = new Object3D()
  placed.add(drawn, anchor)
  placed.updateMatrixWorld(true)
  return { drawn, anchor }
}

const ANGLES: Array<[number, number, number]> = [
  // distance, pitch above level, yaw: a close shot, a usual one, a steep one, a wide one.
  [6, 20, 0], [10, 35, 40], [12, 60, 120], [24, 45, 250], [8, 75, 300],
]

describe('the name over a tall custom avatar', () => {
  const tall = column(1, 3)
  const k = avatarDrawKept(tall, 0, 1).mesh
  const points = avatarNamePoints(tall, { mesh: k })!

  it('is measured to the top of the shape as drawn', () => {
    expect(k).toBe(1)
    const ys = points.map((p) => p[1])
    expect(Math.max(...ys)).toBeCloseTo(3)
    expect(Math.min(...ys)).toBeCloseTo(0)
    // The old fixed height was inside it.
    expect(NAME_OVER_MARKER).toBeLessThan(Math.max(...ys))
  })

  it('takes the drawn scale: at half size its top is half as high', () => {
    const half = avatarNamePoints(tall, { mesh: 0.5 })!
    expect(Math.max(...half.map((p) => p[1]))).toBeCloseTo(1.5)
  })

  it('sits over every corner on screen from Cyberspace TV angles, where the old height overlapped', () => {
    const { drawn, anchor } = rig()
    const PX = 16
    for (const [dist, pitch, yaw] of ANGLES) {
      const cam = tvCamera(dist, pitch, yaw, new Vector3(0, 1.5, 0))
      const top = pointsTopPx(drawn, points, anchor, cam, H)
      const anchorY = screenY([0, 0, 0], anchor.parent!, cam)
      // The label's lowest line, a gap over the measured top.
      const bottom = anchorY + top + LABEL_GAP_PX
      for (const p of points) expect(screenY(p, drawn, cam)).toBeLessThan(bottom)
      // The old rule: the text's middle at 0.9 over the origin, half a line under it.
      const oldBottom = screenY([0, NAME_OVER_MARKER, 0], anchor.parent!, cam) - PX / 2
      const shapeTop = Math.max(...points.map((p) => screenY(p, drawn, cam)))
      expect(oldBottom).toBeLessThan(shapeTop)
    }
  })

  it('follows the drawn turn: laid along a move straight across, it is measured lying down', () => {
    // PATH facing a move along x: the column's up turned onto x.
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2)
    const { drawn, anchor } = rig(turn)
    const cam = tvCamera(10, 30, 0, new Vector3(1.5, 0, 0))
    const top = pointsTopPx(drawn, points, anchor, cam, H)
    const upright = rig()
    const topUp = pointsTopPx(upright.drawn, points, upright.anchor, cam, H)
    expect(top).toBeLessThan(topUp)
    for (const p of points) expect(screenY(p, drawn, cam)).toBeLessThanOrEqual(screenY([0, 0, 0], anchor.parent!, cam) + top + 1e-6)
  })
})

describe('the default avatar', () => {
  it('keeps its name where it always was: no shape to clear for the marker', () => {
    expect(avatarNamePoints(null, 'marker')).toBeNull()
    // A shard shrunk to the marker at this zoom is the marker too.
    expect(avatarNamePoints(column(1, 3), 'marker')).toBeNull()
    // A shard with no points is drawn as the marker.
    expect(avatarNamePoints({ ...newShard('empty'), vertices: [], faces: [] }, { mesh: 1 })).toBeNull()
    expect(NAME_OVER_MARKER).toBe(0.9)
  })
})

describe('the measure is kept per model', () => {
  it('measures a shard once and hands back the same corners while its scale holds', () => {
    const s = column(1, 2)
    expect(shardCorners(s)).toBe(shardCorners(s))
    const a = avatarNamePoints(s, { mesh: 1 })
    expect(avatarNamePoints(s, { mesh: 1 })).toBe(a)
    // A zoom changes the scale: new corners, then kept again.
    const b = avatarNamePoints(s, { mesh: 0.25 })
    expect(b).not.toBe(a)
    expect(avatarNamePoints(s, { mesh: 0.25 })).toBe(b)
    expect(Math.max(...b!.map((p) => p[1]))).toBeCloseTo(0.5)
  })

  it('measures a new model (a changed avatar) afresh', () => {
    const before = column(1, 2)
    const after = column(1, 5)
    expect(Math.max(...shardCorners(before)!.map((p) => p[1]))).toBeCloseTo(2)
    expect(Math.max(...shardCorners(after)!.map((p) => p[1]))).toBeCloseTo(5)
    expect(shardCorners(before)).not.toBe(shardCorners(after))
  })
})
