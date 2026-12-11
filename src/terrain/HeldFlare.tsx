/**
 * HeldFlare.tsx - a beacon flare in your hand while its slot is the chosen
 * one in TERRAIN: the stick itself (lib/flare/flareModel.ts) in its colour,
 * held exactly where a carried block and the Quarry Charge are (HeldCharge.
 * tsx: the same corner, the same box, the same tilt and fit, under every
 * control, never taking a tap). It sways with a walk and dips when one is
 * lit there, as the charge does. Hidden with none free to place (one burning
 * is out in the world, not in your hand).
 *
 * The canvas is made once a visit while a flare is in hand and a while after
 * (scene/canvasKeep.ts), hidden for another slot; it draws only when what it
 * shows changes, the model being still.
 */

import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { heldDpr } from '../scene/renderBudget'
import { useCanvasKept } from '../scene/canvasKeep'
import { ShardMesh } from '../scene/ShardMesh'
import { ShardLights } from '../scene/shardLight'
import { FLARE_PARTS, flareModel } from '../lib/flare/flareModel'
import { flareBlockOfSlot, isFlareSlot } from '../lib/flare/flareItem'
import { flaresHeld } from '../lib/flare/flareGrant'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { useFlares } from '../store/useFlares'
import { useCyberspace } from '../store/useCyberspace'
import { HELD_FOV, LEAN, TILT, TURN, heldChargeFit } from './HeldCharge'

/** The stick's box in its own units (eighths of a gibson), foot to tip. */
export const FLARE_BOX = {
  min: [0, 1, 2].map((i) => Math.min(...FLARE_PARTS.map((p) => p.lo[i]))),
  max: [0, 1, 2].map((i) => Math.max(...FLARE_PARTS.map((p) => p.hi[i]))),
}
const FIT = heldChargeFit(FLARE_BOX)

/** Draws once each time what it shows changes (the model is still). */
function Redraw({ block, shown }: { block: number; shown: boolean }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { if (shown) invalidate() }, [invalidate, block, shown])
  return null
}

/** The held flare's canvas (TerrainView.tsx mounts it in TERRAIN). */
export function HeldFlare(): JSX.Element | null {
  // Read through the stores it depends on, as one small value, so it renders only when it changes.
  const block = useTerrain((s) => { const id = s.inventory.hotbar[s.inventory.slot]; return id && isFlareSlot(id) ? flareBlockOfSlot(id) : 0 })
  const free = useTerrain((s) => (block ? flaresHeld(s.inventory, block) : 0))
  const burning = useFlares((s) => (block && s.own && s.own.owner === useCyberspace.getState().identity.pubkey && s.own.block === block ? 1 : 0))
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const on = block > 0 && free - burning > 0
  const kept = useCanvasKept(on)
  // The last flare shown stays drawn while hidden, so the kept canvas has something to show again at once.
  const [shownBlock, setShownBlock] = useState(block)
  useEffect(() => { if (block) setShownBlock(block) }, [block])
  // A dip each time one is lit from it (its free count goes down while the slot stays chosen).
  const [dip, setDip] = useState(0)
  const was = useRef({ block, left: free - burning })
  useEffect(() => {
    const left = free - burning
    if (block && block === was.current.block && left < was.current.left) setDip((d) => d + 1)
    was.current = { block, left }
  }, [block, free, burning])
  if (!shownBlock) return null
  return (
    <div className={`terrain-held terrain-held--charge terrain-held--flare${walking ? ' is-walking' : ''}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <div className="terrain-held-charge__view">
            {kept && (
            <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
              <Redraw block={shownBlock} shown={on} />
              <ShardLights />
              <group position={[0, 0, -FIT.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
                <group scale={FIT.scale}>
                  <group position={[-FIT.centre[0], -FIT.centre[1], -FIT.centre[2]]}>
                    <ShardMesh shard={flareModel(shownBlock)} lit still />
                  </group>
                </group>
              </group>
            </Canvas>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
