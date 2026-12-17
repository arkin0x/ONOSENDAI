/**
 * swarmRules.test.ts - the swarm pod's pure rules (DESIGN-2026-12-16 §1.3 to
 * §1.5, the owner's 12-16 scatter and 12-17 plus): the die, a strike's 3D plus, salvage, the
 * rare band always loose, a resisting block bursting with nothing written,
 * the scatter inside its radius and biased to the centre, and the mined count
 * never counting a destroyed cell.
 */

import { describe, expect, it } from 'vitest'
import {
  GRIEF_RULE, LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, MISSILE_COUNT, MISSILE_DIE, MISSILE_SCATTER, RARE_ALWAYS_LOOSE, RARE_BAND, SALVAGE_SHARE,
  FACES, STRIKE_SALT, alwaysLoose, faceAgainst, missileSeed, planStrike, plusAround, rollDie, scatterOffset, scatterRadius, seeded, strikeRoll, type Cell,
} from '../swarmRules'
import { minedBlocks } from '../../terrain/assay'

/** A world of one solid box of `id` round the origin, half-side `h`, the rest air. */
const box = (id: number, h = 3) => (x: number, y: number, z: number): number => (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= h ? id : 0)
const solid = (id: number): boolean => id > 0
const never = (): boolean => false

describe('the defaults, one named constant each', () => {
  it('are the design\'s and the owner\'s', () => {
    expect(LAUNCH_SPINUP_MS).toBe(3000)
    expect(LAUNCH_EVERY_MS).toBe(50)
    expect(MISSILE_COUNT).toBe(50)
    expect(MISSILE_DIE).toBe(6)
    expect(MISSILE_SCATTER).toBe(4)
    expect(SALVAGE_SHARE).toBe(0.25)
    expect(GRIEF_RULE).toBe('C')
    expect(RARE_ALWAYS_LOOSE).toBe(true)
    expect([...RARE_BAND].sort((a, b) => a - b)).toEqual([43, 192, 193, 194, 195, 196, 197])
    expect(alwaysLoose(42)).toBe(false)
  })
})

describe('the die', () => {
  it('rolls 1 to 6, each about a sixth of the time', () => {
    const rand = seeded(7)
    const seen = new Array(7).fill(0)
    for (let i = 0; i < 6000; i++) seen[rollDie(rand)]++
    expect(seen[0]).toBe(0)
    for (let f = 1; f <= 6; f++) expect(seen[f]).toBeGreaterThan(850)
  })

  it('a missile\'s seed is its own and repeatable', () => {
    expect(missileSeed(1000, 3)).toBe(missileSeed(1000, 3))
    expect(missileSeed(1000, 3)).not.toBe(missileSeed(1000, 4))
  })
})

describe('a strike: the 3D plus (DESIGN §1.3; owner, 2026-12-17)', () => {
  const key = (c: readonly number[]): string => c.join(',')
  const UP = [0, 1, 0] as const

  it('the plus is the struck cell and five of its face neighbours: never the one in front, on the face hit', () => {
    for (const f of FACES) {
      const around = plusAround([4, 5, 6], f)
      expect(around).toHaveLength(5)
      const front = key([4 + f[0], 5 + f[1], 6 + f[2]])
      expect(around.map(key)).not.toContain(front)
      for (const c of around) expect(Math.abs(c[0] - 4) + Math.abs(c[1] - 5) + Math.abs(c[2] - 6)).toBe(1)
      // In solid ground, whatever is rolled: never the front cell.
      for (let seed = 1; seed < 200; seed++) {
        const p = planStrike([0, 0, 0], f, box(1), solid, never, seeded(seed))
        expect(p.cells.map((c) => key(c.at))).not.toContain(key(f))
      }
    }
  })

  it('a roll of N smashes N cells in all when all six stand there: the struck cell always, a 6 the whole plus', () => {
    const seen = new Set<number>()
    for (let seed = 1; seed < 600; seed++) {
      for (const f of FACES) {
        const p = planStrike([0, 0, 0], f, box(1), solid, never, seeded(seed))
        seen.add(p.roll)
        expect(p.burst).toBe(false)
        expect(p.cells).toHaveLength(p.roll)
        expect(p.cells[0].at).toEqual([0, 0, 0])
        const keys = p.cells.map((c) => key(c.at))
        expect(new Set(keys).size).toBe(keys.length)
        if (p.roll === 6) expect(new Set(keys)).toEqual(new Set(['0,0,0', ...plusAround([0, 0, 0], f).map(key)]))
      }
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('3.5 cells a missile on average in solid ground', () => {
    let cells = 0
    const n = 6000
    for (let seed = 1; seed <= n; seed++) cells += planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed)).cells.length
    expect(cells / n).toBeGreaterThan(3.4)
    expect(cells / n).toBeLessThan(3.6)
  })

  it('the same seed, the same plan; and the roll is known at launch (strikeRoll)', () => {
    for (let seed = 1; seed < 200; seed++) {
      const a = planStrike([3, 3, 3], [1, 0, 0], box(1, 8), solid, never, seeded(seed))
      const b = planStrike([3, 3, 3], [1, 0, 0], box(1, 8), solid, never, seeded(seed))
      expect(b).toEqual(a)
      expect(planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed ^ STRIKE_SALT)).roll).toBe(strikeRoll(seed))
    }
  })

  it('a face not known: the top (+Y) is taken as the front', () => {
    for (let seed = 1; seed < 100; seed++) {
      expect(planStrike([0, 0, 0], null, box(1), solid, never, seeded(seed))).toEqual(planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed)))
    }
    // From the flight: the axis nearest its reverse.
    expect(faceAgainst([0.2, -0.9, 0.1])).toEqual([0, 1, 0])
    expect(faceAgainst([-0.8, 0.3, 0.2])).toEqual([1, 0, 0])
    expect(faceAgainst([0.1, 0.2, 0.7])).toEqual([0, 0, -1])
  })

  it('a picked cell that is empty is passed over, never picked again: fewer go', () => {
    // Only the struck cell and the one under it stand.
    const two = (x: number, y: number, z: number): number => (x === 0 && z === 0 && (y === 0 || y === -1) ? 1 : 0)
    for (let seed = 1; seed < 200; seed++) {
      const p = planStrike([0, 0, 0], UP, two, solid, never, seeded(seed))
      expect(p.cells.length).toBeLessThanOrEqual(Math.min(2, p.roll))
      // Same draws as in solid ground: the cell under goes exactly when solid ground would have picked it.
      const full = planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed))
      expect(p.cells.some((c) => key(c.at) === '0,-1,0')).toBe(full.cells.some((c) => key(c.at) === '0,-1,0'))
    }
  })

  it('the struck block comes loose a quarter of the time (salvage, tier I); the others never, but for rare ones', () => {
    let loose = 0, n = 0
    for (let seed = 1; seed < 4000; seed++) {
      const p = planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed))
      n++
      if (p.cells[0].loose) loose++
      for (const c of p.cells.slice(1)) expect(c.loose).toBe(false)
    }
    expect(loose / n).toBeGreaterThan(0.21)
    expect(loose / n).toBeLessThan(0.29)
  })

  it('a rare-band block always comes loose, struck or picked (decision 5)', () => {
    for (const rare of RARE_BAND) {
      for (let seed = 1; seed < 60; seed++) {
        const p = planStrike([0, 0, 0], UP, box(rare), solid, never, seeded(seed))
        expect(p.cells).toHaveLength(p.roll)
        for (const c of p.cells) expect(c.loose).toBe(true)
      }
    }
    const one = (x: number, y: number, z: number): number => (x === 1 && y === 0 && z === 0 ? 193 : box(1)(x, y, z))
    for (let seed = 1; seed < 200; seed++) {
      const p = planStrike([0, 0, 0], UP, one, solid, never, seeded(seed))
      for (const c of p.cells.slice(1)) expect(c.loose).toBe(key(c.at) === '1,0,0')
    }
  })

  it('a struck block that resists (someone else\'s, griefing rule C) bursts: nothing at all is emptied', () => {
    for (let seed = 1; seed < 100; seed++) {
      const p = planStrike([0, 0, 0], UP, box(1), solid, () => true, seeded(seed))
      expect(p.burst).toBe(true)
      expect(p.cells).toEqual([])
    }
  })

  it('a picked cell that resists stays whole, and is not picked again', () => {
    const theirs = (c: Cell): boolean => c[0] === 1
    for (let seed = 1; seed < 200; seed++) {
      const p = planStrike([0, 0, 0], UP, box(1), solid, theirs, seeded(seed))
      for (const c of p.cells) expect(c.at[0]).not.toBe(1)
      expect(p.cells.length).toBe(planStrike([0, 0, 0], UP, box(1), solid, never, seeded(seed)).cells.filter((c) => c.at[0] !== 1).length)
    }
  })

  it('an empty cell is a burst too (its block already gone)', () => {
    expect(planStrike([9, 9, 9], UP, box(1), solid, never, seeded(1)).burst).toBe(true)
  })
})

describe('the scatter (owner, 2026-12-16)', () => {
  const right = [1, 0, 0], up = [0, 1, 0]
  it('stays inside the radius, in the plane square to the look', () => {
    const rand = seeded(11)
    const out = [0, 0, 0]
    for (let i = 0; i < 5000; i++) {
      scatterOffset(rand, MISSILE_SCATTER, right, up, out)
      expect(out[2]).toBeCloseTo(0)
      expect(Math.hypot(out[0], out[1])).toBeLessThanOrEqual(MISSILE_SCATTER + 1e-9)
    }
    for (let i = 0; i < 2000; i++) expect(Math.hypot(...scatterOffset(rand, 16, right, up, out))).toBeLessThanOrEqual(16 + 1e-9)
  })

  it('is biased to the centre: more than half land in the inner half of the radius, far more than an even spread', () => {
    const rand = seeded(5)
    const out = [0, 0, 0]
    let inner = 0
    const N = 20000
    for (let i = 0; i < N; i++) if (Math.hypot(...scatterOffset(rand, MISSILE_SCATTER, right, up, out)) < MISSILE_SCATTER / 2) inner++
    // Evenly over the disc a quarter would; u^1.5 puts 0.5^(1/1.5) = 63% inside half the radius.
    expect(inner / N).toBeGreaterThan(0.58)
    expect(scatterRadius(0.5)).toBeLessThan(0.5)
  })

  it('a radius of 0 is the reticle itself', () => {
    for (const v of scatterOffset(seeded(1), 0, right, up, [9, 9, 9])) expect(v).toBeCloseTo(0)
  })
})

describe('the survey card\'s mined count (DESIGN §1.5)', () => {
  it('never counts a cell a missile destroyed; a loosened one (a drop) still counts', () => {
    const base = new Uint8Array(32 * 32 * 32).fill(1)
    const own = base.slice()
    own[10] = 0; own[11] = 0; own[12] = 0
    expect(minedBlocks(own, base)[1]).toBe(3)
    expect(minedBlocks(own, base, null, null, new Set([10, 11]))[1]).toBe(1)
  })
})
