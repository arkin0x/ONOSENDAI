/**
 * The ride takes the knobs of the craft you SIT IN (hover/sync.ts), and no part of the shared hover ride reads
 * UNDERTOW's tune file directly: the airbrakes and arc lag (undertow/hover.ts), the DRIVE pad (undertow/pad.ts, read by
 * store/useShip.ts), the pads' travel (hud/HoverPads.tsx), the full brake and the wall ride (scene/trackRide.ts).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { useShip } from '../../../../store/useShip'
import { HOVER, setHoverTuneForTest } from '../profile'
import '../sync'
import { APSIS, NOCTURNE, SAILFIN, UNDERTOW } from '../../shipDef'
import { APSIS_TUNE } from '../../apsis/tune'
import { NOCTURNE_TUNE } from '../../nocturne/tune'
import { UNDERTOW_TUNE } from '../../undertow/tune'
import { hoverFrame, hoverReset, setHoverTouchForTest } from '../../undertow/hover'
import { padAsk } from '../../undertow/pad'

afterEach(() => { useShip.setState({ seated: null }); setHoverTuneForTest(null); hoverReset(); setHoverTouchForTest(null) })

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
      setHoverTouchForTest(true)
      let out = hoverFrame(0.016, 1, 0, true)
      for (let i = 0; i < 125; i++) out = hoverFrame(0.016, 1, 0, true)
      hoverReset()
      return { bite: (out.yaw * 180) / Math.PI, climb: (padAsk(100, 1, 0.1, 100, 256) - 100) / 0.1 }
    }
    for (const [kind, t] of [[UNDERTOW, UNDERTOW_TUNE], [APSIS, APSIS_TUNE], [NOCTURNE, NOCTURNE_TUNE]] as const) {
      useShip.setState({ seated: kind })
      const r = ride()
      expect(r.bite).toBeCloseTo(t.airbrakeBiteDeg, 0)
      expect(r.climb).toBeCloseTo(t.climb.to, 5)
    }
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
