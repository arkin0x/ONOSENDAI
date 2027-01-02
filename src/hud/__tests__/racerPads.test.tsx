/**
 * racerPads.test.tsx - the racers' shared pads (hud/RacerPads.tsx): STEER on the kind's own thumb curve, a craft's own
 * middle control keyed by its kind, and the Cyber Hornet set to have them.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RACER_MIDDLE, RacerMiddle, STEER_CURVE, steerShare } from '../RacerPads'
import { HORNET, HORNET_PAINTED } from '../../lib/ships/shipDef'

afterEach(() => { delete RACER_MIDDLE.testcraft })

describe('STEER', () => {
  it('steers from where the thumb landed, on the Hornet\'s own curve: nothing in the jitter, full lock at its full', () => {
    const c = HORNET.ground!.steer.thumb!
    expect(steerShare(c.dead * 0.9, c)).toBe(0)
    expect(steerShare(c.full, c)).toBeCloseTo(1, 6)
    expect(steerShare(-c.full * 2, c)).toBeCloseTo(-1, 6)
    // No `take` on a pad that is only the steering: a small slide already steers.
    expect(steerShare(c.dead + 4, c)).toBeGreaterThan(0)
  })
  it('a kind with no curve of its own steers on the pads\' own', () => {
    expect(steerShare(STEER_CURVE.full, undefined)).toBeCloseTo(1, 6)
    expect(steerShare(-STEER_CURVE.full / 2, undefined)).toBeLessThan(0)
  })
})

describe('a racer\'s middle control', () => {
  it('draws the kind\'s own control in the slot, in its colors', () => {
    RACER_MIDDLE.testcraft = () => <span className="float-rocker">FLOAT</span>
    const html = renderToStaticMarkup(<RacerMiddle kind="testcraft" rgb="255, 60, 90" />)
    expect(html).toContain('class="racer-middle vslot-middle"')
    expect(html).toContain('--racer-rgb:255, 60, 90')
    expect(html).toContain('FLOAT')
  })
  it('draws nothing for a kind with none, or out of a seat', () => {
    expect(renderToStaticMarkup(<RacerMiddle kind="hornet" />)).toBe('')
    expect(renderToStaticMarkup(<RacerMiddle kind={null} />)).toBe('')
  })
})

describe('the Cyber Hornet', () => {
  it('has the racers\' pads, every colorway too', () => {
    expect(HORNET.racerPads).toBe(true)
    for (const k of HORNET_PAINTED) expect(k.racerPads).toBe(true)
  })
})
