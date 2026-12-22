/**
 * A touch screen's view draws fewer pixels, and follows its frames (owner's
 * Android diag, 2026-12-03: 30 frames a second at best with the view at a
 * ratio of 2 and 4 samples, standing still as much as walking).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DPR_STEP, DprGovernor, FAILED_UP_MS, FAST_WINDOWS, GAP_MS, HOLD_AFTER_DROP_MS, HOLD_MAX_MS, SLOW_WINDOWS, TOUCH_MAX_DPR, TOUCH_MIN_DPR, TOUCH_SAMPLES, WINDOW_MS, heldDpr, touchStartDpr, viewDpr, type StallLog } from '../renderBudget'
import { FrameGate, TOUCH_IDLE_FRAME_MS } from '../../lib/frameGate'
import { composerBytes, viewSamples } from '../composerBudget'

/** Feeds frames `every` ms apart for `ms`, from `from`; returns the time reached and each ratio the governor gave. */
function run(g: DprGovernor, from: number, ms: number, every: number, stopAtChange = false): { at: number; changes: number[] } {
  const changes: number[] = []
  let t = from
  for (; t < from + ms; t += every) {
    const r = g.frame(t)
    if (r !== null) { changes.push(r); if (stopAtChange) return { at: t + every, changes } }
  }
  return { at: t, changes }
}

describe('the touch screen budget', () => {
  it('starts a phone at its own ratio, no more than 1.5 and no less than 1', () => {
    expect(touchStartDpr(2.625)).toBe(1.5)
    expect(touchStartDpr(1.25)).toBe(1.25)
    expect(touchStartDpr(0.75)).toBe(1)
    expect(touchStartDpr(0)).toBe(1)
  })

  it('leaves a desktop at 1 to 2, and draws the held tools on a touch screen at 1 (2026-12-06)', () => {
    expect(viewDpr(false)).toEqual([1, 2])
    expect(heldDpr(false)).toEqual([1, 2])
    expect(heldDpr(true)).toBe(TOUCH_MIN_DPR)
  })

  it('cuts the owner\'s phone view buffer from 63 MB to 21 MB (737 by 1433 at 4 samples, then 552 by 1076 at 2)', () => {
    const before = 737 * 1433
    const after = Math.round(368 * 1.5) * Math.round(717 * 1.5)
    expect(composerBytes(before, 4) / 1e6).toBeCloseTo(63.4, 0)
    expect(viewSamples(true, after)).toBe(TOUCH_SAMPLES)
    expect(composerBytes(after, viewSamples(true, after)) / 1e6).toBeLessThan(22)
    // Samples written per frame, colour and depth: 4.2 million before, 1.2 million after.
    expect((after * TOUCH_SAMPLES) / (before * 4)).toBeLessThan(0.3)
  })

  it('leaves a desktop\'s samples as they were', () => {
    expect(viewSamples(false, 1920 * 1080)).toBe(4)
    expect(viewSamples(false, 3840 * 2160)).toBe(2)
    expect(viewSamples(true, 3840 * 2160)).toBe(2)
  })
})

describe('the ratio follows the frames', () => {
  it('steps down a quarter only after 6 s of slow frames, and on down to 1, never below', () => {
    const g = new DprGovernor(1.5)
    const a = run(g, 0, SLOW_WINDOWS * WINDOW_MS + 100, 40)
    expect(a.changes).toEqual([1.5 - DPR_STEP])
    const b = run(g, a.at, 20 * WINDOW_MS, 40)
    expect(b.changes).toEqual([1])
    expect(g.ratio).toBe(TOUCH_MIN_DPR)
  })

  it('says it is spent only at the lowest ratio with frames still slow, and counts afresh once eased', () => {
    const g = new DprGovernor(1.25)
    expect(g.spent).toBe(false)
    const a = run(g, 0, SLOW_WINDOWS * WINDOW_MS + 100, 40)
    expect(a.changes).toEqual([1])
    // Just stepped to the lowest: not spent until as many slow windows again at it.
    expect(g.spent).toBe(false)
    const b = run(g, a.at, (SLOW_WINDOWS - 1) * WINDOW_MS - 200, 40)
    expect(g.spent).toBe(false)
    const c = run(g, b.at, 2 * WINDOW_MS, 40)
    expect(g.spent).toBe(true)
    g.eased()
    expect(g.spent).toBe(false)
    const d = run(g, c.at, SLOW_WINDOWS * WINDOW_MS + 200, 40)
    expect(g.spent).toBe(true)
    // Frames that are fine again: no longer spent.
    run(g, d.at, 2 * WINDOW_MS, 22)
    expect(g.spent).toBe(false)
    // A fast phone at its top ratio is never spent, nor a slow one that still has a ratio to give.
    const fast = new DprGovernor(1.5)
    run(fast, 0, 60_000, 16)
    expect(fast.spent).toBe(false)
  })

  it('holds at 30 to 55 frames a second: neither slow nor fast', () => {
    const g = new DprGovernor(1.5)
    expect(run(g, 0, 30_000, 22).changes).toEqual([])
  })

  it('steps back up only after fast frames for a while, and not soon after a step down', () => {
    const g = new DprGovernor(1.5)
    const slow = run(g, 0, SLOW_WINDOWS * WINDOW_MS + 100, 40)
    expect(slow.changes).toEqual([1.25])
    // Fast at once: held for HOLD_AFTER_DROP_MS from the drop.
    const early = run(g, slow.at, HOLD_AFTER_DROP_MS - 4 * WINDOW_MS, 16)
    expect(early.changes).toEqual([])
    const later = run(g, early.at, (FAST_WINDOWS + 6) * WINDOW_MS, 16)
    expect(later.changes).toEqual([1.5])
    // Never past the most.
    expect(run(g, later.at, 60_000, 16).changes).toEqual([])
    expect(g.ratio).toBe(TOUCH_MAX_DPR)
  })

  it('a few long frames among fast ones are not slow: the middle frame decides', () => {
    const g = new DprGovernor(1.5)
    let t = 0
    const changes: number[] = []
    for (let i = 0; i < 2000; i++) {
      t += i % 10 === 0 ? 120 : 16
      const r = g.frame(t)
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([])
  })

  it('never goes past the screen\'s own ratio: a ratio-1 tablet stays at 1', () => {
    const g = new DprGovernor(1, TOUCH_MIN_DPR, touchStartDpr(1))
    expect(run(g, 0, 120_000, 16).changes).toEqual([])
    expect(g.ratio).toBe(1)
    const h = new DprGovernor(1.25, TOUCH_MIN_DPR, touchStartDpr(1.25))
    const slow = run(h, 0, (SLOW_WINDOWS + 1) * WINDOW_MS, 40)
    expect(slow.changes).toEqual([1])
    expect(run(h, slow.at, 300_000, 16).changes).toEqual([1.25])
  })

  it('a step up that fails waits twice as long before the next, up to 10 minutes', () => {
    const g = new DprGovernor(1.5)
    let t = run(g, 0, (SLOW_WINDOWS + 1) * WINDOW_MS, 40).at
    expect(g.ratio).toBe(1.25)
    let hold = HOLD_AFTER_DROP_MS
    for (let i = 0; i < 8; i++) {
      // Fast until it steps up.
      const up = run(g, t, hold + (FAST_WINDOWS + 2) * WINDOW_MS, 16, true)
      expect(up.changes).toEqual([1.5])
      // Then slow at once: the step up failed, so the hold doubles.
      const down = run(g, up.at, (SLOW_WINDOWS + 1) * WINDOW_MS, 40)
      expect(down.changes).toEqual([1.25])
      expect(down.at - up.at).toBeLessThan(FAILED_UP_MS)
      hold = Math.min(HOLD_MAX_MS, hold * 2)
      expect(g.holdMs).toBe(hold)
      // Not up again before the new hold has passed.
      const early = run(g, down.at, hold - 2 * WINDOW_MS, 16)
      expect(early.changes).toEqual([])
      t = early.at
    }
    expect(g.holdMs).toBe(HOLD_MAX_MS)
  })

  it('frames whose gap held a long task are the main thread\'s, not the GPU\'s: they never step it down', () => {
    const g = new DprGovernor(1.5)
    const changes: number[] = []
    let t = 0
    for (let i = 0; i < 3000; i++) {
      t += 60
      const r = g.frame(t, { overlaps: () => true })
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([])
    expect(g.ratio).toBe(1.5)
  })

  it('a long task told only after the next frame has drawn still keeps its gap out', () => {
    const g = new DprGovernor(1.5)
    // Every slow gap holds a long task, told one frame late, as the browser tells them.
    const told: Array<{ a: number; b: number }> = []
    const stalls: StallLog = { overlaps: (a, b) => told.some((x) => x.a < b && x.b > a) }
    const changes: number[] = []
    let t = 0
    let pending: { a: number; b: number } | null = null
    for (let i = 0; i < 3000; i++) {
      const a = t
      t += 60
      const r = g.frame(t, stalls)
      if (pending) told.push(pending)
      pending = { a: a + 2, b: a + 58 }
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([])
    expect(g.ratio).toBe(1.5)
  })

  it('a phone held to 30 a second (Low Power Mode, a battery saver) that keeps up stays at 1.5', () => {
    const g = new DprGovernor(1.5)
    const changes: number[] = []
    let t = 0
    // Frames paced at 33.3 ms with a little jitter, for two minutes.
    for (let i = 0; i < 3600; i++) {
      t += 1000 / 30 + ((i * 7) % 5) - 2
      const r = g.frame(t)
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([])
    expect(g.ratio).toBe(1.5)
  })

  it('a phone held to 30 a second that falls well behind its cap still steps down', () => {
    const g = new DprGovernor(1.5)
    const changes: number[] = []
    let t = 0
    // The fastest tenth at the cap, the middle at 50 ms (20 a second).
    for (let i = 0; i < 200; i++) {
      t += i % 5 === 0 ? 1000 / 30 : 50
      const r = g.frame(t)
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([1.25])
  })

  it('with the touch idle rate (30 a second), a still phone never steps down: idle frames are not fed', () => {
    const gate = new FrameGate(TOUCH_IDLE_FRAME_MS)
    const g = new DprGovernor(1.5)
    const changes: number[] = []
    gate.wake(0)
    // Two minutes of a 60 Hz display, standing still: the driver's rule, busy false.
    for (let i = 0; i < 60 * 120; i++) {
      const t = 1000 + i * (1000 / 60)
      if (!gate.shouldDraw(t, false)) continue
      if (gate.awake(t)) { const r = g.frame(t); if (r !== null) changes.push(r) } else g.reset()
    }
    expect(changes).toEqual([])
    expect(g.ratio).toBe(1.5)
  })

  it('a gap (the tab hidden, the view covered) is not a frame', () => {
    const g = new DprGovernor(1.5)
    let t = 0
    const changes: number[] = []
    for (let i = 0; i < 400; i++) {
      t += i % 5 === 0 ? GAP_MS + 1 : 16
      const r = g.frame(t)
      if (r !== null) changes.push(r)
    }
    expect(changes).toEqual([])
  })
})

describe('the view uses it', () => {
  const read = (f: string): string => fs.readFileSync(path.resolve(__dirname, f), 'utf8')
  it('the canvas takes its ratio from the budget, and the stream keeps its own', () => {
    expect(read('../Scene.tsx')).toMatch(/dpr=\{isBroadcast\(\) \? broadcastDpr\(\) : viewDpr\(\)\}/)
  })
  it('the frame driver feeds only full-rate frames, applies the ratio and resizes the composer with it', () => {
    const driver = read('../frameDriver.tsx')
    expect(driver).toMatch(/if \(busy \|\| gate\.awake\(t\)\) ratio = governor\.frame\(t, stalls \?\? undefined, soft\.on \? SOFT_DPR : Infinity\)\s*\n\s*else governor\.reset\(\)/)
    expect(driver).toMatch(/new DprGovernor\(rememberedGovernorDpr\(\) \?\? get\(\)\.viewport\.dpr, TOUCH_MIN_DPR, touchStartDpr\(window\.devicePixelRatio\)\)/)
    expect(driver).toMatch(/state\.setDpr\(ratio\)/)
    expect(driver).toMatch(/state\.setSize\(width, height/)
  })
  it('the held things draw at the held range, in the one canvas they share', () => {
    expect(read('../heldStage.tsx')).toMatch(/root\.configure\(\{ gl: GL, dpr: heldDpr\(\)/)
    for (const f of ['HeldCompiler', 'HeldCharge', 'HeldFlare', 'HeldShard', 'HeldGenesis', 'HeldLaunchPanel']) {
      expect(read(`../../terrain/${f}.tsx`)).toMatch(/<HeldView shown=/)
      expect(read(`../../terrain/${f}.tsx`)).not.toMatch(/<Canvas/)
    }
  })
})
