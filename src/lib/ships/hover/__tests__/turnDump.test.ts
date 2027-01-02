/** turnDump.test.ts - with TURN_DUMP set: yaw against time and laps, before and after the turning round, for the plots. */
import { it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { holdTurn, peak } from './turnSim'
import { lapSim, TIDEWAY_DEF, WRACKLINE_TURNS } from './lapSim'
import { registerHoverTune, hoverTuneOf } from '../profile'

/** The profiles as they were before the turning round (2027-01-01 owner ride). */
function registerBefore(): void {
  const a = hoverTuneOf('apsis')!, n = hoverTuneOf('nocturne')!
  registerHoverTune('apsis-before', { ...a, turn: undefined, airbrakeBiteDeg: 28 })
  registerHoverTune('nocturne-before', { ...n, turn: undefined, drift: { grip: 2.2, brakeGrip: 2, pivotDeg: 95, maxSlipDeg: 40, slipCost: 0.25, movingAt: 24 } })
}

it.runIf(!!process.env.TURN_DUMP)('dumps yaw against time and laps', () => {
  registerBefore()
  const rows: string[] = ['craft,input,share,speed,t,yaw']
  const sum: string[] = []
  for (const id of ['undertow', 'apsis-before', 'apsis', 'nocturne-before', 'nocturne']) for (const [inp, share] of [['keys', 1], ['thumb', 1], ['thumb', 0.5]] as const) for (const v of [128, 256]) {
    const r = holdTurn(id, inp, share, v)
    r.t.forEach((t, i) => rows.push(`${id},${inp},${share},${v},${t.toFixed(4)},${r.yaw[i].toFixed(3)}`))
    const p = peak(r)
    sum.push(`${id} ${inp} ${share} @${v}: end ${Math.abs(r.yaw[r.yaw.length - 1]).toFixed(1)} at90 ${p.at90.toFixed(2)} | y@.2 ${r.yaw[12].toFixed(1)} y@.4 ${r.yaw[24].toFixed(1)} y@.8 ${r.yaw[48].toFixed(1)}`)
  }
  writeFileSync(process.env.TURN_DUMP!, rows.join('\n'))
  const laps: string[] = ['course,craft,seconds,finished,curlShare,edgeShare,mostW,slowest,lost,air,brakeShare,mostYaw']
  for (const [name, def] of [['THE TIDEWAY', TIDEWAY_DEF], ['WRACKLINE', WRACKLINE_TURNS]] as const) for (const id of ['undertow', 'apsis-before', 'apsis', 'nocturne-before', 'nocturne']) {
    const l = lapSim(id, def)
    laps.push(`${name},${id},${l.seconds.toFixed(2)},${l.finished},${l.curlShare.toFixed(3)},${l.edgeShare.toFixed(3)},${l.mostW.toFixed(1)},${l.slowest.toFixed(0)},${l.lost},${l.air},${l.brakeShare.toFixed(3)},${l.mostYaw.toFixed(1)}`)
  }
  writeFileSync(process.env.TURN_DUMP! + '.laps.csv', laps.join('\n'))
  writeFileSync(process.env.TURN_DUMP! + '.txt', sum.join('\n'))
})
