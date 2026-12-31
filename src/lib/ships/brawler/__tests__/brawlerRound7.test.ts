/**
 * brawlerRound7.test.ts - a missile from a moving seat (owner, 2026-12-28) keeps the ship's motion as it leaves, all of
 * it given up by the curve's end. (Round 7's own leaving of the tube, drawn by the cockpit's pass, went in round 9:
 * every missile now starts at its tube's mouth as drawn, lib/ships/brawler/launch.ts drawnMouth, brawlerRound9.test.ts.)
 */
import { describe, expect, it } from 'vitest'
import { PATH_FLOATS, carryTime, frameOf, planFlight } from '../../../swarm/swarmFlight'

describe('a missile from a moving seat', () => {
  it('keeps the ship motion as it leaves and gives it all up by the end', () => {
    expect(carryTime(0, 0)).toBe(0)
    // At first, the ship's own motion: as far as the ship goes.
    expect(carryTime(0.01, 0.0005) / 0.01).toBeGreaterThan(0.99)
    expect(carryTime(0.5, 1)).toBe(0)
    const p = new Float32Array(PATH_FLOATS)
    planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -16], frame: frameOf([0, 0, -1]), side: 1, launchS: 0, seed: 3, lead: 3, leadDir: [0, 0, -1], carry: [0, 0, -12], tube: 4 })
    expect([...p.slice(28, 32)]).toEqual([0, 0, -12, 5])
    // Not from a seat: no carry, no tube, as before.
    planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -16], frame: frameOf([0, 0, -1]), side: 1, launchS: 0, seed: 3 })
    expect([...p.slice(28, 32)]).toEqual([0, 0, 0, 0])
  })
})
