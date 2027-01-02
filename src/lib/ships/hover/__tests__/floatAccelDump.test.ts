/**
 * floatAccelDump.test.ts - with FLOAT_ACCEL_DUMP set (a file path): APSIS's FLOAT HEIGHT on acceleration (owner,
 * 2027-01-02: "instead of a speed cap though, high float should reduce acceleration"): rest to 256 at its lowest, its
 * start and its highest float, as the seat climbs (pad.ts padAsk at the share, the ride's accel at the share), and the
 * laps on THE TIDEWAY and WRACKLINE at each (AUTO AIRBRAKE and Q and E). Plain numbers.
 */
import { it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { heightAccel } from '../technique'
import { hoverTuneOf } from '../profile'
import { lapSim, restTo, TIDEWAY_DEF, WRACKLINE_TURNS } from './lapSim'

it.runIf(!!process.env.FLOAT_ACCEL_DUMP)('writes the climbs and the laps', () => {
  const t = hoverTuneOf('apsis')!
  const out: string[] = []
  for (const [name, x] of [['lowest', 0], ['start', t.height!.start], ['70%', 0.7], ['highest', 1]] as const) {
    const row = [`${name} (${Math.round(x * 100)}%): accel ${(heightAccel(x, t) * 100).toFixed(0)}%, rest to 256 ${restTo(x).toFixed(2)} s`]
    for (const [cn, def] of [['THE TIDEWAY', TIDEWAY_DEF], ['WRACKLINE', WRACKLINE_TURNS]] as const) {
      const a = lapSim('apsis', def, { technique: true, float: x, airbrake: 'auto' }), k = lapSim('apsis', def, { technique: true, float: x, airbrake: 'keys' })
      const f = (l: typeof a) => `${l.seconds.toFixed(2)}${l.finished ? '' : ' DNF at ' + l.lostAt}${l.launches ? ` (${l.launches} launches)` : ''}`
      row.push(`${cn} auto ${f(a)} | keys ${f(k)}`)
    }
    out.push(row.join('\n  '))
  }
  writeFileSync(process.env.FLOAT_ACCEL_DUMP!, out.join('\n') + '\n')
}, 600_000)
