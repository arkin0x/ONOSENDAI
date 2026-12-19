/**
 * A shard in hand fits the held block's footprint whatever its shape (owner, 2026-12-05: "resize the shard so that no
 * matter what it is, it fits the screen profile of the held block"): terrain/HeldShard.tsx heldShardFit.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LONG_MAX, SHORT_MIN, heldShardFit, heldShardReach, placedOut } from '../HeldShard'
import { HELD_SHARE, LEAN, TILT, TURN, heldChargeFit } from '../HeldCharge'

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

  it('with room to keep (a phone\'s box), it stops short: a tall thing drawn smaller, its foot kept, never over the top it may reach', () => {
    const candle = { min: [-1, 0, -1], max: [1, 30, 1] }
    const free = heldShardReach(candle)
    // With no limit it grows LONG_MAX footprints up from the footprint's foot, half a footprint under the middle (as
    // the camera draws it, near corners larger: within about a tenth).
    expect(Math.abs(free.foot + HELD_SHARE / 2)).toBeLessThan(0.05)
    expect(Math.abs(free.top - (-HELD_SHARE / 2 + LONG_MAX * HELD_SHARE))).toBeLessThan(0.12)
    for (const up of [0.9, 0.42]) {
      const r = heldShardReach(candle, { up, down: Infinity, left: Infinity })
      expect(r.top).toBeCloseTo(up, 3)
      expect(Math.abs(r.foot + HELD_SHARE / 2)).toBeLessThan(0.05)
      // Smaller, its proportions kept (one scale).
      expect(heldShardFit(candle, { up, down: Infinity, left: Infinity }).scale).toBeLessThan(heldShardFit(candle).scale)
    }
    // A cube under a top lower than the footprint's: its top there, its foot about the footprint's (its near corner
    // drawn a little larger and lower), drawn a little smaller to fit between.
    const cube = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }
    const c = heldShardReach(cube, { up: 0.42, down: Infinity, left: Infinity })
    expect(c.top).toBeCloseTo(0.42, 3)
    expect(c.foot).toBeGreaterThanOrEqual(-HELD_SHARE / 2 - 0.2)
    expect(heldShardFit(cube, { up: 0.42, down: Infinity, left: Infinity }).scale).toBeLessThan(heldShardFit(cube).scale)
    // Room it does not reach changes nothing.
    expect(heldShardFit(cube, { up: 5, down: 5, left: 5 })).toEqual(heldShardFit(cube))
  })

  it('in a phone\'s pocket, room below kept as well: whatever it is, it stands in the box, drawn smaller rather than go behind the hotbar', () => {
    const room = { up: 0.42, down: 0.48, left: 0.95 }
    for (const box of [{ min: [-1, 0, -1], max: [1, 30, 1] }, { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }, { min: [-40, 0, -40], max: [40, 2, 40] }, { min: [0, 0, 0], max: [40, 2, 2] }]) {
      const r = heldShardReach(box, room)
      // As the camera draws it, its near corners larger: inside the room, to a thousandth of a box.
      expect(r.top).toBeLessThanOrEqual(room.up + 1e-3)
      expect(r.foot).toBeGreaterThanOrEqual(-room.down - 1e-3)
      expect(r.left).toBeGreaterThanOrEqual(-room.left - 1e-3)
      expect(r.right).toBeLessThanOrEqual(HELD_SHARE / 2 + 0.15)
    }
    // A cube, a footprint tall, is drawn a little smaller to stand in it.
    const cube = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }
    expect(heldShardFit(cube, room).scale).toBeLessThan(heldShardFit(cube).scale)
  })

  it('with room to keep on the left, a wide thing stops short of it, its right side kept', () => {
    const platform = { min: [-40, 0, -40], max: [40, 2, 40] }
    const free = heldShardReach(platform)
    expect(free.left).toBeLessThan(-1)
    const r = heldShardReach(platform, { up: 0.42, down: 0.48, left: 1 })
    expect(r.left).toBeGreaterThanOrEqual(-1 - 1e-3)
    expect(r.left).toBeLessThan(-0.95)
    expect(Math.abs(r.right - HELD_SHARE / 2)).toBeLessThan(0.1)
    expect(r.top).toBeLessThanOrEqual(0.42 + 1e-3)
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
  it('up to 1100px wide its 88px box stands in the empty corner on the bottom row\'s line; under 600px in the pocket over the hotbar; the block stays', () => {
    const at = CSS.indexOf('@media (max-width: 1100px) {\n  .terrain-held--shard,\n  .terrain-held--card {')
    expect(at).toBeGreaterThan(-1)
    const wide = CSS.slice(at, CSS.indexOf('\n}', at))
    expect(wide).toContain('bottom: var(--dock-bottom, 6px)')
    expect(wide).toContain('right: calc(var(--controls-right) + 6px)')
    expect(wide).toContain('--held: 88px')
    expect(wide).toContain('.terrain-held--shard { --held-up: 0.9; --held-left: 0.87; }')
    expect(wide).not.toContain('.terrain-held {')
    // 1100 is the phone layout's last width (the stylesheet's max-width 1100px), so no width falls between the rules.
    expect(CSS).not.toContain('@media (max-width: 1099px) {\n  .terrain-held--shard')
    const from = CSS.indexOf('@media (max-width: 599px) {\n  .terrain-held--shard,')
    const pocket = CSS.slice(from, CSS.indexOf('\n}', from))
    expect(pocket).toContain('bottom: var(--dock-top, 99px);')
    // Never taller than the room under DOWN's foot, and room kept above and to the left (heldShardLayout.test.tsx measures both).
    expect(pocket).toContain('--held: min(88px, calc(var(--walkside-bottom) + var(--walkside-lift) + var(--gravity-h) + var(--arc-gap) - var(--dock-top, 99px) - 2px));')
    expect(pocket).toContain('.terrain-held--shard { --held-up: 0.42; --held-down: 0.48; --held-left: 0.95; }')
    // The component reads the room from the stylesheet, again when the window changes.
    expect(SRC).toContain("getPropertyValue(k)")
    expect(SRC).toContain("addEventListener('resize', read)")
  })

  it('a card\'s icon is sized to its card up to 1100px wide, not a fixed size; a desktop keeps its 44px', () => {
    const at = CSS.indexOf('@media (max-width: 1100px) {\n  .terrain-held--shard,\n  .terrain-held--card {')
    expect(CSS.slice(at, CSS.indexOf('\n}', at))).toContain('.terrain-held-card svg { width: 60%; height: 60%; }')
    expect(SRC).toContain('size={44}')
  })

  it('dips when a placement goes out, as the block and the Charge do', () => {
    expect(SRC).toContain("st.deployStatus === 'done' && was.deployStatus !== 'done'")
    expect(SRC).toContain('terrain-held-charge__dip${dipCls}')
  })

  it('dips once per placement from MAIN, the cards staying up for AGAIN (store/mainPlace.ts, useShards repeatable)', () => {
    // A shard placed from MAIN's cards: sent, done with the same shard lined up again, then placed again, then DONE.
    const steps = ['idle', 'working', 'done', 'done', 'working', 'done', 'idle'].map((deployStatus) => ({ deployStatus }))
    const dips = steps.slice(1).filter((st, i) => placedOut(st, steps[i])).length
    expect(dips).toBe(2)
  })

  it('goes from the corner while the placing cards are up over MAIN, as under the bag', () => {
    expect(CSS).toContain('body:has(.deploybar--main) .terrain-held { visibility: hidden; }')
  })

  it('is mounted beside the carried block, drawn on demand in the shared held canvas, made once and only hidden for another slot', () => {
    expect(VIEW).toContain('<HeldShard />')
    // The one canvas every held thing shares (scene/heldStage.tsx) draws on demand.
    expect(SRC).toContain('<HeldView shown={on}')
    expect(readFileSync(join(__dirname, '../../scene/heldStage.tsx'), 'utf8')).toContain("frameloop: 'demand'")
    expect(SRC).toContain("visibility: 'hidden'")
    expect(SRC).not.toMatch(/requestAnimationFrame/)
  })
  // Owner, 2026-12-15: a composite shard on the hotbar "only shows the boxes and nothing else". A shard of yours in
  // hand is drawn and measured with its pieces from your workshop first, as its SHARDS row is; what you found or were
  // given is drawn as everyone sees it.
  it('a shard of yours is drawn and measured with your own pieces; an item\'s shard with the relays\' alone', () => {
    expect(SRC).toMatch(/<OwnPartsContext\.Provider value=\{own\}>\s*<ShardMesh shard=\{shard\} lit still \/>/)
    expect(SRC).toContain('measureModel(shard, own)')
    expect(SRC).toContain('own: own !== null')
  })
})
