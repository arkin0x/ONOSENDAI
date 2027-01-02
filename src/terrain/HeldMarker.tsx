/**
 * HeldMarker.tsx - the Region Marker in your hand while its slot is the chosen one in TERRAIN, as the Aurora is held
 * (HeldAurora.tsx: the carried block's corner and box, under every control, never taking a tap): its tier's model itself
 * (lib/marker/markerModel.ts: the Grid's Tablet Disc with no tier), fitted by its own box to the block's footprint, so
 * a Sector reads in the hand at the size a Chunk does, turned so its carved face and the Lens at its foot face
 * you a little from the side, as its hotbar picture shows it. It sways with a walk and dips when one is placed. Hidden
 * with none free to place, and never while the Marker is off (lib/marker/markerFlag.ts: no slot, so never chosen).
 *
 * Its scene is drawn in the one canvas every held thing shares (scene/heldStage.tsx); the model is read the first time
 * the slot is chosen, never before.
 */

import { useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { HeldView } from '../scene/heldStage'
import { ShardMesh } from '../scene/ShardMesh'
import { ShardLights } from '../scene/shardLight'
import { MARKER_MODEL_TIER, markerBoxOf, markerModelTier, useMarkerModel } from '../lib/marker/markerModel'
import { isMarker, markersHeld } from '../lib/terrain/terrainDb'
import { useTerrain } from '../store/useTerrain'
import { markersFree, useMarkers } from '../store/useMarkers'
import { useCyberspace } from '../store/useCyberspace'
import { useWalk } from '../store/useWalk'
import { HELD_CAMERA, heldChargeFit } from './HeldCharge'

type HeldFit = ReturnType<typeof heldChargeFit>
const FITS = new Map<number, HeldFit>()
/** A tier's fit in the hand, from its own box: every tier fills the held view alike, whatever its size in the world. */
export function markerHeldFit(tier: number = MARKER_MODEL_TIER): HeldFit {
  const t = markerModelTier(tier)
  let f = FITS.get(t)
  if (!f) { f = heldChargeFit(markerBoxOf(t)); FITS.set(t, f) }
  return f
}
const FIT = markerHeldFit()
/** The held fit's share of the charge's: a little smaller (it is tall). */
const HELD_SHARE = 0.92
/**
 * How the Marker is held: the charge's fit, a little smaller (it is tall), barely tipped so the tablet reads, and turned
 * a little to the side, its carved face and Lens toward you. The model's face is its -Z side, which ShardMesh draws
 * toward +Z, the held view's camera (region-marker-design NOTES: the design's cameras sit at +Z to see the front).
 */
export const MARKER_HELD = { scale: FIT.scale * HELD_SHARE, tilt: 0.16, turn: -0.6, lean: -0.04 } as const

/** Draws once each time what it shows changes (the model is still). */
function Redraw({ shown, model }: { shown: boolean; model: unknown }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { if (shown) invalidate() }, [invalidate, shown, model])
  return null
}

/** The Markers free to place: those held, less your own standing in a room (as the hotbar's count). */
function useFree(): number {
  useMarkers((s) => s.version)
  const held = useTerrain((s) => markersHeld(s.inventory))
  const me = useCyberspace((s) => s.identity.pubkey)
  return markersFree(held, me)
}

/** The held Marker's canvas (TerrainView.tsx mounts it in TERRAIN): `tier` is the held Marker's (the Grid's with none). */
export function HeldMarker({ tier = MARKER_MODEL_TIER }: { tier?: number } = {}): JSX.Element | null {
  const chosen = useTerrain((s) => isMarker(s.inventory.hotbar[s.inventory.slot]))
  const free = useFree()
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  // The model is read from the first time the slot is chosen this visit, and kept.
  const [wanted, setWanted] = useState(chosen)
  useEffect(() => { if (chosen) setWanted(true) }, [chosen])
  const model = useMarkerModel(wanted || chosen, tier)
  const fit = markerHeldFit(tier)
  const on = chosen && free > 0
  // A dip each time one is placed from it (its free count goes down while the slot stays chosen).
  const [dip, setDip] = useState(0)
  const was = useRef({ chosen, free })
  useEffect(() => {
    if (chosen && was.current.chosen && free < was.current.free) setDip((d) => d + 1)
    was.current = { chosen, free }
  }, [chosen, free])
  if (!model) return null
  return (
    <div className={`terrain-held terrain-held--charge terrain-held--aurora terrain-held--marker${walking ? ' is-walking' : ''}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <HeldView shown={on} camera={HELD_CAMERA} className="terrain-held-charge__view">
            <Redraw shown={on} model={model} />
            <ShardLights />
            <group position={[0, 0, -fit.depth]} rotation={[MARKER_HELD.tilt, MARKER_HELD.turn, MARKER_HELD.lean, 'XYZ']}>
              <group scale={fit.scale * HELD_SHARE}>
                <group position={[-fit.centre[0], -fit.centre[1], -fit.centre[2]]}>
                  <ShardMesh shard={model} lit still />
                </group>
              </group>
            </group>
          </HeldView>
        </div>
      </div>
    </div>
  )
}
