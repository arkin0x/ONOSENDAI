/**
 * course.test.ts - the test course (lib/track/course.ts): it is made only of kit pieces, closes within 0.05 g, has the
 * long straights and every kind of piece the owner asked for, and its pieces join end to end with nothing between them.
 */
import { describe, expect, it } from 'vitest'
import { CLOSE_G, MERIDIAN, layCourse, meridianCourse, type Placed } from '../course'
import { PIECES } from '../pieces'

const course = meridianCourse()
const at = (_pl: Placed, i: number, a: Float64Array): number[] => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]
const dist = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const STRAIGHT = new Set(['ST-64', 'ST-128', 'ST-256', 'ST-512', 'GATE', 'BOOST', 'PACE', 'CHECK'])

describe('THE MERIDIAN', () => {
  it('is built only from kit pieces', () => {
    const ids = new Set(PIECES.map((p) => p.id))
    for (const st of MERIDIAN.steps) if ('id' in st) expect(ids.has(st.id)).toBe(true)
  })

  it('closes within 0.05 g, its last piece handing over to the gate', () => {
    expect(course.miss).toBeLessThanOrEqual(CLOSE_G)
    expect(course.missDeg).toBeLessThan(0.05)
    expect(course.closed).toBe(true)
    const last = course.placed[course.placed.length - 1]
    expect(last.next).toBe(0)
    expect(course.placed[0].prev).toBe(last.index)
  })

  it('joins each piece to the next: the same point, way and up at every joint', () => {
    for (const pl of course.placed) {
      if (pl.next === null) continue
      const nx = course.placed[pl.next], e = pl.n - 1
      expect(dist(at(pl, e, pl.p), at(nx, 0, nx.p))).toBeLessThan(CLOSE_G)
      expect(dist(at(pl, e, pl.T), at(nx, 0, nx.T))).toBeLessThan(1e-3)
      expect(dist(at(pl, e, pl.U), at(nx, 0, nx.U))).toBeLessThan(1e-3)
    }
  })

  it('has only the jump open: the kicker leaves by its lip, the landing is met at its mouth', () => {
    const open = course.placed.filter((q) => q.next === null)
    expect(open.map((q) => q.def.id)).toEqual(['KICK-10'])
    const land = course.placed[open[0].index + 1]
    expect(land.def.id).toBe('LAND-FLAT')
    expect(land.prev).toBeNull()
    // The mouth is level with where the kicker began, 16 g past the lip.
    expect(land.p[1]).toBeCloseTo(open[0].p[1], 6)
    expect(dist(at(open[0], open[0].n - 1, open[0].p), at(land, 0, land.p))).toBeCloseTo(Math.hypot(16, 5.64), 1)
  })

  it('has several long straightaways of chained STRAIGHT 512s, one well over 1500 g', () => {
    const runs: number[] = []
    let run = 0
    const n = course.placed.length
    // Start the count after a corner so a run over the gate is counted whole.
    const first = course.placed.findIndex((q) => !STRAIGHT.has(q.def.id))
    for (let k = 1; k <= n; k++) {
      const q = course.placed[(first + k) % n]
      if (STRAIGHT.has(q.def.id)) run += q.L
      else { if (run) runs.push(run); run = 0 }
    }
    if (run) runs.push(run)
    expect(Math.max(...runs)).toBeGreaterThan(2000)
    expect(course.placed.filter((q) => q.def.id === 'ST-512').length).toBeGreaterThanOrEqual(6)
    // Two runs of at least two STRAIGHT 512s chained.
    let chains = 0
    for (let i = 0; i < n - 1; i++) if (course.placed[i].def.id === 'ST-512' && course.placed[i + 1].def.id === 'ST-512' && (i === 0 || course.placed[i - 1].def.id !== 'ST-512')) chains++
    expect(chains).toBeGreaterThanOrEqual(2)
  })

  it('is varied: sweepers, a banked hairpin, S-bends, a wall ride and a half-pipe, a tunnel, a jump with its landing, a loop, a lit gate', () => {
    const ids = new Set(course.placed.map((q) => q.def.id))
    for (const id of ['BK-256-90', 'BK-64-180', 'SB-96', 'SB-32', 'WALL', 'PIPE', 'TUN', 'KICK-10', 'LAND-FLAT', 'LOOP-96', 'GATE', 'CHECK', 'BOOST', 'PACE', 'RAMP-32']) expect(ids.has(id), id).toBe(true)
    // A right-hand corner too, and a ramp turned round into a descent.
    expect(course.placed.some((q) => q.mirror)).toBe(true)
    expect(course.placed.some((q) => q.rev && q.def.id === 'RAMP-32')).toBe(true)
  })

  it('takes very roughly 45 to 90 s a lap at full speed, and stays above where it is laid', () => {
    const s = course.length / 128
    expect(s).toBeGreaterThan(45)
    expect(s).toBeLessThan(90)
    expect(course.minY).toBeGreaterThan(-0.05)
    expect(course.maxY).toBeCloseTo(192, 0)
  })

  it('has a start gate and two checkpoints, in lap order', () => {
    expect(course.placed[course.gate].def.id).toBe('GATE')
    expect(course.checks.length).toBe(2)
    expect(course.checks[0]).toBeLessThan(course.checks[1])
  })

  it('lays the same way twice', () => {
    const again = layCourse(MERIDIAN)
    expect(again.length).toBeCloseTo(course.length, 6)
    expect(again.placed.length).toBe(course.placed.length)
  })
})
