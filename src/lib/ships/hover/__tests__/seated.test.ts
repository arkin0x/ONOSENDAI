/**
 * The ride takes the knobs of the craft you SIT IN (hover/sync.ts), and no part of the shared hover ride reads
 * UNDERTOW's tune file directly: the airbrakes and arc lag (undertow/hover.ts), the DRIVE pad (undertow/pad.ts, read by
 * store/useShip.ts), the pads' travel (hud/HoverPads.tsx), the full brake and the wall ride (scene/trackRide.ts).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { useShip } from '../../../../store/useShip'
import { HOVER, setHoverTuneForTest, type HoverTune } from '../profile'
import '../sync'
import { APSIS, NOCTURNE, SAILFIN, UNDERTOW } from '../../shipDef'
import { APSIS_TUNE } from '../../apsis/tune'
import { NOCTURNE_TUNE } from '../../nocturne/tune'
import { UNDERTOW_TUNE } from '../../undertow/tune'
import { hoverFrame, hoverKeys, hoverReset } from '../../undertow/hover'
import { padAsk } from '../../undertow/pad'
import { undertowLive } from '../../undertow/state'
import { heightSteer } from '../technique'

/** The airbrake's turn the seated craft settles at: its bite (APSIS's scaled by its float's steering), NOCTURNE's drift pivot held to its slide. */
function settledBite(t: HoverTune): number {
  const raw = t.drift ? Math.min(t.drift.pivotDeg, t.drift.grip * t.drift.maxSlipDeg) : t.airbrakeBiteDeg * heightSteer(t.height?.start ?? 0.5, t)
  // held softly under the craft's TURN most (hover/profile.ts)
  return t.turn ? t.turn.mostDeg * Math.tanh(raw / t.turn.mostDeg) : raw
}


afterEach(() => { useShip.setState({ seated: null }); setHoverTuneForTest(null); hoverReset() })

const ROOT = join(__dirname, '../../../../..')
const SHARED = ['src/lib/ships/undertow/hover.ts', 'src/lib/ships/undertow/pad.ts', 'src/hud/HoverPads.tsx', 'src/scene/trackRide.ts', 'src/store/useShip.ts']

describe('the seated craft\'s knobs', () => {
  it('are taken the moment you sit in it', () => {
    useShip.setState({ seated: APSIS })
    expect(HOVER).toBe(APSIS_TUNE)
    useShip.setState({ seated: NOCTURNE })
    expect(HOVER).toBe(NOCTURNE_TUNE)
    useShip.setState({ seated: UNDERTOW })
    expect(HOVER).toBe(UNDERTOW_TUNE)
    // Not a hovercraft: nothing changes (nothing reads them).
    useShip.setState({ seated: SAILFIN })
    expect(HOVER).toBe(UNDERTOW_TUNE)
  })

  it('ride APSIS and NOCTURNE with their own numbers: the airbrake\'s bite and the DRIVE pad\'s climb', () => {
    const ride = (): { bite: number; climb: number } => {
      hoverReset()
      undertowLive.speed = 200
      // E held: the right airbrake by hand.
      hoverKeys.right = true
      let out = hoverFrame(0.016, 1, 0, true)
      for (let i = 0; i < 125; i++) out = hoverFrame(0.016, 1, 0, true)
      hoverKeys.right = false
      hoverReset()
      return { bite: (out.yaw * 180) / Math.PI, climb: (padAsk(100, 1, 0.1, 100, 256) - 100) / 0.1 }
    }
    for (const [kind, t] of [[UNDERTOW, UNDERTOW_TUNE], [APSIS, APSIS_TUNE], [NOCTURNE, NOCTURNE_TUNE]] as const) {
      useShip.setState({ seated: kind })
      const r = ride()
      expect(r.bite).toBeCloseTo(settledBite(t), 0)
      expect(r.climb).toBeCloseTo(t.climb.to, 5)
    }
  })

  it('hears its airbrakes and its float keys in TERRAIN: Q, E and F are not taken as the tools\' keys in a hovercraft', () => {
    const src = readFileSync(join(ROOT, 'src/terrain/TerrainView.tsx'), 'utf8')
    const pass = src.indexOf("if (seated.ground?.hover && (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'KeyF')) return")
    const taken = src.indexOf("if (e.code === 'KeyF' || e.code === 'KeyQ' || e.code === 'KeyG' || e.code === 'KeyE') { take(); return }")
    expect(pass).toBeGreaterThan(0)
    expect(pass).toBeLessThan(taken)
  })

  it('is read by every shared part, none of which imports UNDERTOW\'s tune file', () => {
    for (const f of SHARED) {
      const src = readFileSync(join(ROOT, f), 'utf8')
      expect(src, f).not.toMatch(/undertow\/tune'|from '\.\/tune'|UNDERTOW_TUNE/)
    }
    for (const f of ['src/lib/ships/undertow/hover.ts', 'src/lib/ships/undertow/pad.ts', 'src/hud/HoverPads.tsx', 'src/scene/trackRide.ts']) {
      expect(readFileSync(join(ROOT, f), 'utf8'), f).toMatch(/import \{ HOVER( as T)? \} from '[./]*(lib\/ships\/)?hover\/profile'/)
    }
  })
})
