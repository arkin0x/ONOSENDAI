/**
 * A shard in hand fits the held block's footprint whatever its shape (owner, 2026-12-05: "resize the shard so that no
 * matter what it is, it fits the screen profile of the held block"): terrain/HeldShard.tsx heldShardFit.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LONG_MAX, SHORT_MIN, heldShardFit } from '../HeldShard'
import { LEAN, TILT, TURN, heldChargeFit } from '../HeldCharge'

const SRC = readFileSync(join(__dirname, '..', 'HeldShard.tsx'), 'utf8')
const VIEW = readFileSync(join(__dirname, '..', 'TerrainView.tsx'), 'utf8')
const CSS = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')

/** How far a fitted box reaches on screen, tall and wide, tilted and turned as it is held. */
function reach(box: { min: number[]; max: number[] }): { tall: number; wide: number } {
  const f = heldShardFit(box)
  const w = (box.max[0] - box.min[0]) * f.scale, h = (box.max[1] - box.min[1]) * f.scale, d = (box.max[2] - box.min[2]) * f.scale
  return { tall: h * Math.cos(TILT) + d * Math.abs(Math.sin(TILT)), wide: w * Math.cos(TURN) + d * Math.abs(Math.sin(TURN)) }
}

describe('heldShardFit', () => {
  const cube = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }
  const footprint = Math.max(reach(cube).tall, reach(cube).wide)

  it('a gem, a cube of any size, fills exactly the held block\'s footprint', () => {
    for (const box of [{ min: [0.1, 0.1, 0.1], max: [0.2, 0.2, 0.2] }, { min: [-9, -9, -9], max: [9, 9, 9] }]) {
      const r = reach(box)
      expect(Math.max(r.tall, r.wide)).toBeCloseTo(footprint, 6)
    }
  })

  it('a thin or flat thing grows until its short side is half the footprint, its long side 1.4 footprints at most', () => {
    const candle = { min: [-1, 0, -1], max: [1, 30, 1] }
    const platform = { min: [-40, 0, -40], max: [40, 2, 40] }
    const bar = { min: [0, 0, 0], max: [8, 2, 2] }
    for (const box of [candle, platform, bar]) {
      const r = reach(box)
      const long = Math.max(r.tall, r.wide), short = Math.min(r.tall, r.wide)
      expect(long).toBeLessThanOrEqual(LONG_MAX * footprint + 1e-9)
      expect(long).toBeGreaterThanOrEqual(footprint - 1e-9)
      // Either the short side made half the footprint, or the long side reached its cap first.
      expect(short >= SHORT_MIN * footprint - 1e-9 || Math.abs(long - LONG_MAX * footprint) < 1e-9).toBe(true)
    }
    // A candle stand is a stand: as tall as allowed. A platform is a slab: as wide as allowed, or thick enough.
    const c = reach(candle)
    expect(c.tall).toBeCloseTo(LONG_MAX * footprint, 6)
  })

  it('grown past the footprint it grows up and to the left: its foot and right side stay', () => {
    const candle = heldShardFit({ min: [-1, 0, -1], max: [1, 30, 1] })
    const c = reach({ min: [-1, 0, -1], max: [1, 30, 1] })
    expect(candle.lift).toBeCloseTo((c.tall - footprint) / 2, 6)
    expect(candle.shift).toBe(0)
    const p = reach({ min: [-40, 0, -40], max: [40, 2, 40] })
    const platform = heldShardFit({ min: [-40, 0, -40], max: [40, 2, 40] })
    if (p.wide > footprint) expect(platform.shift).toBeCloseTo(-(p.wide - footprint) / 2, 6)
    expect(platform.shift).toBeLessThanOrEqual(0)
  })

  it('keeps its proportions (one scale for all three axes) and its middle on the box\'s middle', () => {
    const f = heldShardFit({ min: [2, 4, -6], max: [6, 20, -2] })
    expect(typeof f.scale).toBe('number')
    expect(f.centre).toEqual([4, 12, -4])
  })

  it('is held exactly as the Quarry Charge is: the same depth, tilt, turn and lean', () => {
    expect(heldShardFit({ min: [0, 0, 0], max: [1, 1, 1] }).depth).toBe(heldChargeFit().depth)
    expect(SRC).toContain('rotation={[TILT, TURN, LEAN')
    expect([TILT, TURN, LEAN].every(Number.isFinite)).toBe(true)
  })

  it('short of the footprint (a slab), its top stands where a held block\'s top does', () => {
    const box = { min: [0, 0, 0], max: [10, 3, 10] }
    const f = heldShardFit(box)
    const r = reach(box)
    if (r.tall < footprint) expect(f.lift).toBeCloseTo((footprint - r.tall) / 2, 6)
    expect(f.lift).toBeGreaterThanOrEqual(0)
  })

  it('a flat or empty thing still gets a finite size', () => {
    for (const box of [{ min: [0, 0, 0], max: [0, 0, 0] }, { min: [-2, 0, -2], max: [2, 0, 2] }]) {
      const f = heldShardFit(box)
      expect(Number.isFinite(f.scale)).toBe(true)
      expect(f.scale).toBeGreaterThan(0)
    }
  })
})

describe('the held shard in MAIN', () => {
  it('on a phone or a narrow window its box is lifted onto the hotbar\'s top, into the pocket right of PLACE; the block stays', () => {
    const at = CSS.indexOf('@media (max-width: 1099px) {\n  .terrain-held--shard,\n  .terrain-held--card {')
    expect(at).toBeGreaterThan(-1)
    const rule = CSS.slice(at, CSS.indexOf('}', at))
    expect(rule).toContain('bottom: var(--dock-top, 99px)')
    expect(rule).toContain('--held: 88px')
    expect(rule).not.toContain('.terrain-held {')
  })

  it('dips when a placement goes out, as the block and the Charge do', () => {
    expect(SRC).toContain("st.deployStatus === 'done' && was.deployStatus !== 'done'")
    expect(SRC).toContain('terrain-held-charge__dip${dipCls}')
  })

  it('is mounted beside the carried block, on its own demand canvas, made once and only hidden for another slot', () => {
    expect(VIEW).toContain('<HeldShard />')
    expect(SRC).toContain('frameloop="demand"')
    expect(SRC).toContain("visibility: 'hidden'")
    expect(SRC).not.toMatch(/requestAnimationFrame/)
  })
})
