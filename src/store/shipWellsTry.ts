/**
 * shipWellsTry.ts - sitting down in a ship on a page opened with `?shipwells=1`: a small and a large gravity well stand
 * ahead of it (lib/ships/wellsTry.ts), and GRAVITY is switched on for getting out, once on a device: switched off again,
 * it stays off. Anywhere else, nothing.
 */

import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { shipWellsAsked } from '../lib/ships/wellsSwitch'
import { setTryWells, tryWellsNear, wellsAhead } from '../lib/ships/wellsTry'
import { walkFacing } from '../lib/walkEye'
import { sharedKeys } from './terrainShare'
import { headNow, terrainSession } from './useTerrain'
import { useCyberspace } from './useCyberspace'
import { useWalk, walkDown } from './useWalk'

/** Kept once GRAVITY was switched on here. */
const GRAVITY_DONE = 'onosendai:ship-wells-gravity'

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
  try {
    if (localStorage.getItem(GRAVITY_DONE) === '1') return
    localStorage.setItem(GRAVITY_DONE, '1')
  } catch { return /* no storage: as you left it */ }
  useWalk.getState().setGravity(true)
}
