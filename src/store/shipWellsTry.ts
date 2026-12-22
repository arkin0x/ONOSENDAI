/**
 * shipWellsTry.ts - sitting down in a ship on a page opened with `?shipwells=1`: a small and a large gravity well stand
 * ahead of it (lib/ships/wellsTry.ts), and GRAVITY is on for getting out, the first time. Anywhere else, nothing.
 */

import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { shipWellsAsked } from '../lib/ships/wellsSwitch'
import { setTryWells, tryWellsNear, wellsAhead } from '../lib/ships/wellsTry'
import { walkFacing } from '../lib/walkEye'
import { sharedKeys } from './terrainShare'
import { headNow, terrainSession } from './useTerrain'
import { useCyberspace } from './useCyberspace'
import { useWalk, walkDown } from './useWalk'

let sat = false

export function seatTryWells(): void {
  if (!shipWellsAsked() || !walkFacing.valid) return
  const plane = useCyberspace.getState().plane
  const head = headNow()
  if (tryWellsNear(head, plane)) return
  const g = walkDown()
  const up = (['x', 'y', 'z'] as const).map((k) => (k === g.axis ? -g.dir : 0)) as [number, number, number]
  const f = walkFacing.forward
  // Ground nobody surveyed is open air (store/useTerrain.ts blastReady).
  const own = terrainSession?.surveyedKeys, shared = sharedKeys()
  setTryWells(wellsAhead(head, plane, [f.x, f.y, f.z], up, (p) => { const k = chunkKey(chunkOf(p.x, p.y, p.z, plane)); return !own?.has(k) && !shared.has(k) }))
  if (!sat) useWalk.getState().setGravity(true)
  sat = true
}
