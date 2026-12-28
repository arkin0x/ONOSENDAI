/**
 * brawlerRound2.test.ts - the Brawler, round 2 (owner, 2026-12-28; onosendai/ships/SHIP-CAPABILITIES.md):
 * - its own throttle: an analog band from 0 up to the first step that springs back once let go; the steps 7, 8, 12 and
 *   16 hold; Shift is the afterburner at 24. W tapped is a short push up the band, never the first step; W held eases up
 *   and locks the first step after two seconds; S on the first step drops back into the band. Every other ship as it was.
 * - the gatling's rounds: a common block some 3 to 6 (halved in round 3), the rare ones far more; a block takes them, then comes loose.
 * - 9,999 rounds come with a Brawler made, kept with the ship and carried to your other devices; a preview grant's are
 *   its own and never synced.
 * The strikes themselves (LAUNCH in the seat, FIRE loosening a block, others' blocks resisting) are in
 * store/__tests__/swarmPod.test.ts, beside the swarm pod's.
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

import { afterEach, describe, expect, it, vi } from 'vitest'
// The preview's host (lib/blueprint/devGrant.ts): a test has no location, which reads as production.
vi.mock('../../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../../blueprint/devGrant')>()), previewHost: () => true }))
import { BRAWLER, SAILFIN, SKIFF } from '../../shipDef'
import { askedSpeed, bandEase, springEase } from '../../analogThrottle'
import { AnalogDrag, BAND_DETENTS, DETENT_PX } from '../../throttleDrag'
import { bandFrame, holdBurn, setThrottle, throttleDown, throttleUp, throttleUpLet, useShip } from '../../../../store/useShip'
import { shipDrive } from '../../drive'
import { BLOCK_WEIGHT, GATLING_RANGE, HitTally, roundsFor } from '../../gatling'
import { B } from '../../../terrain/generate'
import { emptyInventory, roundsHeld, spentRounds, withShip, withoutGrantedShips } from '../../../terrain/terrainDb'
import { ROUNDS, deltaOf, emptyRecord, inventoryFrom, withDelta } from '../../../inventoryRecord'

const sit = (kind: typeof BRAWLER): void => { useShip.setState({ seated: kind, step: 0, burn: false, reverse: false, ease: 0 }) }
const S = () => useShip.getState()
const a = BRAWLER.analog!

afterEach(() => { throttleUpLet(0); useShip.setState({ seated: null, step: 0, burn: false, reverse: false, ease: 0 }) })

describe('the Brawler\'s throttle (owner, 2026-12-28)', () => {
  it('is its own: steps 7, 8, 12 and 16 over an analog band, the afterburner 24; the Sailfin and the Skiff have none', () => {
    expect(BRAWLER.steps).toEqual([0, 7, 8, 12, 16])
    expect(BRAWLER.burn).toBe(24)
    expect(a.lockMs).toBe(2000)
    expect(a.tone).toBe('orange')
    expect(SAILFIN.analog).toBeUndefined()
    expect(SKIFF.analog).toBeUndefined()
    expect(askedSpeed(BRAWLER.steps, 0, 0.5, true)).toBe(3.5)
    expect(askedSpeed(SAILFIN.steps, 0, 0.5, false)).toBe(0)
  })

  it('W tapped is a short push up the band that never reaches the first step, and springs back to 0', () => {
    sit(BRAWLER)
    throttleUp(1000)
    expect(S().step).toBe(0)
    expect(S().ease).toBeGreaterThan(0)
    expect(S().ease).toBeLessThan(1)
    bandFrame(1080)
    throttleUpLet(1100)
    bandFrame(1100)
    expect(S().step).toBe(0)
    const pushed = S().ease
    expect(pushed).toBeGreaterThan(0)
    expect(shipDrive.cruise).toBeGreaterThan(0)
    expect(shipDrive.cruise).toBeLessThan(BRAWLER.steps[1])
    bandFrame(1100 + a.springMs / 2)
    expect(S().ease).toBeLessThan(pushed)
    bandFrame(1100 + a.springMs + 1)
    expect(S().ease).toBe(0)
    expect(S().step).toBe(0)
    expect(shipDrive.cruise).toBe(0)
  })

  it('W held eases up the band and locks the first step after two seconds, and not before', () => {
    sit(BRAWLER)
    throttleUp(0)
    let was = S().ease
    for (let t = 200; t < a.lockMs; t += 200) {
      bandFrame(t)
      expect(S().step).toBe(0)
      expect(S().ease).toBeGreaterThanOrEqual(was)
      was = S().ease
    }
    bandFrame(a.lockMs - 1)
    expect(S().step).toBe(0)
    bandFrame(a.lockMs)
    expect(S().step).toBe(1)
    expect(S().ease).toBe(0)
    // Let go once locked: the step holds.
    throttleUpLet(a.lockMs + 10)
    bandFrame(a.lockMs + 2000)
    expect(S().step).toBe(1)
    expect(shipDrive.cruise).toBe(7)
  })

  it('from the first step W and S step through the detents, which hold; S on the first drops back into the band and springs to 0', () => {
    sit(BRAWLER)
    setThrottle(1)
    throttleUp(0); throttleUpLet(10)
    expect(S().step).toBe(2)
    expect(shipDrive.cruise).toBe(8)
    throttleUp(20); throttleUp(30); throttleUp(40)
    expect(S().step).toBe(4)
    expect(shipDrive.cruise).toBe(16)
    bandFrame(5000)
    expect(S().step).toBe(4)
    throttleDown(5000); throttleDown(5010); throttleDown(5020)
    expect(S().step).toBe(1)
    throttleDown(6000)
    expect(S().step).toBe(0)
    expect(S().ease).toBe(1)
    bandFrame(6000 + a.springMs / 2)
    expect(S().ease).toBeGreaterThan(0)
    expect(S().ease).toBeLessThan(1)
    bandFrame(6000 + a.springMs + 1)
    expect(S().ease).toBe(0)
  })

  it('Shift is the afterburner at 24, back to the step on letting go', () => {
    sit(BRAWLER)
    setThrottle(2)
    holdBurn(true)
    expect(shipDrive.cruise).toBe(24)
    holdBurn(false)
    expect(S().step).toBe(2)
    expect(shipDrive.cruise).toBe(8)
  })

  it('the Sailfin and the Skiff as they were: W is one step, no band', () => {
    for (const k of [SAILFIN, SKIFF]) {
      sit(k)
      throttleUp(0)
      expect(S().step).toBe(1)
      expect(S().ease).toBe(0)
      bandFrame(3000)
      expect(S().step).toBe(1)
      throttleDown(3000)
      expect(S().step).toBe(0)
      expect(S().ease).toBe(0)
    }
  })

  it('the band\'s easing and spring, by themselves', () => {
    expect(bandEase(0, a)).toBeCloseTo(a.tap)
    expect(bandEase(a.lockMs, a)).toBe(1)
    expect(springEase(0.5, 0, a)).toBe(0.5)
    expect(springEase(0.5, a.springMs, a)).toBe(0)
  })

  it('the orange throttle on touch: the band follows the thumb, the steps hold as detents, past the top the afterburner', () => {
    const top = BRAWLER.steps.length - 1
    const d = new AnalogDrag(0, 0, top)
    const low = d.move(0, -DETENT_PX * 0.5)
    expect(low.step).toBe(0)
    expect(low.ease).toBeGreaterThan(0)
    expect(d.end(low)).toBe(0)
    const first = d.move(0, -DETENT_PX * BAND_DETENTS)
    expect(first.step).toBe(1)
    const third = d.move(0, -DETENT_PX * (BAND_DETENTS + 2))
    expect(third.step).toBe(3)
    expect(d.end(third)).toBe(3)
    const burn = d.move(0, -DETENT_PX * (BAND_DETENTS + top))
    expect(burn.burn).toBe(true)
    expect(d.end(burn)).toBe(3)
    const back = new AnalogDrag(0, 0, top).move(0, DETENT_PX)
    expect(back.reverse).toBe(true)
  })
})

describe('the gatling\'s rounds (coordinator, 2026-12-28)', () => {
  it('a common block takes some 3 to 6 rounds (halved in round 3: "the blocks seem too resilient"); the rare ones far more', () => {
    for (let k = 5; k <= 11; k++) {
      const n = roundsFor(1, k)
      expect(n).toBeGreaterThanOrEqual(3)
      expect(n).toBeLessThanOrEqual(6)
    }
    expect(roundsFor(1, 8)).toBe(3)
    expect(roundsFor(B.GENESIS, 8)).toBeGreaterThan(50)
    expect(roundsFor(B.RELIC, 8)).toBeGreaterThan(roundsFor(B.GIBSONITE, 8))
    expect(BLOCK_WEIGHT[B.GENESIS]).toBeGreaterThan(BLOCK_WEIGHT[B.GIBSONITE])
    expect(GATLING_RANGE).toBe(64)
  })

  it('a block comes loose on exactly the round it needs, and is then forgotten', () => {
    const t = new HitTally()
    for (let i = 0; i < 5; i++) expect(t.hit('1,2,3', 6)).toBe(false)
    expect(t.share('1,2,3')).toBeCloseTo(5 / 6)
    expect(t.hit('1,2,3', 6)).toBe(true)
    expect(t.share('1,2,3')).toBe(0)
  })
})

describe('the Brawler\'s 9,999 rounds (coordinator, 2026-12-28)', () => {
  it('come with a Brawler made, once; spent from; a preview grant\'s are its own and go with it', () => {
    const made = withShip(emptyInventory(), BRAWLER, 'made')
    expect(made.rounds).toBe(9999)
    expect(roundsHeld(made)).toBe(9999)
    expect(roundsHeld(spentRounds(made, 10))).toBe(9989)
    const granted = withShip(emptyInventory(), BRAWLER, 'granted')
    expect(granted.rounds ?? 0).toBe(0)
    expect(roundsHeld(granted)).toBe(9999)
    expect(roundsHeld(withoutGrantedShips(granted))).toBe(0)
    expect(withShip(emptyInventory(), SAILFIN, 'made').rounds).toBeUndefined()
  })

  it('are carried to your other devices: spent on one, the other holds the same', () => {
    const made = withShip(emptyInventory(), BRAWLER, 'made')
    let r = withDelta(emptyRecord(), 'phone', deltaOf(emptyInventory(), made), 100)
    const spent = spentRounds(made, 250)
    r = withDelta(r, 'phone', deltaOf(made, spent), 101)
    const other = inventoryFrom(emptyInventory(), r)
    expect(other.rounds).toBe(9749)
    expect(ROUNDS).toBe('gatling_round')
    // The preview's own are never carried.
    const g = withShip(emptyInventory(), BRAWLER, 'granted')
    const rg = withDelta(emptyRecord(), 'phone', deltaOf(emptyInventory(), g), 100)
    expect(inventoryFrom(emptyInventory(), rg).rounds ?? 0).toBe(0)
  })
})
