import { describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import {
  advanceFlock, BREATH_S, breath, DAMPING, flockSpeed, LIGHTS, MAX_CATCH_UP, NEIGHBOUR, newFlock, SEPARATION, SHAPE_DOMAIN, shapeBytes, STEP_HZ, STEP_S, stepFlock, STIR,
  TETHER, TETHER_SPRING, W_ALIGNMENT, W_COHESION, W_SEPARATION,
} from '../spriteFlock'
import { LIGHTS as ENGINE_LIGHTS } from '../../../lib/sprites/constants'

const id = (seed: number): Uint8Array => Uint8Array.from({ length: 33 }, (_, i) => (seed * 31 + i * 7) & 255)
const flock = (n: number, seed = 1, reachQ = 255, stir = 0) => newFlock(n, shapeBytes(id(seed), n, sha256), reachQ, seed * 2654435761, stir)
const far = (f: { n: number; pos: Float32Array }): number => {
  let m = 0
  for (let i = 0; i < f.n; i++) m = Math.max(m, Math.hypot(f.pos[i * 3], f.pos[i * 3 + 1], f.pos[i * 3 + 2]))
  return m
}

describe('the flock table (DECK-0011 §6)', () => {
  it('holds the table\'s constants', () => {
    expect(STEP_HZ).toBe(30)
    expect(STEP_S).toBeCloseTo(1 / 30, 12)
    expect([NEIGHBOUR, SEPARATION, W_SEPARATION, W_ALIGNMENT, W_COHESION, TETHER, TETHER_SPRING, DAMPING]).toEqual([0.6, 0.25, 1.5, 1.0, 0.8, 0.8, 2.0, 0.985])
    expect(BREATH_S).toBe(4)
    expect([...LIGHTS]).toEqual([1, 1, 2, 3, 5, 8, 13, 21])
    expect([...LIGHTS]).toEqual([...ENGINE_LIGHTS])
  })

  it('starts every light at the signed bytes of SHA256(domain || id_bytes) over 128, continued in the digest\'s own hash', () => {
    expect(SHAPE_DOMAIN).toBe('CYBERSPACE_SPRITE_LIGHTS_DRAFT')
    const bytes = id(7)
    const first = sha256(new Uint8Array([...new TextEncoder().encode(SHAPE_DOMAIN), ...bytes]))
    const second = sha256(first)
    const shape = shapeBytes(bytes, 21, sha256)
    expect(shape.length).toBe(64)
    expect([...shape.subarray(0, 32)]).toEqual([...first])
    expect([...shape.subarray(32)]).toEqual([...second])
    const f = newFlock(21, shape, 200, 1)
    for (let j = 0; j < 21; j++) for (let a = 0; a < 3; a++) {
      const b = shape[j * 3 + a]
      expect(f.pos[j * 3 + a]).toBeCloseTo((b > 127 ? b - 256 : b) / 128, 6)
    }
    // The same id, the same shape, on every client.
    expect([...flock(8, 3).pos]).toEqual([...flock(8, 3).pos])
    expect([...flock(8, 3).pos]).not.toEqual([...flock(8, 4).pos])
  })

  it('one light sits on the centre and breathes on a 4 second cycle', () => {
    const f = flock(1)
    expect([...f.pos]).toEqual([0, 0, 0])
    for (let i = 0; i < 90; i++) stepFlock(f)
    expect([...f.pos]).toEqual([0, 0, 0])
    expect(breath(0)).toBeCloseTo(breath(4), 6)
    expect(breath(1)).toBeCloseTo(1, 6)
    expect(breath(3)).toBeCloseTo(0.55, 6)
  })

  it('the tether holds every light near the centre, with the stir and without', () => {
    for (const stir of [0, STIR]) for (const n of [2, 3, 5, 8, 13, 21]) for (const seed of [1, 2, 3]) {
      const f = flock(n, seed, 128 + seed * 40, stir)
      let worst = 0
      for (let i = 0; i < 30 * 60; i++) { stepFlock(f); if (i > 30 * 10) worst = Math.max(worst, far(f)) }
      // Within about rho of the centre (§6): the spring starts at 0.8 rho and a light overshoots it a little.
      expect(worst, `n ${n} seed ${seed} stir ${stir}`).toBeLessThan(1.5)
    }
  })

  it('no light is ever faster than rho x reach_q / 128 a second', () => {
    for (const reachQ of [128, 200, 255]) {
      const f = flock(13, 5, reachQ, STIR)
      // A shove far past the limit.
      for (let i = 0; i < f.vel.length; i++) f.vel[i] = (i % 2 ? 9 : -7)
      for (let s = 0; s < 300; s++) {
        stepFlock(f)
        for (let i = 0; i < f.n; i++) expect(Math.hypot(f.vel[i * 3], f.vel[i * 3 + 1], f.vel[i * 3 + 2])).toBeLessThanOrEqual(reachQ / 128 + 1e-5)
      }
      expect(f.maxSpeed).toBe(reachQ / 128)
    }
  })

  it('by the table alone a flock comes to rest; the look-only stir keeps it moving', () => {
    const still = flock(8, 2, 200, 0)
    const stirred = flock(8, 2, 200, STIR)
    for (let i = 0; i < 30 * 40; i++) { stepFlock(still); stepFlock(stirred) }
    expect(flockSpeed(still)).toBeLessThan(0.02)
    expect(flockSpeed(stirred)).toBeGreaterThan(0.05)
    expect(STIR).toBe(0.35)
  })

  it('steps at a fixed 30 a second of wall time, whatever the frame rate, and drops a long gap', () => {
    const a = flock(5, 9, 200, STIR), b = flock(5, 9, 200, STIR)
    for (let i = 0; i < 120; i++) advanceFlock(a, 1 / 60)
    for (let i = 0; i < 60; i++) advanceFlock(b, 1 / 30)
    expect(Math.abs(a.steps - b.steps)).toBeLessThanOrEqual(1)
    expect(a.steps).toBeGreaterThanOrEqual(59)
    const c = flock(5, 9)
    const part = advanceFlock(c, 10)
    expect(c.steps).toBe(MAX_CATCH_UP)
    expect(part).toBeGreaterThanOrEqual(0)
    expect(part).toBeLessThan(1)
  })
})
