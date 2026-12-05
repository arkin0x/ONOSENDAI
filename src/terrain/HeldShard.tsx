/**
 * HeldShard.tsx - a shard, an item, a seed or a blueprint in your hand while its slot is the chosen one in MAIN (owner,
 * 2026-12-05: "if i select a shard on my hotbar, I should see an appropriately sized version of it held in the bottom
 * right just like the blocks and compiler and quarry charges are held. resize the shard so that no matter what it is,
 * it fits the screen profile of the held block").
 *
 * Held exactly where a carried block is (.terrain-held, TerrainView.tsx HeldBlock, and HeldCharge.tsx's canvas): the
 * same corner and size, the same tilt toward you, the same sway with a walk (CSS, 2D, so the canvas is never skewed),
 * the same lights as every shard (scene/shardLight.tsx). A thing with a 3D form (a shard of your own, an ITEMS row
 * that carries one, a key that wears a model) is drawn from its real geometry (scene/ShardMesh.tsx, which builds it
 * and disposes it), scaled by its bounds so a tall candle stand and a wide platform fill the same footprint, its
 * proportions kept, its middle on the box's (heldShardFit). A seed, a blueprint or a flat item is its icon, held on a
 * card where the block would be.
 *
 * Cheap on a phone: the canvas is made the first time something with a form is held and kept for the visit, only
 * hidden for another slot, so no WebGL context is made again; it draws on demand, once when the thing changes (and
 * when its parts arrive), never every frame: the sway is CSS. Each thing's bounds are measured once and kept.
 */

import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import { placedBounds } from 'sno-core/parts'
import type { ShardModel } from 'sno-core/shards'
import { heldDpr } from '../scene/renderBudget'
import { ShardMesh } from '../scene/ShardMesh'
import { ShardLights } from '../scene/shardLight'
import { heldInHand, type HeldEntry } from '../lib/terrain/hotbarSlots'
import type { HiddenType } from '../lib/hidden'
import { useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { useInventory } from '../store/useInventory'
import { useWalk } from '../store/useWalk'
import { useShards } from '../store/useShards'
import { heldShard } from '../store/hotbarPlace'
import { measureModel, useItemModel } from '../hooks/useItemModel'
import { ItemIcon } from '../hud/ItemIcon'
import { HELD_FOV, LEAN, TILT, TURN, heldChargeFit } from './HeldCharge'

type Box = { min: readonly number[]; max: readonly number[] }

/** A box for a thing that draws nothing yet (its parts still on their way): one block. */
const UNIT: Box = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }

/** Each model's bounds with its parts, measured once (useItemModel measureModel) and kept while the model lives. */
const measured = new WeakMap<ShardModel, Box>()
/** Each model's bounds from its own points, worked out once, for the moment before the measurement arrives. */
const ownBounds = new WeakMap<ShardModel, Box>()

/** Its bounds now: as measured with its parts once that is known, else its own points (sno-core placedBounds). */
export function heldShardBox(shard: ShardModel): Box {
  const known = measured.get(shard) ?? ownBounds.get(shard)
  if (known) return known
  const own = placedBounds(shard, [])
  const box = own && [...own.min, ...own.max].every(Number.isFinite) ? own : UNIT
  ownBounds.set(shard, box)
  return box
}

/** A thin or flat thing's short side, at least, and any thing's long side, at most, in held-block footprints. */
export const SHORT_MIN = 0.5
export const LONG_MAX = 1.4

/**
 * How a model sits in the held box. HeldCharge's fit first (HELD_SHARE of the box at its tallest or widest, centred:
 * the footprint), then a thin or flat thing grows until its short side is SHORT_MIN of the footprint, its long side
 * LONG_MAX at most, so a platform reads as a slab and a candle stand as a stand; proportions are always kept (one
 * scale). `lift` and `shift` move it on screen: grown past the footprint it grows up and to the left (its foot and its
 * right side stay); short of it, its top stands where a held block's top does, rather than sinking low in the box.
 */
export function heldShardFit(box: Box): { scale: number; centre: [number, number, number]; depth: number; lift: number; shift: number } {
  const w = box.max[0] - box.min[0], h = box.max[1] - box.min[1], d = box.max[2] - box.min[2]
  // A flat or empty thing (a single plane, a point) still gets a size: never a scale of infinity.
  if (!(Math.max(w, h, d) > 1e-6)) return { ...heldChargeFit(UNIT), lift: 0, shift: 0 }
  const base = heldChargeFit(box)
  // Its on-screen reach, tall and wide, as it is held (tilted toward you, turned), unscaled.
  const tall0 = h * Math.cos(TILT) + d * Math.abs(Math.sin(TILT))
  const wide0 = w * Math.cos(TURN) + d * Math.abs(Math.sin(TURN))
  const long = Math.max(tall0, wide0), short = Math.min(tall0, wide0)
  const footprint = base.scale * long
  let scale = base.scale
  if (short * scale < SHORT_MIN * footprint) scale = short > 1e-9 ? Math.min((SHORT_MIN * footprint) / short, (LONG_MAX * footprint) / long) : (LONG_MAX * footprint) / long
  const tall = tall0 * scale, wide = wide0 * scale
  return {
    ...base,
    scale,
    lift: tall > footprint ? (tall - footprint) / 2 : (footprint - tall) / 2,
    shift: wide > footprint ? -(wide - footprint) / 2 : 0,
  }
}

/** Its bounds, measured with its parts once (async), the own points meanwhile; worked out again only when they change. */
function useHeldBox(shard: ShardModel | null): Box | null {
  const [got, bump] = useState(0)
  useEffect(() => {
    if (!shard || measured.has(shard)) return
    let live = true
    void measureModel(shard).then((x) => {
      if (!x) return
      measured.set(shard, { min: x.centre.map((c, k) => c - x.half[k]), max: x.centre.map((c, k) => c + x.half[k]) })
      if (live) bump((n) => n + 1)
    }).catch(() => {})
    return () => { live = false }
  }, [shard])
  return useMemo(() => (shard ? heldShardBox(shard) : null), [shard, got])
}

/** The model in hand, if the thing has a 3D form: a shard of yours, an ITEMS row's shard, a key's model. */
function useHeldModel(e: HeldEntry | null): ShardModel | null {
  const own = useWorkshop((s) => (e?.kind === 'shard' ? heldShard(s, e.id) : null))
  const item = useInventory((s) => (e?.kind === 'item' ? s.items[e.id] ?? null : null))
  const worn = useItemModel(item && !item.shard ? item.key?.model ?? null : null)
  return own ?? item?.shard ?? worn?.shard ?? null
}

/** The icon a thing without a form is held as. */
function iconType(e: HeldEntry, itemType: string | undefined): HiddenType {
  if (e.kind === 'item') return (itemType ?? 'key') as HiddenType
  return e.kind === 'seed' ? 'seed' : e.kind === 'blueprint' ? 'blueprint' : 'shard'
}

/** Draws once when what is held changes (and when the canvas comes back into view), never every frame. */
function Pacer({ on, stamp }: { on: boolean; stamp: readonly unknown[] }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { if (on) invalidate() }, [invalidate, on, ...stamp])
  return null
}

function Held({ shard, box }: { shard: ShardModel; box: Box }): JSX.Element {
  const fit = useMemo(() => heldShardFit(box), [box])
  return (
    <group position={[fit.shift, fit.lift, -fit.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
      <group scale={fit.scale}>
        <group position={[-fit.centre[0], -fit.centre[1], -fit.centre[2]]}>
          <ShardMesh shard={shard} lit still />
        </group>
      </group>
    </group>
  )
}

/**
 * A dip each time a placement goes out while a typed thing is in hand (useShards `deployStatus` reaching 'done'): the
 * carried block's and the Charge's dip, its two names taking turns so it starts again without remaking anything.
 */
function useHeldDip(holding: boolean): number {
  const [dip, setDip] = useState(0)
  useEffect(() => useShards.subscribe((st, was) => {
    if (holding && st.deployStatus === 'done' && was.deployStatus !== 'done') setDip((d) => d + 1)
  }), [holding])
  return dip
}

/** The typed thing in hand (TerrainView.tsx mounts it in MAIN beside the carried block, which shows for blocks only). */
export function HeldShard(): JSX.Element | null {
  const e = useTerrain((s) => heldInHand(s.inventory))
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const itemType = useInventory((s) => (e?.kind === 'item' ? s.items[e.id]?.type : undefined))
  const shard = useHeldModel(e)
  const box = useHeldBox(shard)
  // The canvas, once made, stays for the visit (hidden for another slot), so no WebGL context is made twice.
  const [made, setMade] = useState(false)
  useEffect(() => { if (shard && !made) setMade(true) }, [shard, made])
  const on = !!shard && !!box
  const walk = walking ? ' is-walking' : ''
  const dip = useHeldDip(e !== null)
  const dipCls = dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''
  return (
    <>
      {made && (
        <div className={`terrain-held terrain-held--shard${walk}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }} data-held={on ? e?.kind : undefined}>
          <div className={`terrain-held-charge__dip${dipCls}`}>
          <div className="terrain-held-charge__sway">
            <div className="terrain-held-charge__view">
              <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
                <Pacer on={on} stamp={[shard, box]} />
                <ShardLights />
                {on && <Held shard={shard!} box={box!} />}
              </Canvas>
            </div>
          </div>
          </div>
        </div>
      )}
      {e && !shard && (
        <div className={`terrain-held terrain-held--card${walk}`} aria-hidden data-held={e.kind}>
          <span className={`terrain-held-card__dip terrain-held-charge__dip${dipCls}`}>
            <span className="terrain-held-card__sway">
              <span className="terrain-held-card chamfered"><ItemIcon type={iconType(e, itemType)} size={44} strokeWidth={1.75} /></span>
            </span>
          </span>
        </div>
      )}
    </>
  )
}
