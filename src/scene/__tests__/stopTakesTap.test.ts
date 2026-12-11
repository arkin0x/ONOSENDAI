/**
 * stopTakesTap.test.ts - a hyperjump block takes the tap from a shard it stands in (owner, 2026-12-10).
 *
 * In the Cyber City at block 500,000 the block stands inside the plaza tile's and the haze's tap boxes, and a tap on it
 * opened the tile. The block takes the tap when the ray hit its own target and the shard draws nothing in front of it;
 * a wall the ray meets first, outside the block, still takes it; lights and haze round the block do not. Only hyperjump
 * blocks (STOP_TAP), and blocks nearer than the block hide it as they hide everything (TapOccluder.tsx).
 */
import { describe, expect, it } from 'vitest'
import { BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry, Points, PointsMaterial, Ray, Raycaster, Vector3, type Object3D } from 'three'
import { STOP_TAP, solidInFront, stopTakesTap, type TapHit } from '../TapTarget'
import { BLOCKS_TAPS } from '../TapOccluder'

const obj = (userData: Record<string, unknown> = {}): Object3D => ({ userData } as unknown as Object3D)
const stop = (distance: number): TapHit => ({ object: obj({ tapPriority: STOP_TAP, height: 500000 }), distance })
const shardBox = (distance: number): TapHit => ({ object: obj({ tapJudge: () => null, yieldsToStops: true }), distance })
/** Another player's avatar (lines only) or a chest: a tap target that is not a shard's. */
const avatarBox = (distance: number): TapHit => ({ object: obj({ tapJudge: () => null, yieldsToStops: false }), distance })

describe('stopTakesTap', () => {
  it('a block the ray hit, with nothing the shard draws in front of it, takes the tap', () => {
    expect(stopTakesTap([shardBox(2), stop(10)], () => false)).toBe(true)
  })

  it('what the shard draws in front of the block keeps the tap', () => {
    expect(stopTakesTap([shardBox(2), stop(10)], (d) => d > 5)).toBe(false)
  })

  it('no block under the tap: nothing changes', () => {
    expect(stopTakesTap([shardBox(2), { object: obj({ height: 7 }), distance: 4 }], () => false)).toBe(false)
    expect(stopTakesTap([shardBox(2)], () => false)).toBe(false)
  })

  it('a block hidden behind blocks nearer is not under the tap', () => {
    expect(stopTakesTap([{ object: obj({ [BLOCKS_TAPS]: true }), distance: 6 }, stop(10)], () => false)).toBe(false)
  })

  it('an avatar standing at the station (any tap target not a shard\'s) met before the block: no yield, as on v2', () => {
    expect(stopTakesTap([shardBox(2), avatarBox(9), stop(10)], () => false)).toBe(false)
    // One behind the block changes nothing.
    expect(stopTakesTap([shardBox(2), stop(10), avatarBox(12)], () => false)).toBe(true)
  })

  it('asks what the shard draws once, up to the nearest block, however many blocks the ray hit', () => {
    const asked: number[] = []
    expect(stopTakesTap([shardBox(2), stop(10), stop(14), stop(20)], (d) => { asked.push(d); return false })).toBe(true)
    expect(asked).toEqual([10])
  })

  describe('solidInFront: what a shard draws, against a block 20 along the ray', () => {
    const eye = new Vector3(0, 2, 20)
    const block = new Vector3(0, 0, 0)
    const ray = new Ray(eye, block.clone().sub(eye).normalize())
    const d = eye.distanceTo(block) - 0.5
    const r = new Raycaster()
    const shard = (...parts: Object3D[]): Group => { const g = new Group(); g.add(...parts); g.updateMatrixWorld(true); return g }
    const tile = (): Mesh => { const m = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial()); m.rotation.x = -Math.PI / 2; m.position.set(0, -1, -10); return m }
    const wall = (): Mesh => { const m = new Mesh(new BoxGeometry(10, 10, 0.5), new MeshBasicMaterial()); m.position.z = 8; return m }

    it('a tile the block sits on, met only past it, is not in front', () => {
      expect(solidInFront(shard(tile()), ray, d, r)).toBe(false)
      expect(stopTakesTap([shardBox(1), stop(d)], (x) => solidInFront(shard(tile()), ray, x, r))).toBe(true)
    })

    it('a wall between the eye and the block is', () => {
      expect(solidInFront(shard(tile(), wall()), ray, d, r)).toBe(true)
      expect(stopTakesTap([shardBox(1), stop(d)], (x) => solidInFront(shard(tile(), wall()), ray, x, r))).toBe(false)
    })

    it('a lines-only thing round the block (an avatar\'s marker edges) is not solid', () => {
      const edges = new LineSegments(new EdgesGeometry(new BoxGeometry(3, 3, 3)), new LineBasicMaterial())
      expect(solidInFront(shard(edges), ray, d, r)).toBe(false)
    })

    it('cast from `inner` (a chest stood in): a face behind that point but in front of the block is still met', () => {
      // The eye stands inside a box whose near face is behind it; `inner` lies a little ahead of the eye.
      const room = new Mesh(new BoxGeometry(30, 30, 30), new MeshBasicMaterial())
      room.position.z = 10
      const wallAhead = wall()
      const from = eye.clone().addScaledVector(ray.direction, 3)
      expect(solidInFront(shard(room, wallAhead), ray, d, r, from)).toBe(true)
      expect(solidInFront(shard(room), ray, d, r, from)).toBe(false)
    })

    it('lights in front of the block (points) are not', () => {
      const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 1.2, 8, 0.05, 1.2, 8, -0.05, 1.2, 8], 3))
      expect(solidInFront(shard(new Points(g, new PointsMaterial())), ray, d, r)).toBe(false)
    })

    it('leaves the raycaster as it found it but for its ray', () => {
      r.params.Points = { threshold: 3 }
      r.far = 99
      solidInFront(shard(wall()), ray, d, r)
      expect(r.params.Points).toEqual({ threshold: 3 })
      expect(r.far).toBe(99)
    })
  })
})
