/**
 * HeldCharge.tsx - the Quarry Charge in your hand while it is the chosen
 * slot in TERRAIN: the Tri-Pack itself (lib/blueprint/quarryModel.ts), held
 * exactly where a carried block is (owner, 2026-11-28: "the quarry charge
 * should be held in the bottom right like the blocks are").
 *
 * Its box is the carried block's own (.terrain-held, TerrainView.tsx
 * HeldBlock): the same corner, the same size, partly off the bottom right of
 * the screen, under every control and the menu, never taking a tap, and
 * hidden with the block's rules (the pad put away, the bag open on a phone).
 * Its canvas is a little larger than that box and centred on it, so the
 * model, tilted toward you as the block is, fits the block's footprint
 * (heldChargeFit: HELD_SHARE of the box at its tallest or widest). It sways
 * with a walk and dips when one is placed exactly as the block does (styles.
 * css terrain-held-sway's steps and terrain-held-dip, 2D, so the canvas is
 * never skewed), and is otherwise still but for its hub ring turning (the
 * model's motion). With reduced motion it holds still, ring and all. Hidden
 * with none left.
 *
 * Its scene is drawn in the one canvas every held thing shares (scene/
 * heldStage.tsx HeldView), kept while it shows and a while after, so a change
 * of slot and back makes nothing again. It draws only while shown.
 */

import { useThree } from '@react-three/fiber'
import { HeldView } from '../scene/heldStage'
import { useEffect, useRef, useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { ShardMesh } from '../scene/ShardMesh'
import { ShardLights } from '../scene/shardLight'
import { QUARRY_BOX, QUARRY_FRAMES, quarryArmedModel, useQuarryModel } from '../lib/blueprint/quarryModel'
import { useTerrain } from '../store/useTerrain'
import { QUARRY_ID, QUARRY_PLUS_ID, chargesOf } from '../lib/terrain/terrainDb'
import type { ChargeKind } from '../lib/terrain/quarry'
import { useWalk } from '../store/useWalk'
import { useReducedMotion } from '../hooks/useReducedMotion'

/** The held canvas's field of view, degrees: a shard in hand (HeldShard.tsx) is drawn through the same lens. */
export const HELD_FOV = 40
const FOV = HELD_FOV
/** The held view's lens, the eye at the origin looking down -z: the Charge's, a flare's, a shard's and the Genesis shard's. */
export const HELD_CAMERA = { fov: HELD_FOV, near: 0.05, far: 40 } as const
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
/** How far in front of the eye it is held. */
const DEPTH = 4
/** The canvas's side, in carried-block boxes (styles.css .terrain-held-charge__view), centred on the box. */
export const VIEW_SHARE = 2.2
/** How large it is drawn: at its tallest or widest, this many carried-block boxes (the tilted cube's own reach). */
export const HELD_SHARE = 1.2
/** Its tilt toward you and its turn, radians (about the carried block's 20 and 36 degrees), and its lean. */
export const TILT = 0.34
export const TURN = -0.6
export const LEAN = -0.08

/** The canvas is VIEW_SHARE boxes across and 2 * DEPTH * HALF_TAN units at the model's depth: a held thing's tallest or widest reach, in those units. */
export const HELD_REACH = (2 * DEPTH * HALF_TAN * HELD_SHARE) / VIEW_SHARE

/**
 * How the model sits in its canvas: scaled so that, tilted and turned, its
 * tallest or widest reach is HELD_SHARE of the carried block's box, and
 * moved so its middle is the canvas's (the box's middle).
 */
export function heldChargeFit(box: { min: readonly number[]; max: readonly number[] } = QUARRY_BOX): { scale: number; centre: [number, number, number]; depth: number } {
  const w = box.max[0] - box.min[0], h = box.max[1] - box.min[1], d = box.max[2] - box.min[2]
  const tall = h * Math.cos(TILT) + d * Math.abs(Math.sin(TILT))
  const wide = w * Math.cos(TURN) + d * Math.abs(Math.sin(TURN))
  const centre: [number, number, number] = [(box.max[0] + box.min[0]) / 2, (box.max[1] + box.min[1]) / 2, (box.max[2] + box.min[2]) / 2]
  return { scale: HELD_REACH / Math.max(tall, wide), centre, depth: DEPTH }
}

/** Draws every frame while shown (the model's hub ring turns), otherwise nothing. */
function Pacer({ shown, still }: { shown: boolean; still: boolean }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!shown) return
    invalidate()
    if (still) return
    let raf = 0
    const tick = (): void => { invalidate(); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [invalidate, shown, still])
  return null
}

const FITS: Record<ChargeKind, ReturnType<typeof heldChargeFit>> = { charge: heldChargeFit(QUARRY_FRAMES.charge.box), plus: heldChargeFit(QUARRY_FRAMES.plus.box) }

function Held({ shard, still, fit }: { shard: ShardModel; still: boolean; fit: ReturnType<typeof heldChargeFit> }): JSX.Element {
  return (
    <group position={[0, 0, -fit.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
      <group scale={fit.scale}>
        <group position={[-fit.centre[0], -fit.centre[1], -fit.centre[2]]}>
          <ShardMesh shard={shard} lit still={still} />
        </group>
      </group>
    </group>
  )
}

/** The held charge's canvas, of the kind in the chosen slot (TerrainView.tsx mounts it while either is owned). */
export function HeldCharge({ shown = true }: { shown?: boolean }): JSX.Element | null {
  const kind = useTerrain((s): ChargeKind => (s.inventory.hotbar[s.inventory.slot] === QUARRY_PLUS_ID ? 'plus' : 'charge'))
  const left = useTerrain((s) => chargesOf(s.inventory, kind === 'plus' ? QUARRY_PLUS_ID : QUARRY_ID))
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const still = useReducedMotion()
  const shard = useQuarryModel(true, 'rest', kind)
  const on = shown && left > 0
  // The armed look is read now, so a charge placed draws it at once (scene/QuarryFx.tsx).
  useEffect(() => { void quarryArmedModel(kind) }, [kind])
  // A dip each time one is placed (the count goes down): the carried block's dip, its two names taking turns so it
  // starts again without making the canvas again.
  const [dip, setDip] = useState(0)
  const was = useRef({ kind, left })
  useEffect(() => {
    if (kind === was.current.kind && left < was.current.left) setDip((d) => d + 1)
    was.current = { kind, left }
  }, [kind, left])
  if (!shard) return null
  return (
    <div className={`terrain-held terrain-held--charge${walking ? ' is-walking' : ''}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          {/* Its scene in the shared held canvas, only while it shows and a while after (scene/canvasKeep.ts). */}
          <HeldView shown={on} camera={HELD_CAMERA} className="terrain-held-charge__view">
            <Pacer shown={on} still={still} />
            <ShardLights />
            <Held shard={shard} still={still} fit={FITS[kind]} />
          </HeldView>
        </div>
      </div>
    </div>
  )
}
