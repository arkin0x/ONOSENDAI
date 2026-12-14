/**
 * animFace.test.ts: a path that faces its travel (owner item #55,
 * 2026-12-10: "if I made a car with an animation path it will follow the
 * path and not drive sideways"). `["face", "path"]` or `["face", "upright"]`
 * right after a `path` turns the object's front (§2 -Z) along each leg; a
 * path without it plays exactly as before, and a reader that does not know
 * the entry (sno-core's, today's snocrash) still plays the path.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { readAnim as oldReadAnim } from 'sno-core/anim'
import { composeRender, entryCount, motionPose, newPose, PATH_TURN_SECONDS, phaseAt, readAnim, withAnim, writeEntries, type Motion } from '../anim'
import { carriesWalkers } from '../walkMotion'

/** The matrix the scene draws for `anim` at phases `u` (one per motion). */
function matrixAt(anim: unknown[], u: number[]): Matrix4 {
  const motions = readAnim(anim)
  const poses = motions.map((x, i) => motionPose(x, u[i], newPose()))
  const out = new Array<number>(16)
  composeRender(poses, poses.length, out)
  return new Matrix4().fromArray(out)
}
/** Where the object's front (§2 -Z) and top (+Y) point at phase u, under one motion list. */
function facing(anim: unknown[], u: number | number[]): { front: Vector3; top: Vector3 } {
  const m = matrixAt(anim, Array.isArray(u) ? u : [u])
  return { front: new Vector3(0, 0, -1).transformDirection(m), top: new Vector3(0, 1, 0).transformDirection(m) }
}
const near = (v: Vector3, want: [number, number, number], digits = 6): void => {
  expect(v.x).toBeCloseTo(want[0], digits)
  expect(v.y).toBeCloseTo(want[1], digits)
  expect(v.z).toBeCloseTo(want[2], digits)
}

// A square in the ground plane, four equal legs, a minute round: leg 0 runs from
// the last point to the first (+X), then +Z, -X, -Z.
const SQUARE = ['path', 1, 60, 0, [1200, 0, 0, 1], [1200, 0, 1200, 1], [0, 0, 1200, 1], [0, 0, 0, 1]]
const LEGS: Array<[number, number, number]> = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]]

describe('a car on a square path faces forward on each leg', () => {
  for (const mode of ['path', 'upright'] as const) {
    it(`"${mode}": mid-leg, its front points along the leg and its top stays up`, () => {
      const anim = [SQUARE, ['face', mode]]
      LEGS.forEach((dir, leg) => {
        const { front, top } = facing(anim, (leg + 0.5) / 4)
        near(front, dir)
        near(top, [0, 1, 0])
      })
    })
  }

  it('still travels the same square: the turn is about its own origin, the path moves the origin', () => {
    const plain = matrixAt([SQUARE], [0.375])
    const faced = matrixAt([SQUARE, ['face', 'path']], [0.375])
    const at = (m: Matrix4): Vector3 => new Vector3(0, 0, 0).applyMatrix4(m)
    near(at(faced), [at(plain).x, at(plain).y, at(plain).z])
  })

  it('turns through each corner eased over the half second around it, halfway at the point itself', () => {
    const anim = [SQUARE, ['face', 'path']]
    // At the first corner (u = 1/4, from +X onto +Z) it is halfway round.
    near(facing(anim, 0.25).front, [Math.SQRT1_2, 0, Math.SQRT1_2])
    // A quarter second either side (60 s cycle) it has finished, or not begun.
    const q = (PATH_TURN_SECONDS / 2) / 60
    near(facing(anim, 0.25 - q - 1e-6).front, [1, 0, 0], 3)
    near(facing(anim, 0.25 + q + 1e-6).front, [0, 0, 1], 3)
    // Never a jump: small steps of phase turn it a little at a time, the loop's seam included
    // (a corner's 90 degrees over its 33 steps here, never the whole quarter turn in one).
    let last = facing(anim, 0).front
    for (let k = 1; k <= 4000; k++) {
      const f = facing(anim, (k % 4000) / 4000).front
      expect(f.angleTo(last)).toBeLessThan(0.1)
      last = f
    }
  })

  it('at the loop\'s seam (u = 0, from -Z onto +X) it is halfway too, and the same either side of it', () => {
    const anim = [SQUARE, ['face', 'path']]
    near(facing(anim, 0).front, [Math.SQRT1_2, 0, -Math.SQRT1_2])
    const before = facing(anim, 1 - 1e-9).front, after = facing(anim, 1e-9).front
    expect(before.angleTo(after)).toBeLessThan(1e-6)
  })

  it('run backward, it faces the way it now goes: each leg the other way', () => {
    const back = ['path', -1, 60, 0, [1200, 0, 0, 1], [1200, 0, 1200, 1], [0, 0, 1200, 1], [0, 0, 0, 1]]
    LEGS.forEach((dir, leg) => near(facing([back, ['face', 'path']], (leg + 0.5) / 4).front, [-dir[0], -dir[1], -dir[2]]))
  })

  it('held at a phase (paused, scrubbed), it holds its turn: the pose is the phase\'s alone', () => {
    const anim = [SQUARE, ['face', 'upright']]
    expect(matrixAt(anim, [0.6]).elements).toEqual(matrixAt(anim, [0.6]).elements)
  })

  it('a corner next to a short leg turns within half that leg', () => {
    // A 0.4 s leg: the corners at both its ends share it.
    const quick = ['path', 1, 4, 0, [1200, 0, 0, 9], [1200, 0, 1200, 1]]
    const anim = [quick, ['face', 'upright']]
    // Mid short leg (u = 0.95) it already faces +Z fully.
    near(facing(anim, 0.95).front, [0, 0, 1])
  })
})

describe('UPRIGHT keeps yaw only; ALIGN alone tilts with the leg', () => {
  // Up a ramp along +X and down it again.
  const RAMP = ['path', 1, 20, 0, [1200, 600, 0, 1], [0, 0, 0, 1]]

  it('upright on a slope: top stays +Y, front level along the slope\'s run', () => {
    const { front, top } = facing([RAMP, ['face', 'upright']], 0.25)
    near(top, [0, 1, 0])
    near(front, [1, 0, 0])
  })

  it('path on the same slope: the front points up the slope, the top tilts back', () => {
    const { front, top } = facing([RAMP, ['face', 'path']], 0.25)
    const up = new Vector3(1200, 600, 0).normalize()
    near(front, [up.x, up.y, up.z])
    expect(top.dot(front)).toBeCloseTo(0, 9)
    expect(top.y).toBeGreaterThan(0.79)
    expect(top.x).toBeLessThan(0)
  })
})

describe('a leg straight up or down', () => {
  // +X, then straight up, then +Z, then back down to the start.
  const CLIMB = ['path', 1, 30, 0, [1200, 0, 0, 1], [1200, 1200, 0, 1], [1200, 1200, 1200, 1], [0, 0, 0, 1]]

  it('upright keeps the heading it had on the leg before', () => {
    const { front, top } = facing([CLIMB, ['face', 'upright']], 0.375)
    near(front, [1, 0, 0])
    near(top, [0, 1, 0])
  })

  it('upright, run backward, keeps the heading of the leg before in its own travel', () => {
    const back = ['path', -1, 30, 0, [1200, 0, 0, 1], [1200, 1200, 0, 1], [1200, 1200, 1200, 1], [0, 0, 0, 1]]
    // Backward it comes down the climb after the +Z leg run the other way: -Z.
    near(facing([back, ['face', 'upright']], 0.375).front, [0, 0, -1])
  })

  it('path points its nose up, with its top toward +Z, as an avatar\'s does', () => {
    const { front, top } = facing([CLIMB, ['face', 'path']], 0.375)
    near(front, [0, 1, 0])
    near(top, [0, 0, 1])
  })

  it('a path that only climbs and falls stays unturned upright: it has no heading to keep', () => {
    const lift = ['path', 1, 10, 0, [0, 1200, 0, 1], [0, 0, 0, 1]]
    near(facing([lift, ['face', 'upright']], 0.25).front, [0, 0, -1])
  })

  it('a rest keeps the heading it arrived with', () => {
    // +X, a rest, then back along -X.
    const rest = ['path', 1, 30, 0, [1200, 0, 0, 1], [1200, 0, 0, 1], [0, 0, 0, 1]]
    near(facing([rest, ['face', 'path']], 0.5).front, [1, 0, 0])
  })
})

describe('composed with other motions', () => {
  it('an inner motion turns with it: a slide along the object\'s own X goes sideways to its travel', () => {
    // Mid leg 1 its front, -Z, is turned to +Z: a half turn about +Y, which takes its own +X to -X.
    const anim = [['slide', 'x', 120, 1, 4, 0], SQUARE, ['face', 'upright']]
    const m = matrixAt(anim, [0.25, 0.375])
    const origin = new Vector3(0, 0, 0).applyMatrix4(m)
    const plain = new Vector3(0, 0, 0).applyMatrix4(matrixAt([SQUARE], [0.375]))
    // 120 ticks: one model unit, as the scene draws it.
    near(new Vector3().subVectors(origin, plain), [-1, 0, 0])
  })

  it('an outer turn turns the whole path, facing and all', () => {
    const anim = [SQUARE, ['face', 'path'], ['turn', 'y', 1, 4, 0]]
    const { front } = facing(anim, [0.125, 0.25])
    // Leg 0's +X, turned a quarter about +Y (+Z toward +X, so +X toward -Z).
    near(front, [0, 0, -1])
  })
})

describe('old shards, old readers', () => {
  it('a path with no face entry plays exactly as before: no turn at any phase', () => {
    for (const u of [0, 0.1, 0.25, 0.5, 0.99]) {
      const p = motionPose(readAnim([SQUARE])[0], u, newPose())
      expect(p.full).toBe(false)
      expect(p.axis).toBe(-1)
      const m = matrixAt([SQUARE], [u]).elements
      expect([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
    }
    expect(readAnim([SQUARE])[0].face).toBeUndefined()
  })

  it('a reader that does not know `face` (sno-core\'s, today\'s snocrash) still reads the path, and ignores the entry', () => {
    const old = oldReadAnim([SQUARE, ['face', 'upright']])
    expect(old.map((m) => m.word)).toEqual(['path'])
    expect(old[0].pts).toEqual(readAnim([SQUARE])[0].pts)
  })

  it('which a flag inside the path would not have been: that reader drops the whole path', () => {
    expect(oldReadAnim([[...SQUARE, 'upright']])).toEqual([])
  })
})

describe('reading and writing the entry', () => {
  it('is read onto the path right before it, and nowhere else', () => {
    expect(readAnim([SQUARE, ['face', 'path']])[0].face).toBe('path')
    expect(readAnim([SQUARE, ['face', 'upright']])[0].face).toBe('upright')
    // First, after another motion, after an ignored entry, after another face: ignored.
    expect(readAnim([['face', 'path'], SQUARE]).map((m) => m.face)).toEqual([undefined])
    expect(readAnim([['turn', 'y', 1, 6, 0], ['face', 'path']]).map((m) => m.face)).toEqual([undefined])
    expect(readAnim([SQUARE, ['nope'], ['face', 'path']]).map((m) => m.face)).toEqual([undefined])
    expect(readAnim([SQUARE, ['face', 'upright'], ['face', 'path']])[0].face).toBe('upright')
    // Only the two names, exact.
    for (const bad of [['face', 'Upright'], ['face', ''], ['face', 1], ['face'], ['face', 'path', 1], ['face', 'never']]) {
      expect(readAnim([SQUARE, bad])[0].face).toBeUndefined()
    }
  })

  it('counts as one of the four entries', () => {
    const turn = ['turn', 'y', 1, 6, 0]
    expect(readAnim([turn, turn, turn, SQUARE, ['face', 'path']]).map((m) => m.word)).toEqual(['turn', 'turn', 'turn', 'path'])
    expect(readAnim([turn, turn, turn, SQUARE, ['face', 'path']])[3].face).toBeUndefined()
    expect(entryCount(readAnim([turn, SQUARE, ['face', 'path']]))).toBe(3)
  })

  it('is written right after its path, and withAnim keeps it canonically', () => {
    const m = readAnim([SQUARE, ['face', 'upright']])[0]
    expect(writeEntries(m)).toEqual([SQUARE, ['face', 'upright']])
    const s: ShardModel = { ...newShard('Car'), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }] }
    const { shard } = withAnim(s, [['face', 'path'], ['path', 2, 120, 0, [1200, 0, 0, 2], [0, 0, 0, 2]], ['face', 'path']])
    expect(shard.extra?.anim).toEqual([['path', 1, 60, 0, [1200, 0, 0, 1], [0, 0, 0, 1]], ['face', 'path']])
    expect(withAnim(shard, shard.extra?.anim).shard).toBe(shard)
  })

  it('a facing path turns the object, and WALK still stands a walker on it (every motion does, arkinox 2026-12-13)', () => {
    expect(carriesWalkers(readAnim([SQUARE]))).toBe(true)
    expect(carriesWalkers(readAnim([SQUARE, ['face', 'upright']]))).toBe(true)
  })

  it('the turn is cached per motion object: an edited copy is worked out afresh', () => {
    const m = readAnim([SQUARE, ['face', 'path']])[0]
    const back: Motion = { ...m, c: -1 }
    near(facing([SQUARE, ['face', 'path']], 0.125).front, [1, 0, 0])
    const p = motionPose(back, 0.125, newPose())
    const f = new Vector3(-p.r[2], -p.r[5], -p.r[8])
    near(f, [-1, 0, 0])
  })
})

describe('the spec draft\'s vectors (cyberspace deck-0003-path-facing, sno-reference.py): the nose at Unix times', () => {
  const T0 = 1_795_132_800
  const car = ['path', 1, 20, 0, [1920, 0, 0, 1], [1920, 0, -1920, 1], [0, 0, -1920, 1], [0, 0, 0, 1]]
  const back = ['path', -1, 20, 0, [1920, 0, 0, 1], [1920, 0, -1920, 1], [0, 0, -1920, 1], [0, 0, 0, 1]]
  const ramp = ['path', 1, 20, 0, [1920, 960, 0, 1], [0, 0, 0, 1]]
  const climb = ['path', 1, 20, 0, [1920, 0, 0, 1], [1920, 1920, 0, 1], [1920, 1920, 1920, 1], [0, 0, 0, 1]]
  const short = ['path', 1, 4, 0, [1200, 0, 0, 8], [1200, 0, -1200, 1], [0, 0, 0, 1]]
  const shuttle = ['path', 1, 60, 0, [600, 0, 0, 1], [0, 0, 0, 1]]
  const backShuttle = ['path', -1, 60, 0, [600, 0, 0, 1], [0, 0, 0, 1]]
  const tilted = ['path', 1, 60, 0, [600, 300, 0, 1], [0, 0, 0, 1]]
    const rows: Array<[unknown[], number, [number, number, number], [number, number, number]]> = [
    [[car, ['face', 'path']], T0 + 2.5, [0, 0, -120], [1080, 0, 0]],
    [[car, ['face', 'path']], T0 + 7.5, [0, 0, -120], [1920, 0, -1080]],
    [[car, ['face', 'path']], T0 + 5, [0, 0, -120], [2004.852814, 0, -84.852814]],
    [[car], T0 + 2.5, [0, 0, -120], [960, 0, -120]],
    [[back, ['face', 'path']], T0 + 2.5, [0, 0, -120], [0, 0, -1080]],
    [[ramp, ['face', 'upright']], T0 + 5, [0, 0, -120], [1080, 480, 0]],
    [[ramp, ['face', 'path']], T0 + 5, [0, 0, -120], [1067.331263, 533.665631, 0]],
    [[climb, ['face', 'upright']], T0 + 7.5, [0, 0, -120], [2040, 960, 0]],
    [[climb, ['face', 'path']], T0 + 7.5, [0, 120, 0], [1920, 960, 120]],
    // A short leg narrows its corner on both sides: 0.2 s each side here, not a quarter second.
    [[short, ['face', 'upright']], T0 + 3.125, [0, 0, -120], [1283.998934, 0, -42.757730]],
    // Half turns (the default two-point path) turn left as it travels.
    [[shuttle, ['face', 'upright']], T0 + 30, [0, 0, -120], [600, 0, -120]],
    [[shuttle, ['face', 'upright']], T0, [0, 0, -120], [0, 0, 120]],
    [[shuttle, ['face', 'path']], T0 + 30, [0, 0, -120], [600, 0, -120]],
    [[backShuttle, ['face', 'upright']], T0 + 30, [0, 0, -120], [600, 0, -120]],
    [[tilted, ['face', 'path']], T0 + 30, [0, 0, -120], [600, 300, -120]],
  ]
  for (const [anim, t, p, want] of rows) {
    it(`${JSON.stringify(anim)} at T0 + ${t - T0}: ${JSON.stringify(p)} is drawn at ${JSON.stringify(want)}`, () => {
      const m = matrixAt(anim, readAnim(anim).map((x) => phaseAt(x, t)))
      const v = new Vector3(p[0] / 120, p[1] / 120, p[2] / 120).applyMatrix4(m).multiplyScalar(120)
      near(v, want, 5)
    })
  }
})

describe('a half turn is a tie for the shorter way, so it turns left as it travels', () => {
  const SHUTTLE = ['path', 1, 60, 0, [600, 0, 0, 1], [0, 0, 0, 1]]
  // A quarter second around u = 1/2 (60 s cycle): sample the window.
  const window = (anim: unknown[], from: number, to: number): Vector3[] => {
    const out: Vector3[] = []
    for (let k = 0; k <= 20; k++) out.push(facing(anim, from + ((to - from) * k) / 20).front)
    return out
  }
  for (const mode of ['path', 'upright'] as const) {
    it(`"${mode}": through the corner the front swings by -Z (its left), never by +Z, and the top stays up`, () => {
      const q = 0.25 / 60
      const fronts = window([SHUTTLE, ['face', mode]], 0.5 - q, 0.5 + q)
      near(fronts[0], [1, 0, 0], 9)
      near(fronts[20], [-1, 0, 0], 9)
      for (const f of fronts) expect(f.z).toBeLessThanOrEqual(1e-12)
      for (let k = 0; k <= 20; k++) near(facing([SHUTTLE, ['face', mode]], 0.5 - q + (2 * q * k) / 20).top, [0, 1, 0], 9)
    })
  }
  it('run backward it still turns left as it goes', () => {
    // Backward, it arrives at u = 1/2 going +X (leg 1 run back) and leaves going -X: its left is -Z.
    const back = ['path', -1, 60, 0, [600, 0, 0, 1], [0, 0, 0, 1]]
    const q = 0.25 / 60
    const fronts = window([back, ['face', 'upright']], 0.5 + q, 0.5 - q)
    near(fronts[0], [1, 0, 0], 9)
    near(fronts[20], [-1, 0, 0], 9)
    for (const f of fronts) expect(f.z).toBeLessThanOrEqual(1e-12)
  })
  it('legs only nearly opposite are no tie: the shorter way, here by +Z, not the left', () => {
    // +X, then back toward (1, 0, 1): a hair more than a half turn the left way, so it goes right.
    const near180 = ['path', 1, 60, 0, [600, 0, 0, 1], [1, 0, 1, 1], [0, 0, 0, 1]]
    expect(facing([near180, ['face', 'upright']], 1 / 3).front.z).toBeGreaterThan(0.99)
  })
})

