/**
 * handlingDump.test.ts - with HANDLING_DUMP set (a file path): the lap times on THE TIDEWAY and WRACKLINE for the three
 * racers with AUTO AIRBRAKE (a touch screen's default) and with Q and E by hand, and each corner as the touch driver
 * took it: the slowest there, whether the full brake came in, how far AUTO AIRBRAKE opened, and whether it ran onto the
 * curl or left the track (hover/handling.ts, owner 2027-01-02).
 */
import { it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { lapSim, TIDEWAY_DEF, WRACKLINE_TURNS, HV_HALF } from './lapSim'

it.runIf(!!process.env.HANDLING_DUMP)('writes the laps and the corners', () => {
  const out: string[] = []
  for (const [name, def] of [['THE TIDEWAY', TIDEWAY_DEF], ['WRACKLINE', WRACKLINE_TURNS]] as const) for (const id of ['undertow', 'apsis', 'nocturne']) {
    const corners = new Map<string, { slow: number; brakeS: number; air: number; curl: number; most: number }>()
    const auto = lapSim(id, def, { technique: true, airbrake: 'auto', onFrame: (f) => {
      if (!/CN|SW|BANK|CANYON|CORK/.test(f.piece)) return
      const k = `${f.index}:${f.piece}`
      const c = corners.get(k) ?? { slow: Infinity, brakeS: 0, air: 0, curl: 0, most: 0 }
      c.slow = Math.min(c.slow, f.v); c.brakeS += f.brake / 60; c.most = Math.max(c.most, f.brakeL, f.brakeR)
      if (f.air) c.air++
      if (Math.abs(f.w) > HV_HALF) c.curl++
      corners.set(k, c)
    } })
    const keys = lapSim(id, def, { technique: true, airbrake: 'keys' })
    out.push(`${name} ${id}: auto ${auto.seconds.toFixed(2)}${auto.finished ? '' : ' DNF ' + auto.lostAt} | keys ${keys.seconds.toFixed(2)}${keys.finished ? '' : ' DNF ' + keys.lostAt}`)
    for (const [k, c] of corners) out.push(`  ${k} slowest ${c.slow.toFixed(0)} fullBrake ${c.brakeS.toFixed(2)}s autoAirbrake ${c.most.toFixed(2)} curl ${(c.curl / 60).toFixed(2)}s air ${c.air}`)
  }
  writeFileSync(process.env.HANDLING_DUMP!, out.join('\n') + '\n')
}, 600_000)
