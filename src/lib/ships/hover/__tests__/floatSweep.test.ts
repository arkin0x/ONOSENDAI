/**
 * APSIS's FLOAT HEIGHT over the bumps (owner, 2027-01-02: "at MINIMUM float he still flew off the track on the bumps";
 * "as float rises, the craft follows bumps a little less tightly, with a critical point near 70% float where grip is
 * lost; below ~70% it should hold the track over every bump"). The lap sim with the seat's technique (hoverAfter) at a
 * fixed float, THE TIDEWAY and WRACKLINE's turns, flat out. FLOAT_SWEEP=path writes the whole curve as CSV.
 */
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lapSim, TIDEWAY_DEF, WRACKLINE_TURNS } from './lapSim'
import { heightFloat } from '../technique'
import { APSIS_TUNE } from '../../apsis/tune'

const COURSES = [['tideway', TIDEWAY_DEF], ['wrackline', WRACKLINE_TURNS]] as const

describe('APSIS float over the bumps', () => {
  it('holds every bump of both courses up to 70% float, at the lowest too', () => {
    for (const f of [0, 0.3, 0.5, 0.65, 0.7]) for (const [, def] of COURSES) {
      const lap = lapSim('apsis', def, { technique: true, float: f })
      expect(lap.finished).toBe(true)
      expect(lap.launches).toBe(0)
      expect(lap.air).toBe(0)
    }
  }, 240_000)
  it('loses grip over THE TIDEWAY crest from 75% up', () => {
    for (const f of [0.75, 1]) expect(lapSim('apsis', TIDEWAY_DEF, { technique: true, float: f }).launches).toBeGreaterThan(0)
  }, 120_000)
  it.runIf(!!process.env.FLOAT_SWEEP)('writes the sweep', () => {
    const rows = ['course,float,seconds,finished,launches,air,airS,mostCrest,mostCrestAt,crestRise']
    const floats = [...Array.from({ length: 21 }, (_, i) => i / 20), 0.71, 0.72, 0.73, 0.74].sort((a, b) => a - b)
    for (const [name, def] of COURSES) for (const f of floats) {
      const l = lapSim('apsis', def, { technique: true, float: f })
      // The most the hull rode up off its float over a crest while on the track (gibsons at scale 1).
      const rise = Math.max(0, (l.mostRise ?? 0) - heightFloat(f, APSIS_TUNE))
      rows.push([name, f.toFixed(2), l.seconds.toFixed(2), l.finished, l.launches, l.air, (l.airS ?? 0).toFixed(2), (l.mostCrest ?? 0).toFixed(1), l.mostCrestAt, rise.toFixed(2)].join(','))
    }
    writeFileSync(process.env.FLOAT_SWEEP!, rows.join('\n') + '\n')
  }, 600_000)
})
