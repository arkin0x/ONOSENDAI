/**
 * wellPhysics.test.ts - the walker under the wells (DECK-0010 §8.12.6, §8.12.7): the pull's direction toward the
 * centre from every side, the linear falloff and the world's gravity faded under it, wells adding up and cancelling,
 * the plane and the room's wall, the ramps (in and out over 2 s, a strength change a cross-fade), the solid core held
 * and stood on (walked round to its underside), a jump along up, the up eased and held under 1/16 g, and a frame of
 * the field, the step, the up and the wish allocating nothing; and the static grip of a walker standing on a face
 * (owner, 2026-12-19), held unless close to the core, sliding with a little hysteresis, the air unchanged.
 */

import inspector from 'node:inspector'
import { describe, expect, it } from 'vitest'
import type { Position } from '../../space'
import { NOW, RAMP_MS, STAND, W_OUT, WellField, easeUp, turnToward, vec3, type AppliedWell, type V3 } from '../wellField'
import { GRIP_KINETIC, GRIP_STATIC, gripRadius, wellBody, wellJump, wellScratch, wellStandOn, wellStep, wishAcross, type WellBody, type WellStepEnv } from '../wellWalk'
import { UP_HOLD } from '../wellRules'
import { afterFirst } from '../../../test/leastOf'

const BASE: Position = { x: 3n << 12n, y: 2n << 12n, z: 7n << 12n }
const at = (dx: number, dy: number, dz: number): Position => ({ x: BASE.x + BigInt(dx), y: BASE.y + BigInt(dy), z: BASE.z + BigInt(dz) })
const well = (key: string, p: Position, cores = 1, strength = 1, plane: 0 | 1 = 0): AppliedWell => ({ key, at: p, plane, cores, strength })
const DOWN = vec3(0, -1, 0)
const len = (v: V3): number => Math.hypot(v[0], v[1], v[2])
const arr = (v: V3): number[] => [v[0], v[1], v[2]]

/** A field holding `wells` at full strength, anchored at the first well's own gibson unless said. */
function fieldOf(wells: AppliedWell[], anchor: Position = wells[0]?.at ?? at(0, 0, 0)): WellField {
  const f = new WellField()
  f.set(wells, 0, true)
  f.setAnchor(anchor)
  f.io[NOW] = 10_000
  return f
}
const G = (f: WellField, p: V3, plane: 0 | 1 = 0, now = 10_000): { G: V3; W: number } => {
  const out = vec3()
  f.io[NOW] = now
  f.gravityAt(p, plane, DOWN, out)
  return { G: out, W: f.io[W_OUT] }
}

describe('the pull (§8.12.6)', () => {
  it('points at the centre from every side, at 1 g on the core\'s surface at 1x', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000))])
    for (const dir of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.6, 0.8, 0]] as const) {
      const { G: g, W } = G(f, vec3(dir[0], dir[1], dir[2]))
      expect(W).toBeCloseTo(1, 9)
      expect(len(g)).toBeCloseTo(1, 9)
      // Toward the centre: the opposite of where the point is.
      expect(g[0] * dir[0] + g[1] * dir[1] + g[2] * dir[2]).toBeCloseTo(-1, 9)
    }
  })

  it('falls off in a straight line from the core\'s surface to nothing at the radius, the world gravity faded in as it goes', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000), 4, 2)])
    // Four cores: radius 128, core radius 4. Along +X, so the world's -Y is the only other part.
    for (const d of [4, 35, 66, 97, 127.999]) {
      const fall = (128 - d) / 124
      const { G: g, W } = G(f, vec3(d, 0, 0))
      expect(W).toBeCloseTo(Math.min(1, fall), 6)
      expect(g[0]).toBeCloseTo(-2 * fall, 6)
      expect(g[1]).toBeCloseTo(-(1 - Math.min(1, fall)), 6)
    }
    const edge = G(f, vec3(128, 0, 0))
    expect(edge.W).toBe(0)
    expect(arr(edge.G)).toEqual([0, -1, 0])
  })

  it('adds up where wells overlap, and cancels half way between two alike, weightless there', () => {
    const f = fieldOf([well('a', at(1992, 1000, 2000)), well('b', at(2008, 1000, 2000))], at(2000, 1000, 2000))
    const mid = G(f, vec3(0, 0, 0))
    expect(mid.W).toBe(1)
    expect(len(mid.G)).toBeLessThan(1e-9)
    // Three gibsons toward the well at +8: the nearer one wins.
    expect(G(f, vec3(3, 0, 0)).G[0]).toBeGreaterThan(0)
  })

  it('pulls in its own plane only, and never past the room\'s wall', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000))])
    expect(arr(G(f, vec3(0, 10, 0), 1).G)).toEqual([0, -1, 0])
    // A 32-core well 40 gibsons in from the room's low X wall; the walker in the next room 5 gibsons past it.
    const wall = fieldOf([well('w', at(40, 1000, 2000), 32)], at(-5, 1000, 2000))
    expect(G(wall, vec3(0, 0, 0)).W).toBe(0)
    wall.setAnchor(at(0, 1000, 2000))
    expect(G(wall, vec3(0, 0, 0)).W).toBeCloseTo(984 / 992, 9)
  })

  it('is measured in integers first, so a room far out in the lattice pulls as any', () => {
    const far: Position = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }
    const f = fieldOf([well('a', { x: far.x + 2000n, y: far.y + 1000n, z: far.z + 2000n })], { x: far.x + 2000n, y: far.y + 1010n, z: far.z + 2000n })
    const g = G(f, vec3(0, 0, 0))
    expect(g.W).toBeCloseTo(22 / 31, 9)
    expect(g.G[1]).toBeCloseTo(-1, 9)
  })
})

describe('which wells pull the walker, and how hard: kept from its own step (owner, 2026-12-20)', () => {
  it('each well its own s x f, adding up to the very pull that moved it', () => {
    const c = at(2000, 1000, 2000)
    const f = fieldOf([well('a', at(2012, 1000, 2000), 1, 1), well('b', at(1990, 1000, 2000), 2, 1), well('off', at(2000, 1500, 2000), 1, 1)], c)
    const b = body(0, 0, 0)
    wellStep(b, env(f))
    const G = vec3()
    f.gravityAt(vec3(0, 0, 0), 0, vec3(), G)
    expect(f.pulls[0]).toBeGreaterThan(0)
    expect(f.pulls[1]).toBeGreaterThan(0)
    expect(f.pulls[2]).toBe(0)
    // One each way along X.
    expect(f.pulls[0] - f.pulls[1]).toBeCloseTo(G[0], 9)
  })
  it('standing on a core: that core alone', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000), 1, 1), well('b', at(2010, 1000, 2000), 2, 1)], at(2000, 1000, 2000))
    const b = body(0, 1.5, 0)
    for (let i = 0; i < 600; i++) wellStep(b, env(f))
    expect(b.onCore).toBe(true)
    expect(f.keyOf(b.core) === 'a' ? [f.pulls[0] > 0, f.pulls[1]] : [f.pulls[1] > 0, f.pulls[0]]).toEqual([true, 0])
  })
})

describe('the ramps (§8.12.6)', () => {
  it('brings a new well in over 2 s and takes one out over 2 s', () => {
    const f = new WellField()
    f.set([well('a', at(2000, 1000, 2000))], 0)
    f.setAnchor(at(2000, 1000, 2000))
    const p = vec3(1, 0, 0)
    expect(G(f, p, 0, 0).W).toBe(0)
    expect(G(f, p, 0, RAMP_MS / 2).W).toBeCloseTo(0.5, 9)
    expect(G(f, p, 0, RAMP_MS).W).toBeCloseTo(1, 9)
    f.set([], RAMP_MS)
    expect(G(f, p, 0, RAMP_MS * 1.5).W).toBeCloseTo(0.5, 9)
    expect(G(f, p, 0, RAMP_MS * 2).W).toBe(0)
    // Gone once it is out: the next change lets it go.
    f.set([], RAMP_MS * 2)
    expect(f.n).toBe(0)
  })

  it('a strength change fades the old out while the new comes in: W stays whole on the core, the pull moves smoothly', () => {
    const f = fieldOf([well('a1', at(2000, 1000, 2000), 1, 1)])
    f.set([well('a2', at(2000, 1000, 2000), 1, 2)], 1000)
    const p = vec3(1, 0, 0)
    for (const t of [1000, 1500, 2000, 2500, 3000]) {
      const { G: g, W } = G(f, p, 0, t)
      expect(W).toBeCloseTo(1, 9)
      expect(-g[0]).toBeCloseTo(1 + (t - 1000) / RAMP_MS, 9)
    }
  })

  it('applies a well at once when the room\'s wells are already held (instant), and the walker\'s movement starts none', () => {
    const f = new WellField()
    f.set([well('a', at(2000, 1000, 2000))], 5000, true)
    f.setAnchor(at(2000, 1000, 2000))
    expect(G(f, vec3(1, 0, 0), 0, 5000).W).toBe(1)
    f.setAnchor(at(2003, 1000, 2000))
    expect(G(f, vec3(0, 0, 0), 0, 5000).W).toBeCloseTo(29 / 31, 9)
  })
})

/** A body standing still at (x, y, z), its up world up. */
const body = (x: number, y: number, z: number): WellBody => { const b = wellBody(); b.p[0] = x; b.p[1] = y; b.p[2] = z; return b }
const env = (field: WellField, wish: V3 = vec3()): WellStepEnv => ({ field, plane: 0, dt: 1 / 60, down: DOWN, g: 66.67, wish, accel: 60, decel: 80, airAccel: 30, airDecel: 8 })
const EASE = { dt: 1 / 60, tau: 0.1 }
/** Steps of 1/60 s, the up eased as the walk eases it. */
function run(b: WellBody, e: WellStepEnv, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    wellStep(b, e)
    easeUp(b.up, wellScratch.G, EASE)
  }
}

describe('the walker (§8.12.7)', () => {
  it('falls onto the core and stands on its surface, wherever it starts: above, below, beside', () => {
    for (const start of [[0, 8, 0], [0, -8, 0], [8, 0, 0], [-5, 5, 5]]) {
      const f = fieldOf([well('a', at(2000, 1000, 2000), 1, 1)])
      const b = body(start[0], start[1], start[2])
      run(b, env(f), 8)
      expect(len(b.p)).toBeCloseTo(1 + STAND, 6)
      expect(b.grounded).toBe(true)
      // Up points away from the centre: under the core it is world -Y.
      const out = arr(b.p).map((c) => c / len(b.p))
      expect(b.up[0] * out[0] + b.up[1] * out[1] + b.up[2] * out[2]).toBeGreaterThan(0.99)
    }
  })

  it('walks right round a tiny planet, over its underside, never sinking in or flying off, even faster than it could orbit', () => {
    // One core at 1x: a planet 2 gibsons across, round which a body orbits at about 8 gibsons a second.
    const f = fieldOf([well('a', at(2000, 1000, 2000), 1, 1)])
    const b = body(0, 1 + STAND, 0)
    b.grounded = true
    const e = env(f)
    const fwd = vec3(1, 0, 0)
    const right = vec3(0, 0, 1)
    let lowest = Infinity
    for (let t = 0; t < 8; t += 1 / 60) {
      // Forward is the way the walker goes round (up x the planet's axis, +Z), laid across up, 6 gibsons a second.
      fwd[0] = b.up[1]; fwd[1] = -b.up[0]; fwd[2] = 0
      wishAcross({ forward: fwd, right, up: b.up, fwd: 1, strafe: 0, speed: 9.5 }, e.wish)
      wellStep(b, e)
      easeUp(b.up, wellScratch.G, EASE)
      lowest = Math.min(lowest, b.p[1])
      expect(len(b.p)).toBeGreaterThan(1 + STAND - 1e-6)
      expect(len(b.p)).toBeLessThan(1 + STAND + 0.05)
      expect(b.grounded).toBe(true)
    }
    // It went under the core: its feet were below the centre, standing on the underside.
    expect(lowest).toBeLessThan(-0.99)
  })

  it('jumps along up from the core, and only from the ground', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000), 1, 1)])
    const b = body(1 + STAND, 0, 0)
    b.up[0] = 1; b.up[1] = 0
    run(b, env(f), 0.5)
    expect(b.grounded).toBe(true)
    expect(wellJump(b, 25.8)).toBe(true)
    // Along up, which stands straight out from the core.
    expect(b.v[0]).toBeGreaterThan(25)
    expect(Math.abs(b.v[1]) + Math.abs(b.v[2])).toBeLessThan(1e-6)
    expect(wellJump(b, 25.8)).toBe(false)
  })
})

describe('the core you stand on holds you alone (§8.12.7; owner\'s play test of 2026-12-18)', () => {
  // Three wells of 4 cores at 1x in a row within one chunk (x 1984 to 2015), the anchor at the first's centre: cores of
  // radius 4, 12 gibsons apart, so on A's side facing them B and C together pull harder than A (about 0.84 g away).
  const three = (): WellField => fieldOf([
    well('a', at(1988, 1000, 2000), 4, 1), well('b', at(2000, 1000, 2000), 4, 1), well('c', at(2012, 1000, 2000), 4, 1),
  ])
  const R = 4 + STAND
  const near = (b: WellBody, cx: number, cy: number): number => Math.hypot(b.p[0] - cx, b.p[1] - cy, b.p[2])

  it('standing on one core: it stays put, walking right round it, however the others pull', () => {
    const f = three()
    // Set down on A's side facing B and C, where their sum used to pull it off.
    const b = body(R * 0.95, 0, 0)
    const sum = vec3()
    f.gravityAt(vec3(R, 0, 0), 0, DOWN, sum)
    expect(sum[0]).toBeGreaterThan(0.5)
    run(b, env(f), 1)
    expect(b.grounded).toBe(true)
    const onA = b.core
    expect(onA).toBeGreaterThanOrEqual(0)
    const e = env(f)
    const fwd = vec3()
    const right = vec3(0, 0, 1)
    for (let t = 0; t < 20; t += 1 / 60) {
      fwd[0] = b.up[1]; fwd[1] = -b.up[0]; fwd[2] = 0
      wishAcross({ forward: fwd, right, up: b.up, fwd: 1, strafe: 0, speed: 9.5 }, e.wish)
      wellStep(b, e)
      easeUp(b.up, wellScratch.G, EASE)
      expect(b.grounded).toBe(true)
      expect(near(b, 0, 0)).toBeCloseTo(R, 3)
    }
    // Standing still there for a long while: still on it.
    e.wish.fill(0)
    run(b, e, 30)
    expect(b.core).toBe(onA)
    expect(near(b, 0, 0)).toBeCloseTo(R, 3)
  })

  it('a jump from it is caught by the wells\' sum, and landing on another core holds the walker there', () => {
    const f = three()
    const b = body(R * 0.95, 0, 0)
    run(b, env(f), 1)
    const onA = b.core
    expect(onA).toBeGreaterThanOrEqual(0)
    expect(near(b, 0, 0)).toBeCloseTo(R, 3)
    // Up along +X, toward B: the jump leaves A and the sum takes over.
    expect(wellJump(b, 4)).toBe(true)
    expect(b.core).toBe(-1)
    let landed = -1
    for (let t = 0; t < 10 && landed < 0; t += 1 / 60) {
      wellStep(b, env(f))
      easeUp(b.up, wellScratch.G, EASE)
      if (b.grounded) landed = b.core
    }
    expect(landed).toBeGreaterThanOrEqual(0)
    expect(landed).not.toBe(onA)
    expect(near(b, 12, 0)).toBeCloseTo(R, 3)
    // Held there now, as on A.
    run(b, env(f), 10)
    expect(b.core).toBe(landed)
    expect(near(b, 12, 0)).toBeCloseTo(R, 3)
  })

  it('walking off a core onto a face, or the core gone: the sum again', () => {
    const f = three()
    const b = body(R * 0.95, 0, 0)
    run(b, env(f), 1)
    expect(b.core).toBeGreaterThanOrEqual(0)
    // A taken out of the field: the lock lets go and the sum pulls.
    f.set([well('b', at(2000, 1000, 2000), 4, 1), well('c', at(2012, 1000, 2000), 4, 1)], 10_000, true)
    f.setAnchor(at(1988, 1000, 2000))
    run(b, env(f), 0.1)
    expect(near(b, 0, 0)).toBeGreaterThan(R + 0.01)
  })

  it('one well alone: the same as before (its pull alone is the sum on its core)', () => {
    const f = fieldOf([well('a', at(2000, 1000, 2000), 1, 1)])
    const b = body(0, 1 + STAND, 0)
    run(b, env(f), 1)
    expect(b.core).toBe(0)
    expect(b.grounded).toBe(true)
    const pulled = vec3()
    f.gravityAt(b.p, 0, DOWN, pulled)
    wellStep(b, env(f))
    for (let i = 0; i < 3; i++) expect(wellScratch.G[i]).toBeCloseTo(pulled[i], 9)
  })
})

describe('the lock, found by the well and the nearest core (review of #1345)', () => {
  it('overlapping cores: the walker stands on the nearest, whatever the slots\' order', () => {
    // A big core and a small one sunk into its side; the point just inside both, nearer the small one's surface.
    const big = well('big', at(2000, 1000, 2000), 4, 1)
    const small = well('small', at(2004, 1001, 2000), 1, 1)
    const picked: string[] = []
    for (const order of [[big, small], [small, big]]) {
      const f = fieldOf(order, at(2000, 1000, 2000))
      const p = vec3(3.6, 1.2, 0)
      const n = vec3()
      expect(f.holdOutOfCores(p, 0, vec3(0, 1, 0), n)).toBeGreaterThan(0)
      const gap = (cx: number, cy: number, rc: number): number => Math.abs(Math.hypot(p[0] - cx, p[1] - cy, p[2]) - (rc + STAND))
      const nearest = gap(4, 1, 1) < gap(0, 0, 4) ? 'small' : 'big'
      expect(f.keyOf(f.heldCore)).toBe(nearest)
      picked.push(nearest)
      // The normal is that core's, out through the point.
      const [cx, cy] = nearest === 'small' ? [4, 1] : [0, 0]
      const d = Math.hypot(p[0] - cx, p[1] - cy, p[2])
      expect(n[0]).toBeCloseTo((p[0] - cx) / d, 9)
      expect(n[1]).toBeCloseTo((p[1] - cy) / d, 9)
    }
    // Either order, the same core: not the last slot's.
    expect(picked[0]).toBe(picked[1])
  })

  it('after the field\'s slots move, the lock keeps to its own well, not whatever took its slot', () => {
    const a = well('a', at(1988, 1000, 2000), 4, 1)
    const bw = well('b', at(2000, 1000, 2000), 4, 1)
    const c = well('c', at(2012, 1000, 2000), 4, 1)
    const f = fieldOf([a, bw, c], at(1988, 1000, 2000))
    // Standing on B's top (B is slot 1).
    const b = body(12, 4 + STAND, 0)
    run(b, env(f), 1)
    expect(b.core).toBe(1)
    expect(f.keyOf(b.core)).toBe('b')
    // A taken out at once, then the field set again: its slot gone, B moves to slot 0 and C to slot 1.
    f.set([bw, c], 10_000, true)
    f.set([bw, c], 10_000 + RAMP_MS + 1, true)
    f.io[NOW] = 10_000 + RAMP_MS + 1
    expect(f.keyOf(1)).toBe('c')
    wellStep(b, env(f))
    // Still B, at its new slot, and pulled toward B's centre (straight down from its top), never toward C.
    expect(f.keyOf(b.core)).toBe('b')
    expect(b.core).toBe(0)
    expect(wellScratch.G[1]).toBeLessThan(-0.9)
    expect(Math.abs(wellScratch.G[0])).toBeLessThan(0.05)
  })
})

describe('the up (§8.12.7)', () => {
  it('eases toward -G over about 0.4 s, along the shortest arc', () => {
    const up = vec3(0, 1, 0)
    const g = vec3(-1, 0, 0)
    easeUp(up, g, { dt: 0.1, tau: 0.1 })
    // About 63% of the way after one time constant: 90 degrees x 0.63.
    expect(Math.acos(up[1])).toBeCloseTo((Math.PI / 2) * (1 - Math.exp(-1)), 6)
    expect(up[2]).toBeCloseTo(0, 9)
    for (let i = 0; i < 18; i++) easeUp(up, g, EASE)
    expect(up[0]).toBeGreaterThan(0.99)
  })

  it('holds its last value under 1/16 g, as at a weightless point', () => {
    const up = vec3(0, 0, 1)
    expect(easeUp(up, vec3(UP_HOLD * 0.99, 0, 0), { dt: 1, tau: 0.1 })).toBe(true)
    expect(arr(up)).toEqual([0, 0, 1])
    expect(easeUp(up, vec3(-UP_HOLD * 1.01, 0, 0), { dt: 1, tau: 0.1 })).toBe(false)
    expect(up[0]).toBeGreaterThan(0.99)
  })

  it('turns half way round without a jump, even from straight up to straight down', () => {
    const up = vec3(0, 1, 0)
    turnToward(up, Float64Array.of(0, -1, 0, 0.5))
    expect(len(up)).toBeCloseTo(1, 9)
    expect(up[1]).toBeCloseTo(0, 6)
  })
})

describe('static grip on a face (owner, 2026-12-19: "under a certain threshold I shouldn\'t be moving")', () => {
  const C = at(2000, 1000, 2000)
  /**
   * Steps of 1/60 s on a floor at height `y` (from the first well's centre), as the walk holds a block's face
   * (store/walkFluid.ts wellSubstep): the point kept on it, the speed into it stopped, stood on (wellStandOn) while G
   * presses the walker into it. `each` sees the body after every step.
   */
  function onFloor(b: WellBody, e: WellStepEnv, seconds: number, y = 0, each?: (b: WellBody) => void): void {
    for (let t = 0; t < seconds; t += 1 / 60) {
      wellStep(b, e)
      if (b.p[1] <= y) { b.p[1] = y; if (b.v[1] < 0) b.v[1] = 0 }
      if (b.p[1] <= y + 1e-6 && wellScratch.G[1] < 0) wellStandOn(b, 1, -1)
      easeUp(b.up, wellScratch.G, EASE)
      each?.(b)
    }
  }
  /** A walker standing still on the floor at (x, y, z). */
  const standing = (x: number, y = 0, z = 0): WellBody => { const b = body(x, y, z); wellStandOn(b, 1, -1); return b }
  const fromCentre = (b: WellBody): number => Math.hypot(b.p[0], b.p[1], b.p[2])

  it('the grip radius: about the inner quarter at 1x, nearer at 0.5x, farther at 2x, the same share of every well', () => {
    for (const cores of [1, 2, 4, 8, 16, 32]) {
      const R = 32 * cores
      expect(gripRadius(cores, 0.5) / R).toBeCloseTo(1 / 32 + (31 / 32) * (0.5 / 3.5), 9)
      expect(gripRadius(cores, 1) / R).toBeCloseTo(1 / 32 + (31 / 32) * 0.25, 9)
      expect(gripRadius(cores, 2) / R).toBeCloseTo(1 / 32 + (31 / 32) * 0.4, 9)
    }
    // 0.17 R, 0.27 R and 0.42 R; the slide stops a little farther out (GRIP_KINETIC).
    expect(gripRadius(1, 0.5) / 32).toBeCloseTo(0.1696, 3)
    expect(gripRadius(1, 1) / 32).toBeCloseTo(0.2734, 3)
    expect(gripRadius(1, 2) / 32).toBeCloseTo(0.4188, 3)
    for (const s of [0.5, 1, 2]) expect(gripRadius(1, s, GRIP_KINETIC)).toBeGreaterThan(gripRadius(1, s, GRIP_STATIC))
  })

  it('half the radius out from a 1x well, standing on the floor: not moved at all over 10 s (nor at 0.5x or 2x)', () => {
    for (const s of [1, 0.5, 2]) {
      const f = fieldOf([well('a', C, 1, s)])
      const b = standing(16)
      onFloor(b, env(f), 10)
      expect(arr(b.p)).toEqual([16, 0, 0])
      expect(len(b.v)).toBe(0)
      expect(b.grounded).toBe(true)
      expect(b.sliding).toBe(false)
      // G still leans toward the core, and the up with it: only the walker's motion along the floor is held.
      expect(wellScratch.G[0]).toBeLessThan(-0.2)
      expect(b.up[0]).toBeGreaterThan(0.2)
    }
  })

  it('0.15 of the radius out from a 1x well: pulled along the floor to the core', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    const b = standing(0.15 * 32)
    onFloor(b, env(f), 0.1)
    expect(b.sliding).toBe(true)
    expect(b.p[0]).toBeLessThan(0.15 * 32)
    onFloor(b, env(f), 3)
    // Against the core, a core radius from its centre.
    expect(fromCentre(b)).toBeCloseTo(1 + STAND, 3)
  })

  it('held just outside the grip radius, pulled just inside it, at every strength and size', () => {
    for (const cores of [1, 8, 32]) for (const s of [0.5, 1, 2]) {
      const f = fieldOf([well('a', C, cores, s)])
      const r = gripRadius(cores, s)
      const out = standing(r * 1.02)
      onFloor(out, env(f), 10)
      expect(out.p[0]).toBe(r * 1.02)
      const inside = standing(r * 0.98)
      onFloor(inside, env(f), 0.05)
      expect(inside.sliding).toBe(true)
      onFloor(inside, env(f), 3)
      expect(fromCentre(inside)).toBeLessThan(r * 0.98 - 0.01 * 32 * cores)
    }
  })

  it('hysteresis: across the edge of the grip, each walker either stays put or slides on in, never back and forth, never a jump', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    const r = gripRadius(1, 1)
    let held = 0
    let slid = 0
    for (let i = 0; i <= 40; i++) {
      const x = r * (0.96 + 0.002 * i)
      const b = standing(x)
      let flips = 0
      let was = b.sliding
      let last = fromCentre(b)
      let lastSpeed = 0
      onFloor(b, env(f), 10, 0, (bb) => {
        // Standing on the core at last ends the slide (it is the core's then): not a flip.
        if (bb.onCore) return
        if (bb.sliding !== was) { flips++; was = bb.sliding }
        // Never back out along the floor, and until it stands on the core the speed never jumps from one step to the next
        // (about 2 gibsons a second a step at most: 1 g and the ground's own push).
        const d = fromCentre(bb)
        expect(d).toBeLessThanOrEqual(last + 1e-9)
        last = d
        const sp = len(bb.v)
        expect(Math.abs(sp - lastSpeed)).toBeLessThan(2.5)
        lastSpeed = sp
      })
      expect(flips).toBeLessThanOrEqual(1)
      if (flips === 0) { expect(b.p[0]).toBe(x); held++ }
      else { expect(fromCentre(b)).toBeCloseTo(1 + STAND, 3); slid++ }
    }
    // Both sides of the edge were tried.
    expect(held).toBeGreaterThan(10)
    expect(slid).toBeGreaterThan(10)
  })

  it('hysteresis: between the two radii, a walker standing stays standing and one sliding keeps sliding in', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    const band = (gripRadius(1, 1, GRIP_STATIC) + gripRadius(1, 1, GRIP_KINETIC)) / 2
    const still = standing(band)
    onFloor(still, env(f), 10)
    expect(still.p[0]).toBe(band)
    // Sliding outward through the band (as if it had been knocked): it keeps sliding, the pull turns it back, and in
    // it goes to the core. No stop and start on the way.
    const sliding = standing(band)
    sliding.sliding = true
    sliding.v[0] = 3
    let stops = 0
    onFloor(sliding, env(f), 4, 0, (bb) => { if (!bb.sliding && !bb.onCore) stops++ })
    expect(stops).toBe(0)
    expect(fromCentre(sliding)).toBeCloseTo(1 + STAND, 3)
    // Past the kinetic radius, a slide stops at once and stays stopped.
    const past = standing(gripRadius(1, 1, GRIP_KINETIC) * 1.05)
    past.sliding = true
    onFloor(past, env(f), 0.1)
    expect(past.sliding).toBe(false)
    const there = past.p[0]
    onFloor(past, env(f), 10)
    expect(past.p[0]).toBe(there)
  })

  it('walking on gripped ground: the walker goes where it is pushed, along the floor, and stops dead when let go', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    const b = standing(20)
    const e = env(f)
    onFloor(b, e, 0.5)
    // Away from the core along +Z, across the leaning up: never lifted off the floor or dug into it.
    wishAcross({ forward: vec3(0, 0, 1), right: vec3(1, 0, 0), up: b.up, fwd: 1, strafe: 0, speed: 6 }, e.wish)
    onFloor(b, e, 1, 0, (bb) => { expect(bb.p[1]).toBe(0); expect(bb.grounded).toBe(true) })
    expect(b.p[2]).toBeGreaterThan(4)
    e.wish.fill(0)
    onFloor(b, e, 1)
    const there = arr(b.p)
    onFloor(b, e, 5)
    expect(arr(b.p)).toEqual(there)
  })

  it('the pull into the floor stays harmless: a core under the floor holds the walker firmer, never sliding it', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    for (const x of [0, 3, 8]) {
      const b = standing(x, 6)
      onFloor(b, env(f), 10, 6)
      expect(arr(b.p)).toEqual([x, 6, 0])
    }
  })

  it('in the air, the whole pull as before: the speed gained is G a step, grip or no grip', () => {
    const f = fieldOf([well('a', C, 1, 1)])
    // No slowing in the air, so the speed is the sum of G over the steps.
    const e: WellStepEnv = { ...env(f), airDecel: 0 }
    const b = body(16, 5, 0)
    // A face it stood on long ago is no grip in the air.
    b.contact[1] = -1
    const sum = vec3()
    const here = vec3()
    for (let i = 0; i < 30; i++) {
      f.gravityAt(b.p, 0, DOWN, here)
      for (let j = 0; j < 3; j++) sum[j] += here[j] * e.g * e.dt
      wellStep(b, e)
      expect(b.grounded).toBe(false)
    }
    for (let j = 0; j < 3; j++) expect(b.v[j]).toBeCloseTo(sum[j], 9)
    expect(b.v[0]).toBeLessThan(-5)
    // Jumping off gripped ground: in the air the pull takes it toward the core at once.
    const g = standing(16)
    onFloor(g, env(f), 1)
    expect(wellJump(g, 20)).toBe(true)
    const vx = g.v[0]
    wellStep(g, { ...env(f), airDecel: 0 })
    expect(g.v[0] - vx).toBeCloseTo(wellScratch.G[0] * 66.67 / 60, 9)
    expect(g.v[0] - vx).toBeLessThan(-0.4)
  })

  it('overlapping wells grip by their summed pull: each alone holds the walker, the two together (their fade of the world\'s gravity summed too) pull it in', () => {
    const a = well('a', C, 1, 1)
    const b2 = well('b', at(2000, 1000, 2001), 1, 1)
    for (const one of [a, b2]) {
      const w = standing(12)
      onFloor(w, env(fieldOf([one], C)), 5)
      expect(w.p[0]).toBe(12)
    }
    const both = standing(12)
    onFloor(both, env(fieldOf([a, b2], C)), 0.5)
    expect(both.p[0]).toBeLessThan(11)
  })
})

describe('no allocation in a frame', () => {
  const post = <T>(s: inspector.Session, method: string, params?: object): Promise<T> =>
    new Promise((resolve, reject) => { s.post(method, params as never, (e, r) => (e ? reject(e) : resolve(r as T))) })
  interface SampledNode { selfSize: number; children: SampledNode[] }
  /** What `fn` allocated in KB, by V8's sampling heap profiler, collected or not (as scene/__tests__/frameAlloc.test.ts). */
  async function allocatedKb(fn: () => void): Promise<number> {
    const s = new inspector.Session()
    s.connect()
    try {
      await post(s, 'HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
      fn()
      const { profile } = await post<{ profile: { head: SampledNode } }>(s, 'HeapProfiler.stopSampling')
      const sum = (n: SampledNode): number => n.selfSize + n.children.reduce((t, c) => t + sum(c), 0)
      return sum(profile.head) / 1024
    } finally { s.disconnect() }
  }

  it('the field, the step, the up and the wish: ten thousand frames of 64 wells allocate next to nothing', async () => {
    const wells = Array.from({ length: 64 }, (_, i) => well(String(i), at(1800 + (i % 8) * 50, 1000, 1800 + Math.floor(i / 8) * 50), 4, 1))
    const f = fieldOf(wells, at(2000, 1000, 2000))
    const b = body(0.5, 3.5, 0.5)
    const e = env(f)
    const ease = { dt: 1 / 120, tau: 0.1 }
    const wish = { forward: vec3(1, 0, 0), right: vec3(0, 0, 1), up: b.up, fwd: 1, strafe: 0.5, speed: 6.5 }
    const anchor = at(2000, 1000, 2000)
    const frame = (i: number): void => {
      f.setAnchor(anchor)
      f.io[NOW] = 10_000 + i
      wishAcross(wish, e.wish)
      wellStep(b, e)
      easeUp(b.up, wellScratch.G, ease)
    }
    // Warm up first, so the JIT's own work is not counted.
    for (let i = 0; i < 50_000; i++) frame(i)
    const kb = await afterFirst(() => allocatedKb(() => { for (let i = 0; i < 10_000; i++) frame(i) }), 64)
    // A few KB of the profiler's own at most, against the megabytes a boxed number a call would make.
    expect(kb).toBeLessThan(64)
  })
})
