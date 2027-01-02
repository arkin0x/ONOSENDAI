/**
 * corkscrew.test.ts - APSIS at its lowest float through THE TIDEWAY's corkscrew at speed, upside down at its middle:
 * held to the surface all the way round, never off it, never under it (owner, 2027-01-01: "when the APSIS float is too
 * low, I fall through the underside of the corkscrew"). The ride as scene/trackRide.ts steps it: the hover frame, the
 * ride, then the technique's after-step (hoverAfter: its curve, bottoming out and a crest's launch). Plain numbers.
 */
import { describe, expect, it } from 'vitest'
import { TIDEWAY } from '../../../track/hoverKit'
import { layCourse } from '../../../track/course'
import { freshRider, placeRider, stepRider } from '../../../track/follow'
import { CourseIndex } from '../../../track/surface'
import { steerRate } from '../../ground/ride'
import { hoverFrame, hoverReset } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { hoverTuneOf, setHoverTuneForTest } from '../profile'
import { hoverAfter, hoverExtra, hoverLaunch, heightFloat } from '../technique'
import { seatSteer } from './turnSim'
import { HOVER_KINDS } from '../../shipDef'

const DT = 1 / 60

function corkscrew(id: string, height: number, speed: number, weave: number) {
  const t = hoverTuneOf(id)!
  setHoverTuneForTest(t)
  hoverReset()
  hoverExtra.height = height
  const c = layCourse(TIDEWAY)
  const index = new CourseIndex(c.placed)
  const r = freshRider()
  const pl = c.placed.find((q) => q.def.id === 'HV-CORK-1024')!
  placeRider(c, r, pl.index - 1, Math.max(0, c.placed[pl.index - 1].L - 64))
  r.v = speed
  const ride = seatSteer(t)
  const lane = HOVER_KINDS.find((k) => k.id === id)!.ground!.lane!
  const hover = { wallGravity: t.wallRide.gravity, lipBand: t.wallRide.lipBand, lipCost: t.wallRide.lipCost, air: t.air, land: t.land, scrape: t.scrape }
  const events: string[] = []
  let minUp = 1, minFloat = Infinity, launched = 0, onCork = 0
  for (let k = 0; k < 7 / DT; k++) {
    const time = k * DT
    // A pilot weaving across the deck, `weave` of the way to each side of it (the heading off the road's way is what
    // tips the roll into a curve the cushion feels), held to that line as a pilot holds it.
    const line = weave * 22 * Math.sin(time * 1.6)
    const push = Math.max(-1, Math.min(1, 0.08 * (line - r.w) - 2.5 * Math.sin(r.psi)))
    undertowLive.speed = r.v
    const hv = hoverFrame(DT, push, steerRate(push, r.v, ride), true, 0)
    for (const e of stepRider(c, index, r, DT, { target: speed, accel: 40, decel: 22, yawRate: hv.yaw, push, laneOn: true, laneStrength: lane.strength ?? 1, rail: lane.rail, jump: hoverLaunch.next, top: speed, hover }, time)) events.push(e.kind)
    const after = hoverAfter(DT, r)
    r.v *= after.keep
    hoverLaunch.next = after.launch
    if (after.launch > 0) launched++
    if (r.mode === 'road' && c.placed[r.piece].def.id === 'HV-CORK-1024') { onCork++; minUp = Math.min(minUp, r.up[1]); minFloat = Math.min(minFloat, undertowLive.float) }
    if (r.piece > pl.index + 1) break
  }
  setHoverTuneForTest(null)
  return { events, minUp, minFloat, launched, onCork, r }
}

describe('APSIS through the corkscrew at its lowest float', () => {
  for (const speed of [192, 256]) for (const weave of [0, 0.5, 1]) {
    it(`at ${speed} weaving ${weave}: held on all the way round, upside down at its middle`, () => {
      const got = corkscrew('apsis', 0, speed, weave)
        expect(got.onCork).toBeGreaterThan(60)
      expect(got.minUp).toBeLessThan(-0.9)
      expect(got.events).not.toContain('air')
      expect(got.events).not.toContain('lost')
      expect(got.launched).toBe(0)
      // The hull drawn over the surface, never through it.
      expect(got.minFloat).toBeGreaterThanOrEqual(heightFloat(0, hoverTuneOf('apsis')!) * 0.5)
    })
  }
  // High too (80%), and NOCTURNE. At the very top (100%) APSIS leaves the corkscrew even ridden straight, as it leaves
  // THE TIDEWAY's crests (grip goes at about 71%: floatSweep.test.ts); weaving half the deck it held there only by
  // chance, and with the steering 20% weaker (hover/handling.ts, 2027-01-02) it no longer does.
  it('high float too, and NOCTURNE, held on', () => {
    for (const [id, h] of [['apsis', 0.8], ['nocturne', 0.5]] as const) {
      const got = corkscrew(id, h, 256, 0.5)
      expect(got.events, id).not.toContain('air')
      expect(got.minUp, id).toBeLessThan(-0.9)
    }
  })
})
