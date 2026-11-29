/**
 * compassTerrainSun.test.ts: TERRAIN's black sun keeps its bearing, and where
 * that would put it off the compass it rests on the edge, growing the further
 * off the left or right it would be, up to a cap (arkinox, 2026-11-29: "make
 * the black sun get bigger if it would go out of frame on the left or right of
 * the box so you can still sense where it is even if you cant see the whole
 * thing").
 */

import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { SUN_LAYOUT, SunFrame, TERRAIN_SUN, placeSun, placeTerrainSun, sunFrame, sunInView, type SunParts } from '../Compass3D'

const { cameraDistance: D, halfFovTan: T } = SUN_LAYOUT
const yaw = (deg: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (deg * Math.PI) / 180)
const pitch = (deg: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (deg * Math.PI) / 180)
/** The +Z arrow's direction in the canonical view: into the screen. */
const SUN_DIR = new Vector3(0, 0, -1)
const frameAt = (pose: Quaternion): SunFrame => sunFrame(sunInView(SUN_DIR, pose, new Vector3()), 1, new SunFrame())
const freeX = (pose: Quaternion): number => {
  const v = sunInView(SUN_DIR, pose, new Vector3())
  return (TERRAIN_SUN.at * v.x) / ((D - TERRAIN_SUN.at * v.z) * T)
}

describe('sunFrame', () => {
  it('on the panel: the sun where its bearing puts it, at its own size', () => {
    // Facing it: dead centre.
    const ahead = frameAt(new Quaternion())
    expect(ahead.x).toBeCloseTo(0, 9)
    expect(ahead.y).toBeCloseTo(0, 9)
    expect(ahead.grow).toBe(1)
    // Turned 30 degrees: off centre, still on the panel, its size unchanged, exactly where it projects.
    for (const deg of [30, -30]) {
      const f = frameAt(yaw(deg))
      expect(Math.abs(f.x)).toBeGreaterThan(0.2)
      expect(Math.abs(f.x)).toBeLessThan(TERRAIN_SUN.edge)
      expect(f.x).toBeCloseTo(freeX(yaw(deg)), 9)
      expect(f.grow).toBe(1)
    }
  })

  it('off the left or the right: held on that edge and larger, the larger the further off it would be', () => {
    // Turning left (a positive yaw) swings the sun, ahead of you, round to your right; turning right, to your left.
    let last = 1
    for (const deg of [60, 75, 90]) {
      const f = frameAt(yaw(deg))
      expect(freeX(yaw(deg))).toBeGreaterThan(TERRAIN_SUN.edge)
      expect(f.x).toBeCloseTo(TERRAIN_SUN.edge, 9)
      expect(f.grow).toBeGreaterThan(last)
      last = f.grow
      const g = frameAt(yaw(-deg))
      expect(g.x).toBeCloseTo(-TERRAIN_SUN.edge, 9)
      expect(g.grow).toBeCloseTo(f.grow, 9)
    }
  })

  it('grows no more than the cap, however far off it would be', () => {
    let most = 0
    for (let deg = 0; deg <= 180; deg += 2) {
      const f = frameAt(yaw(deg))
      expect(f.grow).toBeLessThanOrEqual(TERRAIN_SUN.max)
      expect(Math.abs(f.x)).toBeLessThanOrEqual(TERRAIN_SUN.edge + 1e-12)
      most = Math.max(most, f.grow)
    }
    // The cap is reached: a sun well off to the side is as large as it gets.
    expect(most).toBeCloseTo(TERRAIN_SUN.max, 9)
  })

  it('never jumps: the held place and the size meet the free ones at the edge', () => {
    let prev = frameAt(yaw(0))
    for (let deg = 0.25; deg <= 120; deg += 0.25) {
      const f = frameAt(yaw(deg))
      expect(Math.abs(f.x - prev.x)).toBeLessThan(0.03)
      expect(Math.abs(f.grow - prev.grow)).toBeLessThan(0.05)
      prev = Object.assign(new SunFrame(), f)
    }
  })

  it('above or below: held on the edge at its own size', () => {
    for (const deg of [-90, 90]) {
      const f = frameAt(pitch(deg))
      expect(Math.abs(f.y)).toBeCloseTo(TERRAIN_SUN.edge, 9)
      expect(f.x).toBeCloseTo(0, 9)
      expect(f.grow).toBe(1)
    }
  })

  it('writes into the frame it is given', () => {
    const out = new SunFrame()
    expect(sunFrame(new Vector3(0, 0, -1), 1, out)).toBe(out)
  })
})

describe('placeTerrainSun', () => {
  const parts = (): SunParts => ({ group: { position: new Vector3(), quaternion: new Quaternion(), scale: new Vector3() } as never, disc: { opacity: 1 } as never, ring: { opacity: 1, depthTest: true } as never })
  /** Where a point lands on the compass camera's panel for a pose: -1 to 1 across. */
  const onPanel = (p: Vector3, pose: Quaternion): { x: number; y: number } => {
    const eye = new Vector3(0, 0, D).applyQuaternion(pose)
    const v = p.clone().sub(eye).applyQuaternion(pose.clone().invert())
    return { x: v.x / (-v.z * T), y: v.y / (-v.z * T) }
  }

  it('puts the sun where sunFrame says on the panel, and sizes it by the growth', () => {
    for (const deg of [0, 30, 90, -90, 150]) {
      const pose = yaw(deg)
      const p = parts()
      placeTerrainSun(p, SUN_DIR, pose, 1)
      const f = frameAt(pose)
      const at = onPanel((p.group as unknown as { position: Vector3 }).position, pose)
      expect(at.x).toBeCloseTo(f.x, 6)
      expect(at.y).toBeCloseTo(f.y, 6)
    }
    // Off to the side, larger on screen than on the panel (scale over depth, which is size on screen).
    const onScreen = (deg: number): number => {
      const p = parts()
      placeTerrainSun(p, SUN_DIR, yaw(deg), 1)
      return (p.group as unknown as { scale: Vector3 }).scale.x / frameAt(yaw(deg)).depth
    }
    expect(onScreen(90)).toBeGreaterThan(1.5 * onScreen(30))
  })

  it('dims the disc and the ring exactly as the plain compass does', () => {
    for (const deg of [0, 30, 60, 90, 120, 150, 175, 180, 200, 270]) {
      for (const tip of [0, -20, 40]) {
        const pose = yaw(deg).multiply(pitch(tip))
        const t = parts(), p = parts()
        placeTerrainSun(t, SUN_DIR, pose, 1)
        placeSun(p, SUN_DIR, pose)
        expect(t.disc!.opacity).toBeCloseTo(p.disc!.opacity, 12)
        expect(t.ring!.opacity).toBeCloseTo(p.ring!.opacity, 12)
        expect(t.ring!.depthTest).toBe(p.ring!.depthTest)
      }
    }
  })

  it('says the same bearing as the plain compass', () => {
    for (const deg of [0, 45, 90, 135, 180, 270]) {
      const pose = yaw(deg)
      expect(placeTerrainSun(parts(), SUN_DIR, pose, 1)).toBe(placeSun(parts(), SUN_DIR, pose))
    }
  })
})
