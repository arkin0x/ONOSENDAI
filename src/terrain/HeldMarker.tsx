/**
 * HeldMarker.tsx - the Region Marker in your hand while its slot is the chosen one in TERRAIN, as the Aurora is held
 * (HeldAurora.tsx: the carried block's corner and box, under every control, never taking a tap): the Tablet Disc itself
 * (lib/marker/markerModel.ts), fitted to the block's footprint, turned so its carved face and the Lens at its foot face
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
import { MARKER_BOX, useMarkerModel } from '../lib/marker/markerModel'
import { isMarker, markersHeld } from '../lib/terrain/terrainDb'
import { useTerrain } from '../store/useTerrain'
import { markersFree, useMarkers } from '../store/useMarkers'
import { useCyberspace } from '../store/useCyberspace'
import { useWalk } from '../store/useWalk'
import { HELD_CAMERA, heldChargeFit } from './HeldCharge'

const FIT = heldChargeFit(MARKER_BOX)
/**
 * How the Marker is held: the charge's fit, a little smaller (it is tall), barely tipped so the tablet reads, and turned
 * a little to the side, its carved face and Lens toward you. The model's face is its -Z side, which ShardMesh draws
 * toward +Z, the held view's camera (region-marker-design NOTES: the design's cameras sit at +Z to see the front).
 */
export const MARKER_HELD = { scale: FIT.scale * 0.92, tilt: 0.16, turn: -0.6, lean: -0.04 } as const

/** Draws once each time what it shows changes (the model is still). */
function Redraw({ shown }: { shown: boolean }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { if (shown) invalidate() }, [invalidate, shown])
  return null
}

/** The Markers free to place: those held, less your own standing in a room (as the hotbar's count). */
function useFree(): number {
  useMarkers((s) => s.version)
  const held = useTerrain((s) => markersHeld(s.inventory))
  const me = useCyberspace((s) => s.identity.pubkey)
  return markersFree(held, me)
}

/** The held Marker's canvas (TerrainView.tsx mounts it in TERRAIN). */
export function HeldMarker(): JSX.Element | null {
  const chosen = useTerrain((s) => isMarker(s.inventory.hotbar[s.inventory.slot]))
  const free = useFree()
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  // The model is read from the first time the slot is chosen this visit, and kept.
  const [wanted, setWanted] = useState(chosen)
  useEffect(() => { if (chosen) setWanted(true) }, [chosen])
  const model = useMarkerModel(wanted || chosen)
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
            <Redraw shown={on} />
            <ShardLights />
            <group position={[0, 0, -FIT.depth]} rotation={[MARKER_HELD.tilt, MARKER_HELD.turn, MARKER_HELD.lean, 'XYZ']}>
              <group scale={MARKER_HELD.scale}>
                <group position={[-FIT.centre[0], -FIT.centre[1], -FIT.centre[2]]}>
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
