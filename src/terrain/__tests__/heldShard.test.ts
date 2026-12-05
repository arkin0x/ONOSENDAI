/**
 * A shard in hand fits the held block's footprint whatever its shape (owner, 2026-12-05: "resize the shard so that no
 * matter what it is, it fits the screen profile of the held block"): terrain/HeldShard.tsx heldShardFit.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { heldShardFit } from '../HeldShard'
import { LEAN, TILT, TURN, heldChargeFit } from '../HeldCharge'

const SRC = readFileSync(join(__dirname, '..', 'HeldShard.tsx'), 'utf8')
const VIEW = readFileSync(join(__dirname, '..', 'TerrainView.tsx'), 'utf8')

/** How far a fitted box reaches on screen, tall and wide, tilted and turned as it is held. */
function reach(box: { min: number[]; max: number[] }): { tall: number; wide: number } {
  const f = heldShardFit(box)
  const w = (box.max[0] - box.min[0]) * f.scale, h = (box.max[1] - box.min[1]) * f.scale, d = (box.max[2] - box.min[2]) * f.scale
  return { tall: h * Math.cos(TILT) + d * Math.abs(Math.sin(TILT)), wide: w * Math.cos(TURN) + d * Math.abs(Math.sin(TURN)) }
}

describe('heldShardFit', () => {
  const cube = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }
  const footprint = Math.max(reach(cube).tall, reach(cube).wide)

  it('a tall candle stand, a wide platform and a tiny gem each fill the same footprint as a held block', () => {
    const candle = { min: [-1, 0, -1], max: [1, 30, 1] }
    const platform = { min: [-40, 0, -40], max: [40, 2, 40] }
    const gem = { min: [0.1, 0.1, 0.1], max: [0.2, 0.25, 0.2] }
    for (const box of [candle, platform, gem]) {
      const r = reach(box)
      expect(Math.max(r.tall, r.wide)).toBeCloseTo(footprint, 6)
    }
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

  it('a wide, flat thing is lifted so its top stands where a block\'s does; a tall one is not', () => {
    const flat = heldShardFit({ min: [-40, 0, -40], max: [40, 2, 40] })
    const r = reach({ min: [-40, 0, -40], max: [40, 2, 40] })
    expect(flat.lift).toBeCloseTo((footprint - r.tall) / 2, 6)
    expect(flat.lift).toBeGreaterThan(0)
    expect(heldShardFit({ min: [-1, 0, -1], max: [1, 30, 1] }).lift).toBeCloseTo(0, 6)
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
  it('is mounted beside the carried block, on its own demand canvas, made once and only hidden for another slot', () => {
    expect(VIEW).toContain('<HeldShard />')
    expect(SRC).toContain('frameloop="demand"')
    expect(SRC).toContain("visibility: 'hidden'")
    expect(SRC).not.toMatch(/requestAnimationFrame/)
  })
})
