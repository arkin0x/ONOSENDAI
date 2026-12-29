/**
 * brawlerRound3.test.ts - the Brawler, round 3 (owner, 2026-12-28; onosendai/ships/SHIP-CAPABILITIES.md):
 * - W held on the keyboard locks the first step after two seconds, whatever the keyboard sends while it is held: its
 *   repeats, or a let go and a press for each repeat, or a first press the seat never heard.
 * - the sides and the back thrust ease on the forward band's own curve up to its top, 7, and spring back to 0 when let
 *   go; every other ship as it was.
 */

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../../blueprint/devGrant')>()), previewHost: () => true }))
import { BRAWLER, SAILFIN } from '../../shipDef'
import { bandFrame, holdReverse, pushSide, throttleUpLet, useShip, REPEAT_GAP_MS } from '../../../../store/useShip'
import { shipDrive } from '../../drive'
import { walkKeyDown, walkKeyUp } from '../../../../hooks/useKeyboard'
import { useCyberspace } from '../../../../store/useCyberspace'
import { BRAWLER_EYE, BRAWLER_SCALE, SEAT_WIDE, launcherMatrix } from '../model'
import { TUBES_LOCAL, brawlerMuzzle, brawlerSeat, tubeOf } from '../launch'
import { muzzleFlash, noteSeatLaunch, seatShot, MUZZLE_FLASH_MS } from '../../seatWeapon'
import { LOCK_S, BURST_S, BURST_GROW, markPose, newMarkPose } from '../targetMarks'
import { ROUNDS_SHARE, roundsFor } from '../../gatling'
import { Vector3 } from 'three'

const a = BRAWLER.analog!
const S = () => useShip.getState()
let clock = 0
const key = (code: string, repeat = false) => ({ code, repeat, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
const sit = (kind: typeof BRAWLER): void => { useShip.setState({ seated: kind, step: 0, burn: false, reverse: false, ease: 0 }) }
/** Frames of 16 ms for `ms`, each with whatever `each` does first (a repeat, say). */
function frames(ms: number, each?: () => void): void {
  for (let t = 0; t < ms; t += 16) { clock += 16; each?.(); bandFrame(clock) }
}

beforeEach(() => {
  clock = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  useCyberspace.setState({ walking: true })
})
afterEach(() => {
  walkKeyUp('KeyW'); walkKeyUp('KeyS'); pushSide(0); throttleUpLet(clock); frames(1000)
  useShip.setState({ seated: null, step: 0, burn: false, reverse: false, ease: 0 })
  vi.restoreAllMocks()
})

describe('W held on the keyboard reaches the first step (owner, 2026-12-28: "with the keyboard I can\'t get the throttle to stage 1")', () => {
  it('a press, the keyboard\'s repeats every 33 ms, two seconds: the first step, which holds once let go', () => {
    sit(BRAWLER)
    expect(walkKeyDown(key('KeyW'))).toBe(true)
    let n = 0
    frames(a.lockMs - 100, () => { if (++n % 2 === 0) walkKeyDown(key('KeyW', true)) })
    expect(S().step).toBe(0)
    expect(S().ease).toBeGreaterThan(0.8)
    frames(200, () => walkKeyDown(key('KeyW', true)))
    expect(S().step).toBe(1)
    walkKeyUp('KeyW')
    frames(1000)
    expect(S().step).toBe(1)
    expect(shipDrive.cruise).toBe(7)
  })

  it('a keyboard that sends each repeat as a let go and a press is still one hold', () => {
    sit(BRAWLER)
    walkKeyDown(key('KeyW'))
    // The keyboard's pause before it repeats, then a let go and a press every 48 ms.
    frames(400)
    for (let t = 400; t < a.lockMs + 600; t += 48) {
      frames(32)
      walkKeyUp('KeyW')
      frames(16)
      walkKeyDown(key('KeyW'))
    }
    expect(S().step).toBe(1)
    walkKeyUp('KeyW')
    frames(1000)
    expect(S().step).toBe(1)
  })

  it('a first press the seat never heard: the repeats begin the hold', () => {
    sit(BRAWLER)
    walkKeyDown(key('KeyW', true))
    expect(S().ease).toBeGreaterThan(0)
    frames(a.lockMs + 50, () => walkKeyDown(key('KeyW', true)))
    expect(S().step).toBe(1)
  })

  it('two taps further apart than a repeat are two taps: each a nudge that springs back, never the first step', () => {
    sit(BRAWLER)
    for (let i = 0; i < 6; i++) {
      walkKeyDown(key('KeyW')); frames(80); walkKeyUp('KeyW'); frames(REPEAT_GAP_MS + 300)
    }
    expect(S().step).toBe(0)
    expect(S().ease).toBe(0)
  })
})

describe('the sides and the back thrust on the band\'s curve (owner, 2026-12-28: "the forward speed should be the same as the sideways speeds")', () => {
  it('S held at a standstill eases back to 7 over the band\'s time, and springs to 0 let go', () => {
    sit(BRAWLER)
    walkKeyDown(key('KeyS'))
    frames(32)
    expect(shipDrive.cruise).toBeLessThan(0)
    expect(shipDrive.cruise).toBeGreaterThan(-7 * (a.tap + 0.1))
    frames(a.lockMs)
    expect(shipDrive.cruise).toBeCloseTo(-7, 6)
    frames(1000)
    expect(shipDrive.cruise).toBeCloseTo(-7, 6)
    walkKeyUp('KeyS')
    frames(32)
    expect(shipDrive.cruise).toBeLessThan(0)
    frames(a.springMs + 32)
    expect(shipDrive.cruise).toBe(0)
  })

  it('a side push eases to 7 a second sideways on the same curve and springs back; up and down keep their thrust', () => {
    sit(BRAWLER)
    pushSide(1)
    frames(32)
    expect(shipDrive.analogSide).toBeGreaterThan(0)
    expect(shipDrive.analogSide).toBeLessThan(a.tap + 0.1)
    expect(shipDrive.sideTop).toBe(BRAWLER.steps[1])
    expect(shipDrive.sideTop).toBe(7)
    frames(a.lockMs)
    expect(shipDrive.analogSide).toBe(1)
    pushSide(-1)
    frames(16)
    expect(shipDrive.analogSide).toBeLessThan(0)
    pushSide(0)
    frames(a.springMs + 32)
    expect(shipDrive.analogSide).toBe(0)
    expect(shipDrive.thrust).toBe(BRAWLER.thrust)
    expect(BRAWLER.thrust).toBe(7)
  })

  it('the Sailfin as it was: back thrust at once, no eased sides', () => {
    sit(SAILFIN)
    holdReverse(true)
    frames(32)
    expect(shipDrive.cruise).toBe(-SAILFIN.thrust)
    expect(shipDrive.analogSide).toBeNull()
    holdReverse(false)
  })
})


describe('the missiles leave from the launchers\' tube mouths (owner, 2026-12-28: "the missiles don\'t look like they are coming from the actual swarm pod launchers")', () => {
  // The right launcher's seven mouths in the ship's units (brawler-final-pivots.json tubeMuzzles); the left is their mirror.
  const PIVOTS: ReadonlyArray<readonly [number, number, number]> = [
    [1.6249, 2.0321, -1.6896], [1.8891, 1.9866, -2.2642], [1.7091, 2.2982, -2.2483], [1.4449, 2.3437, -1.6737],
    [1.3606, 2.0776, -1.115], [1.5406, 1.766, -1.1308], [1.8048, 1.7205, -1.7054],
  ]
  /** A tube's mouth is about 0.18 across (the seven in a launcher some 1.1): a spawn must be inside it. */
  const MOUTH_R = 0.09 * BRAWLER_SCALE
  // Looking along -Z with +Y up, from the origin: the ship's own axes, so a point is the model's, scaled, from the eye.
  const eye = [0, 0, 0], frame = { F: [0, 0, -1], R: [1, 0, 0], V: [0, 1, 0] }
  const fromEye = (p: readonly number[], side: 1 | -1): number[] => [(side * p[0] - BRAWLER_EYE[0]) * BRAWLER_SCALE, (p[1] - BRAWLER_EYE[1]) * BRAWLER_SCALE, (p[2] - BRAWLER_EYE[2]) * BRAWLER_SCALE]

  afterEach(() => { shipDrive.outsideAim = false; brawlerSeat.place = null; brawlerSeat.dip = 0.03 })

  it('seen from outside, every launch starts inside its tube\'s mouth, each side, every tube', () => {
    shipDrive.outsideAim = true
    brawlerSeat.place = SEAT_WIDE
    const out = [0, 0, 0]
    for (const side of [1, -1] as const) for (let tube = 0; tube < 7; tube++) {
      brawlerMuzzle(eye, frame, side, tube, out)
      const want = fromEye(PIVOTS[tube], side)
      expect(Math.hypot(out[0] - want[0], out[1] - want[1], out[2] - want[2])).toBeLessThan(MOUTH_R)
    }
  })

  it('from the seat, a launch starts at the mouth as the seat draws the launcher', () => {
    brawlerSeat.place = SEAT_WIDE; brawlerSeat.dip = 0
    const out = [0, 0, 0]
    for (const side of [1, -1] as const) for (let tube = 0; tube < 7; tube++) {
      brawlerMuzzle(eye, frame, side, tube, out)
      const v = new Vector3(...TUBES_LOCAL[tube]).applyMatrix4(launcherMatrix(SEAT_WIDE, side))
      const want = [(v.x - BRAWLER_EYE[0]) * BRAWLER_SCALE, (v.y - BRAWLER_EYE[1]) * BRAWLER_SCALE, (v.z - BRAWLER_EYE[2]) * BRAWLER_SCALE]
      expect(Math.hypot(out[0] - want[0], out[1] - want[1], out[2] - want[2])).toBeLessThan(MOUTH_R)
    }
  })

  it('the sides take turns and the tubes go round; each launch flashes its own tube\'s mouth', () => {
    // useSwarm's launches: the sides one after another, shot n from tube floor(n / 2).
    const seen: string[] = []
    for (let shot = 0; shot < 14; shot++) {
      const side = shot % 2 === 0 ? 1 : -1
      noteSeatLaunch(side, tubeOf(Math.floor(shot / 2)), 1000 + shot * 50)
      seen.push(`${side}:${(side > 0 ? seatShot.right : seatShot.left).tube}`)
    }
    expect(new Set(seen).size).toBe(14)
    expect(muzzleFlash(-1, 1000 + 13 * 50)).toBe(1)
    expect(muzzleFlash(-1, 1000 + 13 * 50 + MUZZLE_FLASH_MS)).toBe(0)
  })
})

describe('a triangle on each missile in the display (owner, 2026-12-28)', () => {
  it('its sides fade in turning round the centre, lock flat side up, then grow and fade as it blows', () => {
    const p = newMarkPose()
    expect(markPose(-0.1, -1, false, p)).toBeNull()
    const early = markPose(0.05, -1, false, p)!
    expect(early.sides[0].opacity).toBeGreaterThan(early.sides[2].opacity)
    expect(early.sides[0].turn).toBeGreaterThan(0)
    expect(early.sides[0].scale).toBeGreaterThan(1)
    const locked = markPose(LOCK_S + 0.01, -0.5, false, p)!
    for (const s of locked.sides) { expect(s.opacity).toBeCloseTo(1, 6); expect(s.turn).toBeCloseTo(0, 6); expect(s.scale).toBeCloseTo(1, 6) }
    expect(locked.grow).toBe(1)
    const blowing = markPose(1, BURST_S / 2, false, p)!
    expect(blowing.grow).toBeGreaterThan(1)
    expect(blowing.opacity).toBeLessThan(1)
    expect(markPose(1, BURST_S * 0.999, false, p)!.grow).toBeLessThanOrEqual(BURST_GROW)
    expect(markPose(1, BURST_S, false, p)).toBeNull()
    // Less motion: they only fade in.
    const calm = markPose(0.05, -1, true, p)!
    for (const s of calm.sides) { expect(s.turn).toBe(0); expect(s.scale).toBe(1) }
  })
})

describe('the gatling loosens blocks in a tenth of round 2\'s rounds (round 3 halved them; owner, round 9: five times as effective)', () => {
  it('a common block takes 1 to 3 rounds, never fewer than 1', () => {
    expect(ROUNDS_SHARE).toBe(0.1)
    for (let k = 0; k <= 16; k++) { expect(roundsFor(1, k)).toBeLessThanOrEqual(3); expect(roundsFor(1, k)).toBeGreaterThanOrEqual(1) }
    expect(roundsFor(1, 8)).toBe(1)
  })
})
