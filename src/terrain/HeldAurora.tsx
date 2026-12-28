/**
 * HeldAurora.tsx - the Aurora in your hand while its slot is the chosen one in TERRAIN (owner, 2026-12-28: "selecting
 * aurora in the hotbar doesnt show you carrying anything. make it consistent with carrying other stuff"): the Sky
 * Projector itself (lib/aurora/auroraModel.ts), held exactly where a carried block and the Quarry Charge are (HeldCharge.
 * tsx: the same corner and box, under every control, never taking a tap, over the LOOK ball's picture), fitted to the
 * block's footprint, tilted toward you and turned so the dish and its crystal face you, as its hotbar picture shows it.
 * It sways with a walk and dips when one is placed, as the charge does. Hidden with none free to place (one standing in
 * a room is out in the world, not in your hand).
 *
 * Its scene is drawn in the one canvas every held thing shares (scene/heldStage.tsx), kept while it shows and a while
 * after (scene/canvasKeep.ts), hidden for another slot. The model is read the first time the slot is chosen, never
 * before; it draws only when what it shows changes, the model being still.
 */

import { useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { HeldView } from '../scene/heldStage'
import { ShardMesh } from '../scene/ShardMesh'
import { ShardLights } from '../scene/shardLight'
import { AURORA_BOX, useAuroraModel } from '../lib/aurora/auroraModel'
import { aurorasHeld, isAurora } from '../lib/terrain/terrainDb'
import { useTerrain } from '../store/useTerrain'
import { aurorasFree, useAuroras } from '../store/useAuroras'
import { useCyberspace } from '../store/useCyberspace'
import { useWalk } from '../store/useWalk'
import { HELD_CAMERA, heldChargeFit } from './HeldCharge'

const FIT = heldChargeFit(AURORA_BOX)
/**
 * How the machine is held: the charge's fit, a little smaller so its ribbons of light have room over the dish, tipped
 * toward you a little more than a block so the dish shows, and turned so its front corner faces you (its hotbar
 * picture's view, scripts/aurora-icon.entry.tsx).
 */
export const AURORA_HELD = { scale: FIT.scale * 0.9, tilt: 0.42, turn: -0.9, lean: -0.06 } as const

/** Draws once each time what it shows changes (the model is still). */
function Redraw({ shown }: { shown: boolean }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { if (shown) invalidate() }, [invalidate, shown])
  return null
}

/** The Auroras free to place: those held, less your own standing in a room (as the hotbar's count). */
function useFree(): number {
  useAuroras((s) => s.version)
  const held = useTerrain((s) => aurorasHeld(s.inventory))
  const me = useCyberspace((s) => s.identity.pubkey)
  return aurorasFree(held, me)
}

/** The held Aurora's canvas (TerrainView.tsx mounts it in TERRAIN). */
export function HeldAurora(): JSX.Element | null {
  const chosen = useTerrain((s) => isAurora(s.inventory.hotbar[s.inventory.slot]))
  const free = useFree()
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  // The model is read from the first time the slot is chosen this visit, and kept.
  const [wanted, setWanted] = useState(chosen)
  useEffect(() => { if (chosen) setWanted(true) }, [chosen])
  const model = useAuroraModel(wanted || chosen)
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
    <div className={`terrain-held terrain-held--charge terrain-held--aurora${walking ? ' is-walking' : ''}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <HeldView shown={on} camera={HELD_CAMERA} className="terrain-held-charge__view">
            <Redraw shown={on} />
            <ShardLights />
            <group position={[0, 0, -FIT.depth]} rotation={[AURORA_HELD.tilt, AURORA_HELD.turn, AURORA_HELD.lean, 'XYZ']}>
              <group scale={AURORA_HELD.scale}>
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
