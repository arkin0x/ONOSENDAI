/**
 * spriteFlock.ts - the lights of one sprite, flocking round its centre
 * (DECK-0011 §6). Look only: nothing a sighting, a first or a bookmark reads.
 * No three and no browser here, so a test can hold the table.
 *
 * Everything is in units of the sprite's body radius rho, relative to its
 * centre, so a legend's swarm is a homebody's at its own scale. The centre's
 * own drift is added by whoever draws (the lights ride the centre).
 */

/** §6's table. */
export const STEP_HZ = 30
export const STEP_S = 1 / STEP_HZ
export const NEIGHBOUR = 0.6
export const SEPARATION = 0.25
export const W_SEPARATION = 1.5
export const W_ALIGNMENT = 1.0
export const W_COHESION = 0.8
export const TETHER = 0.8
export const TETHER_SPRING = 2.0
export const DAMPING = 0.985
/** One light: its brightness breathes on this cycle, seconds. */
export const BREATH_S = 4
/** §2 LIGHTS, by the top three bits of genome byte 4. */
export const LIGHTS = [1, 1, 2, 3, 5, 8, 13, 21] as const
/**
 * Look only, and not in §6's table: a slow turning push on each light, rho a second squared. The table has no
 * source of energy (damping takes 36% of a light's speed a second and nothing gives any back), so a flock run by it
 * alone comes to rest in 10 to 20 seconds. Nothing a sighting, a first or a bookmark reads is touched by it.
 */
export const STIR = 0.35
/** The domain of a sprite's starting shape (§6). */
export const SHAPE_DOMAIN = 'CYBERSPACE_SPRITE_LIGHTS_DRAFT'

/** At most this many steps are caught up in one frame; a longer gap is dropped (the flock keeps no history). */
export const MAX_CATCH_UP = 4

export interface Flock {
  n: number
  /** Offsets from the centre, in rho: x, y, z per light. */
  pos: Float32Array
  /** Velocities relative to the centre, rho a second. */
  vel: Float32Array
  /** The offsets one step ago, for drawing between steps. */
  prev: Float32Array
  /** Speed limit, rho a second: reach_q / 128. */
  maxSpeed: number
  /** Seconds owed to the fixed step. */
  owed: number
  /** Steps taken since the start. */
  steps: number
  /** The look-only stir (STIR): 0 is the table exactly. */
  stir: number
  /** A phase per light for the stir and the looks, 0 to 1, from the boid seed. */
  phase: Float32Array
  acc: Float32Array
}

/**
 * A flock at its starting shape: light j at (b0, b1, b2) / 128 rho, the signed bytes 3j to 3j + 2 of `shape`
 * (shapeBytes). One light sits on the centre.
 */
export function newFlock(n: number, shape: Uint8Array, reachQ: number, boidSeed: number, stir = 0): Flock {
  const pos = new Float32Array(n * 3)
  if (n > 1) for (let i = 0; i < n * 3; i++) pos[i] = ((shape[i] << 24) >> 24) / 128
  const phase = new Float32Array(n)
  let s = boidSeed >>> 0
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0
    phase[i] = (s >>> 8) / 16777216
  }
  return { n, pos, vel: new Float32Array(n * 3), prev: pos.slice(), maxSpeed: reachQ / 128, owed: 0, steps: 0, stir, phase, acc: new Float32Array(n * 3) }
}

/**
 * The bytes a sprite's starting shape is read from (§6): SHA256(SHAPE_DOMAIN || id_bytes), continued in SHA256 of
 * each digest past its 32 bytes, three bytes a light. `hash` is SHA256 (the caller's, so this file imports nothing).
 */
export function shapeBytes(idBytes: Uint8Array, lights: number, hash: (m: Uint8Array) => Uint8Array): Uint8Array {
  const first = new Uint8Array(SHAPE_DOMAIN.length + idBytes.length)
  for (let i = 0; i < SHAPE_DOMAIN.length; i++) first[i] = SHAPE_DOMAIN.charCodeAt(i)
  first.set(idBytes, SHAPE_DOMAIN.length)
  let d = hash(first)
  const out = new Uint8Array(Math.max(1, Math.ceil((lights * 3) / 32)) * 32)
  for (let at = 0; at < out.length; at += 32) {
    out.set(d, at)
    if (at + 32 < out.length) d = hash(d)
  }
  return out
}

/** One fixed step of the table. */
export function stepFlock(f: Flock): void {
  const { n, pos, vel, acc, prev } = f
  prev.set(pos)
  if (n < 2) return
  const t = f.steps * STEP_S
  for (let i = 0; i < n; i++) {
    const ix = i * 3
    const px = pos[ix], py = pos[ix + 1], pz = pos[ix + 2]
    let cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0, k = 0
    for (let j = 0; j < n; j++) {
      if (j === i) continue
      const jx = j * 3
      const dx = pos[jx] - px, dy = pos[jx + 1] - py, dz = pos[jx + 2] - pz
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 > NEIGHBOUR * NEIGHBOUR) continue
      k++
      cx += dx; cy += dy; cz += dz
      ax += vel[jx]; ay += vel[jx + 1]; az += vel[jx + 2]
      if (d2 < SEPARATION * SEPARATION) {
        // Away from it, harder the nearer: a unit vector times how far inside the separation distance it is.
        const d = Math.sqrt(d2) || 1e-4
        const w = (SEPARATION - d) / SEPARATION / d
        sx -= dx * w; sy -= dy * w; sz -= dz * w
      }
    }
    let fx = 0, fy = 0, fz = 0
    if (k > 0) {
      fx = sx * W_SEPARATION + (ax / k - vel[ix]) * W_ALIGNMENT + (cx / k) * W_COHESION
      fy = sy * W_SEPARATION + (ay / k - vel[ix + 1]) * W_ALIGNMENT + (cy / k) * W_COHESION
      fz = sz * W_SEPARATION + (az / k - vel[ix + 2]) * W_ALIGNMENT + (cz / k) * W_COHESION
    }
    const r = Math.sqrt(px * px + py * py + pz * pz)
    if (r > TETHER) {
      const w = (TETHER_SPRING * (r - TETHER)) / r
      fx -= px * w; fy -= py * w; fz -= pz * w
    }
    if (f.stir > 0) {
      // Not in the table (STIR): a slow turning push per light, so the flock never comes to rest.
      const p = f.phase[i] * 6.2831853
      fx += f.stir * Math.sin(t * 0.83 + p * 3.0)
      fy += f.stir * Math.sin(t * 0.61 + p * 5.0 + 1.7)
      fz += f.stir * Math.cos(t * 0.71 + p * 7.0)
    }
    acc[ix] = fx; acc[ix + 1] = fy; acc[ix + 2] = fz
  }
  const max = f.maxSpeed
  for (let i = 0; i < n; i++) {
    const ix = i * 3
    let vx = (vel[ix] + acc[ix] * STEP_S) * DAMPING
    let vy = (vel[ix + 1] + acc[ix + 1] * STEP_S) * DAMPING
    let vz = (vel[ix + 2] + acc[ix + 2] * STEP_S) * DAMPING
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz)
    if (sp > max) { const s = max / sp; vx *= s; vy *= s; vz *= s }
    vel[ix] = vx; vel[ix + 1] = vy; vel[ix + 2] = vz
    pos[ix] += vx * STEP_S; pos[ix + 1] += vy * STEP_S; pos[ix + 2] += vz * STEP_S
  }
  f.steps++
}

/** Wall time `dt` seconds on: whole steps taken, and how far into the next one the flock is drawn (0 to 1). */
export function advanceFlock(f: Flock, dt: number): number {
  f.owed += dt
  if (f.owed > MAX_CATCH_UP * STEP_S) f.owed = MAX_CATCH_UP * STEP_S
  while (f.owed >= STEP_S) { stepFlock(f); f.owed -= STEP_S }
  return f.owed / STEP_S
}

/** The one light's breath at wall time `t`: 0.55 to 1 on a 4 second cycle. */
export function breath(t: number, phase = 0): number {
  return 0.775 + 0.225 * Math.sin(((t / BREATH_S) + phase) * 6.2831853)
}

/** Mean speed of the lights, rho a second. */
export function flockSpeed(f: Flock): number {
  let s = 0
  for (let i = 0; i < f.n; i++) s += Math.hypot(f.vel[i * 3], f.vel[i * 3 + 1], f.vel[i * 3 + 2])
  return f.n ? s / f.n : 0
}
