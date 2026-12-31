/**
 * viewer.test.ts - live state's joins, each by its number in the design's
 * table (onosendai/ideation/LIVE-STATE-2026-12-21.md, "Test cases"). 32 to 34
 * are the writer's (writer.test.ts), 35's reading half is message.test.ts,
 * 36 is OtherAvatar's own tests, 37 is the preview's (livePractice).
 */
import { describe, expect, it } from 'vitest'
import type { Position } from '../../space'
import { frontOf, topOf, turnBetween, type Vec3 } from '../turn'
import { DELAY, TRIP, EPOCH, FRAME, ORIGIN, holds, near, play, position, walkThrough, type Played, type Pose, type Shot } from './harness'

const RUN = 12.5
const line = walkThrough([[0.5, 0, 0.5], [200.5, 0, 0.5]], RUN, 1_000)
const still = (x = 0.5, y = 0, z = 0.5) => (): Pose => ({ x, y, z })
/** The shot drawn at `ms`. */
const at = (p: Played, ms: number): Shot => p.shots.reduce((a, b) => (Math.abs(b.ms - ms) < Math.abs(a.ms - ms) ? b : a))
const since = (p: Played, from: number, to = Infinity): Shot[] => p.shots.filter((s) => s.ms >= from && s.ms <= to)
const places = (p: Played): number[][] => p.shots.map((s) => [s.x, s.y, s.z])
/** A chain that keeps up well enough for the leash, every 10 s. */
const keeps = (path: (ms: number) => Pose, ms: number) => Array.from({ length: Math.floor(ms / 10_000) + 1 }, (_, i) => ({ ms: i * 10_000, ...path(i * 10_000) }))
/** One wall across x at 10, from z -4 to 6, as tall as anybody jumps. */
const wall = (_o: Position, ax: number, _ay: number, az: number, bx: number, _by: number, bz: number): boolean => {
  if ((ax - 10) * (bx - 10) >= 0) return true
  const z = az + ((bz - az) * (10 - ax)) / (bx - ax)
  return z < -4 || z > 6
}

describe('late, lost and out of order', () => {
  const ms = 26_000
  const on = play({ ms, path: line.at, chain: keeps(line.at, ms) })

  it('1: one 450 ms late is drawn exactly as with none late', () => {
    const p = play({ ms, path: line.at, chain: keeps(line.at, ms), net: (i, t) => t + 80 + (i === 6 ? 450 : 0) })
    expect(places(p)).toEqual(places(on))
    holds(p, { top: RUN })
  })

  it('2: one 2 s late slows to a stop on the path, and has caught up in 15 s', () => {
    const p = play({ ms, path: line.at, chain: keeps(line.at, ms), net: (i, t) => t + 80 + (i === 6 ? 2_000 : 0) })
    holds(p, { top: RUN })
    expect(Math.max(...p.shots.map((s) => s.speed))).toBeLessThanOrEqual(2)
    expect(Math.min(...since(p, 4_000).map((s) => s.speed))).toBeLessThan(0.2)
    const last = at(p, 6 * 1_000 + 2_080 + 15_000 + 2_000)
    expect(Math.abs(last.time - at(on, last.ms).time)).toBeLessThan(50)
  })

  it('3: seven seconds of silence and then all of it is one join, not a rush', () => {
    const p = play({ ms, path: line.at, chain: keeps(line.at, ms), net: (_i, t) => (t > 5_000 && t < 12_000 ? 12_080 : t + 80) })
    holds(p, { top: RUN })
    expect(Math.max(...since(p, 12_000).map((s) => s.speed))).toBeLessThan(1.3)
    const joins = since(p, 12_000).filter((s, i, a) => i > 0 && s.blending && !a[i - 1].blending)
    expect(joins.length).toBe(1)
  })

  it('4: out of order but in time is the same as in order', () => {
    // Only messages closer than the spare can change places and both be in time: a room's wall (at 3,096) sends one soon after another.
    const over = walkThrough([[3_041.5, 0, 0.5], [3_160.5, 0, 0.5]], RUN, 1_000)
    const chain = [{ ms: 0, x: 3_041, y: 0, z: 0 }]
    const right = play({ ms: 12_000, path: over.at, chain })
    const ends = right.sent.map((o) => o.message.t + o.message.g)
    const i = ends.findIndex((t, k) => k > 1 && ends[k + 1] - t < 400 && ends[k + 1] - t > 0)
    expect(i).toBeGreaterThan(1)
    const p = play({ ms: 12_000, path: over.at, chain, net: (k, t) => t + 80 + (k === i ? 450 : 0) })
    expect(places(p)).toEqual(places(right))
    holds(p, { top: RUN })
  })

  it('5: one that comes after its moment is ignored, and nobody steps back', () => {
    const p = play({ ms, path: line.at, chain: keeps(line.at, ms), net: (i, t) => t + 80 + (i === 6 ? 2_600 : 0) })
    holds(p, { top: RUN })
    for (let i = 1; i < p.shots.length; i++) expect(p.shots[i].x).toBeGreaterThanOrEqual(p.shots[i - 1].x - 1e-6)
  })

  it('6: the same message twice changes nothing', () => {
    const p = play({ ms, path: line.at, chain: keeps(line.at, ms), net: (_i, t) => [t + 80, t + 130] })
    expect(places(p)).toEqual(places(on))
  })

  it('7: one lost on open ground is crossed straight, in the time it took', () => {
    const turn = walkThrough([[0.5, 0, 0.5], [60.5, 0, 0.5], [60.5, 0, 60.5]], RUN, 1_000)
    const p = play({ ms: 14_000, path: turn.at, chain: keeps(turn.at, 14_000), net: (i, t) => (i === 5 ? null : t + 80) })
    holds(p, { top: RUN, lost: true })
    expect(p.shots.some((s) => s.opacity < 1)).toBe(false)
    expect(Math.min(...since(p, 5_000, 9_000).map((s) => s.speed))).toBeLessThan(0.9)
    expect(near(at(p, 13_000), turn.at(at(p, 13_000).time))).toBeLessThan(0.3)
  })

  it('8: one lost at a wall\'s end goes round by the chain, or fades; never through', () => {
    const round = walkThrough([[4.5, 0, 0.5], [4.5, 0, 8.5], [16.5, 0, 8.5], [16.5, 0, 0.5], [40.5, 0, 0.5]], RUN, 900)
    const lose = (i: number, t: number): number | null => (i === 1 || i === 2 ? null : t + 80)
    const chain = [{ ms: 0, ...round.at(0) }]
    const without = play({ ms: 9_000, path: round.at, chain, net: lose, clear: wall })
    holds(without, { top: RUN, clear: wall, lost: true })
    expect(without.shots.some((s) => s.opacity < 0.2)).toBe(true)
    const by = play({ ms: 9_000, path: round.at, net: lose, clear: wall, chain: [...chain, { ms: round.corners[1], x: 4.5, y: 0, z: 8.5 }, { ms: round.corners[2], x: 16.5, y: 0, z: 8.5 }] })
    holds(by, { top: 3 * RUN, clear: wall, lost: true })
    expect(by.shots.some((s) => s.opacity < 1)).toBe(false)
  })
})

describe('starting, stopping and turning', () => {
  it('9: still for 20 s and then off, from exactly where they stood', () => {
    const w = walkThrough([[0.5, 0, 0.5], [60.5, 0, 0.5]], RUN, 20_000)
    const p = play({ ms: 30_000, path: w.at })
    holds(p, { top: RUN })
    for (const s of since(p, 0, 20_000 + DELAY - 250)) expect(near(s, w.at(0))).toBeLessThan(1 / 16)
    // At their own pace, a delay late.
    expect(near(at(p, 22_000 + DELAY), w.at(22_000))).toBeLessThan(0.7)
  })

  it('10: a full run to rest ends on the exact place, never past it, with no creep after', () => {
    const w = walkThrough([[0.5, 0, 0.5], [40.5, 0, 0.5]], RUN, 1_000)
    const p = play({ ms: 20_000, path: w.at })
    holds(p, { top: RUN })
    for (const s of p.shots) expect(s.x).toBeLessThanOrEqual(40.5 + 1 / 16)
    for (const s of since(p, w.end + DELAY + 300)) expect(near(s, w.at(w.end))).toBeLessThan(1 / 16)
  })

  it('11: a corner of 90 and one of 180 at a run are both reached', () => {
    const w = walkThrough([[0.5, 0, 0.5], [20.5, 0, 0.5], [20.5, 0, 20.5], [20.5, 0, 4.5]], RUN, 1_000)
    const p = play({ ms: 12_000, path: w.at })
    holds(p, { top: RUN })
    for (const c of [w.at(w.corners[1]), w.at(w.corners[2])]) {
      // Between two frames the corner itself may be passed: the nearest frame is within half a step.
      expect(Math.min(...p.shots.map((s) => near(s, c)))).toBeLessThan(1 / 16 + RUN * FRAME / 2_000)
    }
    expect(Math.max(...p.shots.map((s) => s.x))).toBeGreaterThan(20.5 - 1 / 16)
  })

  const facingOver = (looks: Array<[number, number]>, ms: number): Played => {
    const path = (t: number): Pose => { let a = looks[0][1]; for (const [from, deg] of looks) if (t >= from) a = deg; return { x: 0.5, y: 0, z: 0.5, look: [Math.sin((a * Math.PI) / 180), 0, Math.cos((a * Math.PI) / 180)] } }
    return play({ ms, path })
  }
  const travel = (p: Played, from: number, to: number): number => { let sum = 0; const s = since(p, from, to); for (let i = 1; i < s.length; i++) sum += turnBetween(s[i - 1].turn, s[i].turn); return sum }

  it('12: 350, 10, 30 degrees turns twenty each time, never 340', () => {
    const p = facingOver([[0, 350], [3_000, 10], [5_000, 30]], 9_000)
    expect(travel(p, 3_000, 5_000)).toBeCloseTo(20, 0)
    expect(travel(p, 5_100, 9_000)).toBeCloseTo(20, 0)
  })

  it('13: exactly the other way turns about up, never through head or feet', () => {
    const p = facingOver([[0, 0], [3_000, 180]], 7_000)
    const up: Vec3 = [0, 0, 0], front: Vec3 = [0, 0, 0]
    for (const s of p.shots) { expect(topOf(s.turn, up)[1]).toBeGreaterThan(0.999); expect(Math.abs(frontOf(s.turn, front)[1])).toBeLessThan(0.02) }
    expect(frontOf(at(p, 6_500).turn, front)[2]).toBeLessThan(-0.99)
  })

  it('14: a change of up turns the body over once, and it stays rigid', () => {
    const path = (t: number): Pose => { const a = (Math.min(1, Math.max(0, (t - 3_000) / 500)) * Math.PI) / 2; return { x: 0.5, y: 0, z: 0.5, look: [0, 0, 1], up: [Math.sin(a), Math.cos(a), 0] } }
    const p = play({ ms: 8_000, path })
    const up: Vec3 = [0, 0, 0], front: Vec3 = [0, 0, 0]
    for (const s of p.shots) { topOf(s.turn, up); frontOf(s.turn, front); expect(Math.abs(up[0] * front[0] + up[1] * front[1] + up[2] * front[2])).toBeLessThan(1e-6) }
    expect(travel(p, 0, 8_000)).toBeCloseTo(90, -1)
    expect(topOf(at(p, 7_500).turn, up)[0]).toBeGreaterThan(0.99)
  })

  it('14b: their up is told on as it is, unit, whatever they look at: +Y before, the wall\'s after', () => {
    const path = (t: number): Pose => { const a = (Math.min(1, Math.max(0, (t - 3_000) / 500)) * Math.PI) / 2; return { x: 0.5, y: 0, z: 0.5, look: [0, 0.8, 0.6], up: [Math.sin(a), Math.cos(a), 0] } }
    const p = play({ ms: 8_000, path })
    for (const s of p.shots) expect(Math.hypot(...s.up)).toBeCloseTo(1, 6)
    const live = p.shots.filter((s) => s.source === 'live')
    expect(live.length).toBeGreaterThan(0)
    const before = live.find((s) => s.ms > 2_000 + DELAY && s.ms < 3_000 + DELAY), after = at(p, 7_500)
    expect(before?.up[1]).toBeGreaterThan(0.999)
    expect(after.up[0]).toBeGreaterThan(0.999)
  })
})

describe('in the air and aboard', () => {
  it('15: a jump of 5 gibsons keeps its height throughout, and lands on the place', () => {
    const G = 200 / 3, V = Math.sqrt(2 * G * 5), hang = (2 * V) / G
    const path = (t: number): Pose => {
      const x = 0.5 + Math.min(40, Math.max(0, (t - 1_000) / 1_000) * 12.5), s = (t - 2_000) / 1_000
      const up = s > 0 && s < hang
      return { x, y: up ? V * s - 0.5 * G * s * s : 0, z: 0.5, mode: up ? 1 : 0 }
    }
    const p = play({ ms: 9_000, path })
    holds(p, { top: 30 })
    for (const s of since(p, DELAY)) if (s.source === 'live' && !s.blending) expect(Math.abs(s.y - path(s.time).y)).toBeLessThan(0.5)
    expect(Math.max(...p.shots.map((s) => s.y))).toBeGreaterThan(4.5)
    for (const s of since(p, 2_000 + hang * 1_000 + DELAY + 200)) expect(s.y).toBeLessThan(1 / 16)
  })

  it('16: off a ledge of 20 stays level to the edge, then falls, and is never in the ledge', () => {
    const G = 200 / 3, edge = 20
    const path = (t: number): Pose => {
      const x = 0.5 + Math.min(50, Math.max(0, (t - 1_000) / 1_000) * 12.5), s = Math.max(0, (x - edge) / 12.5)
      const y = Math.max(0, 20 - 0.5 * G * s * s)
      return { x, y, z: 0.5, mode: x > edge && y > 0 ? 1 : 0 }
    }
    const p = play({ ms: 9_000, path })
    for (const s of p.shots) if (s.x < edge - 0.25) expect(s.y).toBeGreaterThan(20 - 1 / 8)
    expect(at(p, 8_900).y).toBeLessThan(1 / 16)
    holds(p, { top: 55 })
  })

  it('17: into a ship and out of it, the place unbroken and the sizes one steady change', () => {
    const path = (t: number): Pose => ({ x: 0.5 + Math.max(0, t - 1_000) / 100, y: 0, z: 0.5, mode: t >= 3_000 && t < 6_000 ? 3 : 0, ship: t >= 3_000 && t < 6_000 ? ['skiff', 1, 0] : null })
    const p = play({ ms: 10_000, path })
    holds(p, { top: 10 })
    for (const s of p.shots) expect(s.size + s.shipSize).toBeCloseTo(1, 5)
    expect(at(p, 5_500).shipSize).toBe(1)
    expect(at(p, 9_500).shipSize).toBe(0)
  })

  it('18: two swaps in a second are both shown, in order, at their times', () => {
    const path = (t: number): Pose => ({ x: 0.5, y: 0, z: 0.5, item: t < 3_000 ? 'tool:a' : t < 3_500 ? 'tool:b' : 'tool:c' })
    const p = play({ ms: 8_000, path })
    const seen = p.shots.filter((s, i, a) => i > 0 && s.item !== a[i - 1].item && s.ms > 2_500)
    expect(seen.map((s) => s.item)).toEqual(['tool:b', 'tool:c'])
    expect(seen[1].ms - seen[0].ms).toBeCloseTo(500, -2)
    // Gone from the hand as the one becomes the other.
    for (const s of seen) expect(s.itemSize).toBeLessThan(0.05)
  })
})

describe('live and the chain', () => {
  it('19: live begins on somebody still, 0.6 off, and is done in 0.6 s', () => {
    const p = play({ ms: 6_000, path: still(0.9, 0, 0.95) })
    holds(p, { top: 1 })
    const began = p.shots.findIndex((s) => s.source === 'live')
    expect(near(p.shots[began + Math.ceil(620 / FRAME)], { x: 0.9, y: 0, z: 0.95 })).toBeLessThan(1 / 16)
  })

  it('20: live begins on a walker 40 ahead of their chain: slid in 1.25 s, never backwards', () => {
    const w = walkThrough([[40.5, 0, 0.5], [240.5, 0, 0.5]], RUN, 0)
    const p = play({ ms: 8_000, path: w.at, chain: [{ ms: 0, x: 0, y: 0, z: 0 }] })
    for (let i = 1; i < p.shots.length; i++) expect(p.shots[i].x).toBeGreaterThanOrEqual(p.shots[i - 1].x - 1e-6)
    const began = p.shots.find((s) => s.source === 'live')!
    expect(at(p, began.ms + 1_400).blending).toBe(false)
    // The slide is 40 in 1.25 s on top of their own run.
    holds(p, { top: 40 })
  })

  it('21: live begins on a ship 600 ahead: faded, not slid', () => {
    const w = walkThrough([[600.5, 0, 0.5], [900.5, 0, 0.5]], 32, 0)
    const p = play({ ms: 6_000, path: w.at, chain: [{ ms: 0, x: 0, y: 0, z: 0 }] })
    holds(p, { top: 32 })
    expect(p.shots.filter((s) => s.cut).length).toBe(1)
    expect(p.shots.every((s) => s.x < 1 || s.x > 599)).toBe(true)
  })

  it('22: live ends on a walker and the chain speaks 6 s later: they stand, then slide on, never back', () => {
    const w = walkThrough([[0.5, 0, 0.5], [70.5, 0, 0.5]], 5, 1_000)
    const p = play({ ms: 24_000, path: w.at, stopAt: 6_000, chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: 12_000, ...w.at(12_000) }] })
    holds(p, { top: 32 })
    for (let i = 1; i < p.shots.length; i++) expect(p.shots[i].x).toBeGreaterThanOrEqual(p.shots[i - 1].x - 0.05)
    const held = since(p, 6_000 + DELAY + 300, 12_000)
    expect(near(held[0], held[held.length - 1])).toBeLessThan(0.01)
    expect(at(p, 20_000).x).toBeCloseTo(55.5, 0)
  })

  it('23: live ends and the chain says nothing: eased to it once after 12 s, and there it stays', () => {
    const w = walkThrough([[0.5, 0, 0.5], [40.5, 0, 0.5]], 10, 1_000)
    const p = play({ ms: 30_000, path: w.at, stopAt: 4_000 })
    holds(p, { top: 32 })
    const ended = p.shots.find((s) => s.source === 'held')!
    expect(near(at(p, ended.ms + 11_900), at(p, ended.ms))).toBeLessThan(0.01)
    for (const s of since(p, ended.ms + 12_000 + 2_100)) expect(near(s, { x: 0.5, y: 0, z: 0.5 })).toBeLessThan(0.01)
  })

  it('24: a chain event 500 back is inside the leash and changes nothing', () => {
    const ms = 14_000
    const a = play({ ms, path: line.at }), b = play({ ms, path: line.at, chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: 7_000, x: -440, y: 0, z: 0 }] })
    expect(places(b)).toEqual(places(a))
  })

  it('25: a chain event 1,100 away takes them; live only again after 2 s of passing', () => {
    const p = play({ ms: 16_000, path: line.at, chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: 6_000, x: -1_060, y: 0, z: 0 }, { ms: 9_000, ...line.at(9_000) }] })
    holds(p, { top: RUN })
    expect(at(p, 6_700).x).toBeLessThan(-1_000)
    const back = p.shots.find((s) => s.ms > 9_200 && s.source === 'live')!
    expect(back.ms).toBeGreaterThan(11_000)
    expect(near(at(p, 15_500), line.at(at(p, 15_500).time))).toBeLessThan(0.3)
  })

  it('26: a ghost: 45 s away from a chain that says nothing, and it is eased back', () => {
    const w = walkThrough([[0.5, 0, 0.5], [30.5, 0, 0.5], [0.5, 0, 0.5], [30.5, 0, 0.5], [30.5, 0, 30.5], [30.5, 0, 0.5], [30.5, 0, 30.5], [20.5, 0, 30.5], [20.5, 0, 10.5]], 3, 1_000)
    const far = (ms: number): Pose => { const q = w.at(ms); return { ...q, x: q.x + 20 } }
    const p = play({ ms: 52_000, path: far, chain: [{ ms: 0, x: 0, y: 0, z: 0 }] })
    const began = p.shots.find((s) => s.source === 'live')!
    expect(since(p, began.ms, began.ms + 44_900).every((s) => s.source === 'live')).toBe(true)
    expect(near(at(p, began.ms + 47_500), { x: 0.5, y: 0, z: 0.5 })).toBeLessThan(0.01)
    holds(p, { top: 32 })
  })

  it('27: the gap grows from 1 s to 2 and back: between 0.9 and 1.1 times the pace, never dry', () => {
    const ms = 45_000
    const long = walkThrough([[0.5, 0, 0.5], [600.5, 0, 0.5]], RUN, 500)
    const p = play({ ms, path: long.at, chain: keeps(long.at, ms), gap: (t) => (t < 6_000 || t > 25_000 ? 1_000 : 2_000) })
    holds(p, { top: RUN })
    for (const s of since(p, 3_000)) { expect(s.speed).toBeGreaterThanOrEqual(0.899); expect(s.speed).toBeLessThanOrEqual(1.101) }
    expect(Math.max(...p.sent.map((o) => o.message.g))).toBeGreaterThan(1_950)
  })
})

describe('jumps', () => {
  const jumpAt = 5_000
  const jumping = (to: [number, number, number], jump: 1 | 2, plane: 0 | 1 = 0) => (ms: number): Pose => {
    if (ms < jumpAt) return line.at(ms)
    return { x: to[0], y: to[1], z: to[2], plane, jump: ms - FRAME < jumpAt ? jump : undefined }
  }
  const unseen = (p: Played, from: Pose, to: { x: number; y: number; z: number }): void => {
    const all = near(from, to)
    for (const s of since(p, jumpAt - 500)) {
      const a = near(s, from), b = near(s, to)
      expect(Math.min(a, b)).toBeLessThan(Math.min(60, all / 3))
    }
    const cut = since(p, jumpAt).filter((s) => s.cut)
    expect(cut.length).toBe(1)
    expect(cut[0].size + cut[0].shipSize).toBe(0)
    expect(cut[0].opacity).toBe(1)
    expect(near(cut[0], to)).toBeLessThan(1)
  }

  it.each([
    ['a respawn', [200.5, 0, 90.5], 2, 'spawn', 0],
    ['a hyperjump', [5_000_000.5, 0, 90_000_000.5], 2, 'hyperjump', 0],
    ['a change of plane', [80.5, 0, 90.5], 2, 'sidestep', 1],
    ['a hop of 500', [500.5, 0, 50.5], 1, 'hop', 0],
  ] as const)('28: %s is a cut, with nothing between', (_name, to, jump, kind, plane) => {
    const p = play({ ms: 12_000, path: jumping([...to], jump, plane), chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: jumpAt, x: to[0], y: to[1], z: to[2], kind, plane }] })
    unseen(p, line.at(jumpAt), { x: to[0], y: to[1], z: to[2] })
    expect(at(p, 11_900).source).toBe('live')
    expect(at(p, 11_900).size).toBe(1)
  })

  it('28: a respawn whose live message was lost is shown by the chain all the same', () => {
    const p = play({ ms: 12_000, path: jumping([190.5, 0, 60.5], 2), net: (_i, t) => (t > jumpAt && t < 6_500 ? null : t + 80), chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: jumpAt, x: 190, y: 0, z: 60, kind: 'spawn' }] })
    unseen(p, line.at(jumpAt), { x: 190.5, y: 0, z: 60.5 })
    expect(p.shots.find((s) => s.ms > jumpAt && s.cut)!.ms).toBeLessThan(jumpAt + 3_500)
  })

  it('28: a jump live tells of first waits for the chain to say so', () => {
    const to = [5_000_000.5, 0, 50.5] as const
    const p = play({ ms: 14_000, path: jumping([...to], 2), chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: 8_500, x: to[0], y: to[1], z: to[2], kind: 'hyperjump' }] })
    unseen(p, line.at(jumpAt), { x: to[0], y: to[1], z: to[2] })
  })

  it('29: a short hop glides over 0.6 s', () => {
    const from = line.at(jumpAt)
    const p = play({ ms: 10_000, path: jumping([from.x, 0, 30.5], 1) })
    expect(since(p, 2_500).some((s) => s.cut)).toBe(false)
    const first = since(p, jumpAt).find((s) => s.z > 0.6)!
    expect(near(at(p, first.ms + 620), { x: from.x, y: 0, z: 30.5 })).toBeLessThan(0.1)
    expect(at(p, first.ms + 250).z).toBeGreaterThan(5)
    expect(at(p, first.ms + 250).z).toBeLessThan(28)
  })
})

describe('joins during joins', () => {
  it('30: live ends 0.2 s into its beginning: no pop, from the place drawn', () => {
    const probe = play({ ms: 6_000, path: still(30.5) , chain: [{ ms: 0, x: 0, y: 0, z: 0 }] })
    const began = probe.shots.find((s) => s.source === 'live')!.ms
    const p = play({ ms: 6_000, path: still(30.5), chain: [{ ms: 0, x: 0, y: 0, z: 0 }, { ms: began + 200 - 80, x: -1_010, y: 0, z: 0 }, { ms: began + 260, x: 1, y: 0, z: 0 }] })
    holds(p, { top: 1 })
    expect(p.shots.some((s, i, a) => i > 0 && s.blending && a[i - 1].source !== s.source)).toBe(true)
  })

  it('31: a tab away for 3 s comes back to the right place at once', () => {
    const p = play({ ms: 14_000, path: line.at, chain: keeps(line.at, 14_000), away: [6_000, 9_000] })
    const back = since(p, 9_000)[0]
    expect(near(back, line.at(back.time))).toBeLessThan(0.3)
    expect(back.cut).toBe(true)
    expect(back.opacity).toBe(1)
    expect(back.time).toBeCloseTo(back.ms - DELAY, -2)
    for (const s of since(p, 9_000)) expect(s.speed).toBeLessThan(1.15)
  })

  it('35: unknown fields, an unknown item and an unknown ship are drawn the same, the hand empty', () => {
    const path = (ms: number): Pose => ({ ...line.at(ms), item: 'tool:pearlcomb', mode: ms > 5_000 ? 3 : 0, ship: ms > 5_000 ? ['ghostship', 2, 40] : null })
    const plain = play({ ms: 10_000, path })
    const odd = play({ ms: 10_000, path, knows: (i) => i === 'tool:compiler', wire: (m) => ({ ...m, zz: { deep: [1, 2] }, wave: 'hello', f: 7 }) })
    expect(places(odd)).toEqual(places(plain))
    expect(odd.shots.every((s) => s.item === '')).toBe(true)
    expect(at(odd, 9_000).ship?.[0]).toBe('ghostship')
    expect(at(odd, 9_000).shipSize).toBe(1)
  })
})

describe('the leash', () => {
  it('is measured from the chain, and a message past it draws nobody', () => {
    const p = play({ ms: 5_000, path: still(1_200.5), chain: [{ ms: 0, x: 0, y: 0, z: 0 }] })
    expect(p.shots.every((s) => s.source === 'chain' && s.x < 1)).toBe(true)
  })

  it('refuses a path faster than anybody goes, and lets a long fall land', () => {
    const quick = walkThrough([[0.5, 0, 0.5], [600.5, 0, 0.5]], 200, 2_000)
    expect(play({ ms: 5_000, path: quick.at }).shots.some((s) => s.source === 'live' && s.x > 20)).toBe(false)
    const G = 200 / 3
    const fall = (ms: number): Pose => { const s = Math.max(0, ms - 3_000) / 1_000, y = Math.max(0, 300 - 0.5 * G * s * s); return { x: 0.5, y, z: 0.5, mode: s > 0 && y > 0 ? 1 : 0 } }
    const p = play({ ms: 10_000, path: fall, chain: [{ ms: 0, x: 0, y: 300, z: 0 }] })
    // 200 a second as it lands: the landing point itself is on foot.
    expect(since(p, 2_500).every((s) => s.source === 'live')).toBe(true)
    expect(at(p, 9_500).y).toBe(0)
  })

  it('knows the epoch it was told', () => { expect(position(0.5, 0, 0.5)).toEqual(ORIGIN); expect(EPOCH % 1_000).toBe(0) })
})

describe('a clock that was fast is put right', () => {
  /** The longest they stood still after `from`. */
  const stood = (s: Shot[]): number => {
    let most = 0, from = s[0].ms
    for (let i = 1; i < s.length; i++) if (near(s[i], s[i - 1]) > 0.02) from = s[i].ms; else most = Math.max(most, s[i].ms - from)
    return most
  }
  for (const by of [2_000, 5_000, 10_000, 30_000]) for (const rest of [false, true]) it(`${by / 1_000} s, ${rest ? 'as they set off' : 'as they walk'}: they are not left standing for as long as it was fast`, () => {
    const cut = 12_000, w = walkThrough([[0.5, 0, 0.5], [900.5, 0, 0.5]], RUN, rest ? cut + 500 : 1_000)
    const p = play({ ms: 60_000, path: w.at, chain: keeps(w.at, 60_000), fast: { by, at: cut } }), s = since(p, cut)
    holds(p, { top: RUN, lost: true })
    expect(stood(s)).toBeLessThan(rest ? 3_500 : 2_000)
    // And then they play evenly: the trip is measured by the new clock.
    const after = s.filter((x) => x.ms > cut + 8_000)
    expect(after.every((x) => x.source === 'live' && x.speed > 0.85)).toBe(true)
    expect(Math.max(...after.map((x) => Math.abs(x.x - w.at(x.ms - DELAY).x)))).toBeLessThan(6)
  })
  // In a crowd: a message every 2 s (it takes a walk of some twenty seconds to get there), and no two trips alike.
  for (const by of [2_000, 5_000, 10_000, 30_000]) for (const uneven of [0, 400]) it(`${by / 1_000} s, told every 2 s, the trips ${uneven ? 'uneven' : 'even'}: nor then`, () => {
    for (const cut of [36_000, 36_600, 37_250, 37_600]) {
      const w = walkThrough([[0.5, 0, 0.5], [1_000.5, 0, 0.5]], RUN, 1_000)
      const chance = (i: number): number => { const x = Math.sin(i * 12.9898 + cut) * 43_758.5453; return x - Math.floor(x) }
      const p = play({ ms: 70_000, path: w.at, chain: keeps(w.at, 70_000), fast: { by, at: cut }, gap: () => 2_000, net: (i, ms) => ms + TRIP + chance(i) * uneven }), s = since(p, cut)
      // A clock put back by less than what is still to be drawn: the end of the one path is joined to the other in a tenth of a second of hurry.
      holds(p, { top: 2 * RUN, lost: true })
      expect(stood(s)).toBeLessThan(6_500)
      const after = s.filter((x) => x.ms > cut + 8_000)
      expect(after.every((x) => x.source === 'live' && x.speed > 0.85)).toBe(true)
      expect(Math.max(...after.map((x) => Math.abs(x.x - w.at(x.ms - DELAY - 1_000).x)))).toBeLessThan(10)
    }
  })
})
