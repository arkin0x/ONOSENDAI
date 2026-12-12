/**
 * HeldFlare.tsx - a beacon flare in your hand while its slot is the chosen
 * one in TERRAIN: the stick itself (lib/flare/flareModel.ts) in its colour,
 * held exactly where a carried block and the Quarry Charge are (HeldCharge.
 * tsx: the same corner and box, under every control, never taking a tap),
 * raised and tipped toward you less than a block so the whole stick and its
 * strip show (FLARE_HELD). It sways with a walk and dips when one is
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
import { HELD_FOV, VIEW_SHARE, heldChargeFit } from './HeldCharge'

/** The stick's box in its own units (eighths of a gibson), foot to tip. */
export const FLARE_BOX = {
  min: [0, 1, 2].map((i) => Math.min(...FLARE_PARTS.map((p) => p.lo[i]))),
  max: [0, 1, 2].map((i) => Math.max(...FLARE_PARTS.map((p) => p.hi[i]))),
}
const FIT = heldChargeFit(FLARE_BOX)
/** A carried block's box, in the held canvas's units at the model's depth. */
const BOX = (2 * FIT.depth * Math.tan((HELD_FOV * Math.PI) / 360)) / VIEW_SHARE
/**
 * How the stick is held: a little smaller than the charge's fit, raised by a
 * third of the box (the box is partly off the bottom of the screen, and a
 * stick fitted as a block is shows only its cap), tipped toward you less
 * than a block, turned so a strip faces you, and leant
 * into the hand.
 */
export const FLARE_HELD = { scale: FIT.scale * 0.88, lift: BOX * 0.36, tilt: 0.14, turn: 0.3, lean: -0.2 } as const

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
  // The chosen flare at once (straight from one flare slot to another never shows the old colour a frame); the last one while hidden.
  const drawn = block || shownBlock
  // A dip each time one is lit from it (its free count goes down while the slot stays chosen).
  const [dip, setDip] = useState(0)
  const was = useRef({ block, left: free - burning })
  useEffect(() => {
    const left = free - burning
    if (block && block === was.current.block && left < was.current.left) setDip((d) => d + 1)
    was.current = { block, left }
  }, [block, free, burning])
  if (!drawn) return null
  return (
    <div className={`terrain-held terrain-held--charge terrain-held--flare${walking ? ' is-walking' : ''}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <div className="terrain-held-charge__view">
            {kept && (
            <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
              <Redraw block={drawn} shown={on} />
              <ShardLights />
              <group position={[0, FLARE_HELD.lift, -FIT.depth]} rotation={[FLARE_HELD.tilt, FLARE_HELD.turn, FLARE_HELD.lean, 'XYZ']}>
                <group scale={FLARE_HELD.scale}>
                  <group position={[-FIT.centre[0], -FIT.centre[1], -FIT.centre[2]]}>
                    <ShardMesh shard={flareModel(drawn)} lit still />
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
