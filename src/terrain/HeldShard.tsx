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
 * Cheap on a phone: the canvas is made the first time something with a form is held, and kept while it shows and a
 * while after (scene/canvasKeep.ts: 8 s on a phone), so a change of slot and back makes no WebGL context again while
 * a block or a card in hand holds none; it draws on demand, once when the thing changes (and when its parts arrive),
 * never every frame: the sway is CSS. Each thing's bounds are measured once and kept.
 */

import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import { placedBounds } from 'sno-core/parts'
import type { ShardModel } from 'sno-core/shards'
import { heldDpr } from '../scene/renderBudget'
import { useCanvasKept } from '../scene/canvasKeep'
import { ShardMesh } from '../scene/ShardMesh'
import { OwnPartsContext } from '../lib/parts'
import { ShardLights } from '../scene/shardLight'
import { heldInHand, type HeldEntry } from '../lib/terrain/hotbarSlots'
import type { HiddenType } from '../lib/hidden'
import { useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { ownThumbKey } from '../store/localObjects'
import { useInventory } from '../store/useInventory'
import { useWalk } from '../store/useWalk'
import { useShards } from '../store/useShards'
import { heldShard } from '../store/hotbarPlace'
import { measureModel, useItemModel } from '../hooks/useItemModel'
import { heldWear } from '../lib/inventory'
import { ItemIcon } from '../hud/ItemIcon'
import { HELD_FOV, LEAN, TILT, TURN, VIEW_SHARE, heldChargeFit } from './HeldCharge'
import { needWorkshop } from '../store/workshopStorage'

type Box = { min: readonly number[]; max: readonly number[] }

/** A box for a thing that draws nothing yet (its parts still on their way): one block. */
const UNIT: Box = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }

/**
 * Each model's bounds with its parts, measured (useItemModel measureModel) and kept while the model lives, with the
 * stamp of your own pieces it was measured with (store/localObjects.ts ownThumbKey; '' for a shard drawn from the
 * relays alone): a piece of yours edited since is a new stamp, so it is measured again (review, 2026-12-16).
 */
const measured = new WeakMap<ShardModel, { stamp: string; box: Box }>()
/** Each model's bounds from its own points, worked out once, for the moment before the measurement arrives. */
const ownBounds = new WeakMap<ShardModel, Box>()

/** Its bounds now: as measured with its parts once that is known, else its own points (sno-core placedBounds). */
export function heldShardBox(shard: ShardModel): Box {
  const known = measured.get(shard)?.box ?? ownBounds.get(shard)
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
 * How far past the held box's middle a held thing may reach, up, down and to the left, in held boxes (styles.css
 * --held-up, --held-down and --held-left: up to DOWN's foot, down to the hotbar's top, up to the tools' right side).
 * Infinity: no limit (a desktop's held block's place).
 */
export type HeldRoom = { up: number; down: number; left: number }
export const NO_ROOM_LIMIT: HeldRoom = { up: Infinity, down: Infinity, left: Infinity }

/** One held box, in the model's units at its depth: the canvas is VIEW_SHARE boxes across (HeldCharge). */
const boxUnits = (depth: number): number => (2 * depth * Math.tan((HELD_FOV * Math.PI) / 360)) / VIEW_SHARE

type HeldFit = { scale: number; centre: [number, number, number]; depth: number; lift: number; shift: number }

/**
 * How a model sits in the held box. HeldCharge's fit first (HELD_SHARE of the box at its tallest or widest, centred:
 * the footprint), then a thin or flat thing grows until its short side is SHORT_MIN of the footprint, its long side
 * LONG_MAX at most, so a platform reads as a slab and a candle stand as a stand; proportions are always kept (one
 * scale). `lift` and `shift` move it on screen: grown past the footprint it grows up and to the left (its foot and its
 * right side stay); short of it, its top stands where a held block's top does, rather than sinking low in the box.
 * `room` stops it short of the controls round a phone's box (review of #1139): taller than the room between the top it
 * may reach and its foot (the footprint's foot, or higher where `room.down` says), or wider than the room left of its
 * right side, it is drawn smaller (proportions kept); otherwise it slides down, up or right just enough.
 */
export function heldShardFit(box: Box, room: HeldRoom = NO_ROOM_LIMIT): HeldFit {
  return place(box, room).fit
}

/** Where a fit reaches on screen, in the model's units at its depth from the box's middle (up and right positive). */
type Reach = { top: number; foot: number; left: number; right: number }

/**
 * Where a placed box reaches on screen, drawn as the canvas draws it: its eight corners turned (TILT, TURN, LEAN, as
 * Held's group), scaled, moved by the fit and seen through the camera, so a deep thing's near corners count larger.
 */
function project(box: Box, fit: HeldFit): Reach {
  const [cx, sx] = [Math.cos(TILT), Math.sin(TILT)], [cy, sy] = [Math.cos(TURN), Math.sin(TURN)], [cz, sz] = [Math.cos(LEAN), Math.sin(LEAN)]
  const r: Reach = { top: -Infinity, foot: Infinity, left: Infinity, right: -Infinity }
  for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) {
    const x0 = ((i ? box.max[0] : box.min[0]) - fit.centre[0]) * fit.scale
    const y0 = ((j ? box.max[1] : box.min[1]) - fit.centre[1]) * fit.scale
    const z0 = ((k ? box.max[2] : box.min[2]) - fit.centre[2]) * fit.scale
    // Three's 'XYZ' order: the lean (Z) first, then the turn (Y), then the tilt (X).
    const x1 = x0 * cz - y0 * sz, y1 = x0 * sz + y0 * cz
    const x2 = x1 * cy + z0 * sy, z2 = -x1 * sy + z0 * cy
    const y3 = y1 * cx - z2 * sx, z3 = y1 * sx + z2 * cx
    const away = fit.depth - z3
    const x = ((x2 + fit.shift) * fit.depth) / away, y = ((y3 + fit.lift) * fit.depth) / away
    r.top = Math.max(r.top, y); r.foot = Math.min(r.foot, y); r.left = Math.min(r.left, x); r.right = Math.max(r.right, x)
  }
  return r
}

/**
 * heldShardFit, and where it reaches on screen. Placed first on its flat reach (tall and wide as held); with room to
 * keep, it is placed again, the room taken in by what the camera adds, until what it draws is inside it.
 */
function place(box: Box, room: HeldRoom): { fit: HeldFit; reach: Reach } {
  const w = box.max[0] - box.min[0], h = box.max[1] - box.min[1], d = box.max[2] - box.min[2]
  // A flat or empty thing (a single plane, a point) still gets a size: never a scale of infinity.
  if (!(Math.max(w, h, d) > 1e-6)) return place(UNIT, room)
  const unit = boxUnits(heldChargeFit(box).depth)
  const want = { up: room.up * unit, down: room.down * unit, left: room.left * unit }
  let fit = flatFit(box, want)
  let reach = project(box, fit)
  // No room to keep (a desktop): placed as it is. Otherwise only the sides with a limit are held to it.
  if (want.up === Infinity && want.down === Infinity && want.left === Infinity) return { fit, reach }
  // Each side taken in by what it drew past its limit (or let out by what it fell short, never past the limit itself).
  const take = { ...want }
  for (let n = 0; n < 12; n++) {
    const over = { up: reach.top - want.up, down: -want.down - reach.foot, left: -want.left - reach.left }
    // Done when no side is past its limit, and each side is at its limit or was never taken in.
    const done = (k: keyof typeof over): boolean => Math.abs(over[k]) <= 1e-4 * unit || (over[k] < 0 && take[k] === want[k])
    if (done('up') && done('down') && done('left')) break
    take.up = Math.min(want.up, take.up - over.up)
    take.down = Math.min(want.down, take.down - over.down)
    take.left = Math.min(want.left, take.left - over.left)
    fit = flatFit(box, take)
    reach = project(box, fit)
  }
  return { fit, reach }
}

/** The fit on its flat reach (tall and wide as held, no perspective), kept inside `room` (the model's units). */
function flatFit(box: Box, room: { up: number; down: number; left: number }): HeldFit {
  const w = box.max[0] - box.min[0], h = box.max[1] - box.min[1], d = box.max[2] - box.min[2]
  const base = heldChargeFit(box)
  // Its on-screen reach, tall and wide, as it is held (tilted toward you, turned), unscaled.
  const tall0 = h * Math.cos(TILT) + d * Math.abs(Math.sin(TILT))
  const wide0 = w * Math.cos(TURN) + d * Math.abs(Math.sin(TURN))
  const long = Math.max(tall0, wide0), short = Math.min(tall0, wide0)
  const footprint = base.scale * long
  let scale = base.scale
  if (short * scale < SHORT_MIN * footprint) scale = short > 1e-9 ? Math.min((SHORT_MIN * footprint) / short, (LONG_MAX * footprint) / long) : (LONG_MAX * footprint) / long
  // From its lowest foot (the footprint's, or higher where the room says) up to the top it may reach; from its right
  // side (the footprint's) to the left. Taller or wider than that, it is drawn smaller.
  const up = room.up, left = room.left, down = Math.min(room.down, footprint / 2)
  const tallRoom = Math.max(up + down, 0.1 * footprint), wideRoom = Math.max(left + footprint / 2, 0.1 * footprint)
  if (tall0 * scale > tallRoom) scale = tallRoom / tall0
  if (wide0 * scale > wideRoom) scale = wideRoom / wide0
  const tall = tall0 * scale, wide = wide0 * scale
  return {
    ...base,
    scale,
    lift: Math.max(Math.min(tall > footprint ? (tall - footprint) / 2 : (footprint - tall) / 2, up - tall / 2), tall / 2 - down),
    shift: Math.max(wide > footprint ? -(wide - footprint) / 2 : 0, wide / 2 - left),
  }
}

/**
 * Where a fit reaches on screen, in held boxes from the box's middle (up and right positive): its top, foot, left and
 * right sides, as the canvas draws it (the perspective and the lean counted).
 */
export function heldShardReach(box: Box, room: HeldRoom = NO_ROOM_LIMIT): Reach {
  const { fit, reach } = place(box, room)
  const unit = boxUnits(fit.depth)
  return { top: reach.top / unit, foot: reach.foot / unit, left: reach.left / unit, right: reach.right / unit }
}

/** The room round the held box as the stylesheet gives it now (--held-up, --held-down, --held-left), read again when the window changes. */
function useHeldRoom(): [(el: HTMLDivElement | null) => void, HeldRoom] {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState<HeldRoom>(NO_ROOM_LIMIT)
  useEffect(() => {
    if (!el || typeof window === 'undefined') return
    const read = (): void => {
      const cs = getComputedStyle(el)
      const n = (k: string): number => { const v = parseFloat(cs.getPropertyValue(k)); return Number.isFinite(v) ? v : Infinity }
      const up = n('--held-up'), down = n('--held-down'), left = n('--held-left')
      setRoom((was) => (was.up === up && was.down === down && was.left === left ? was : { up, down, left }))
    }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [el])
  return [setEl, room]
}

/** Its bounds, measured with its parts once (async), the own points meanwhile; worked out again only when they change. */
function useHeldBox(shard: ShardModel | null, own: boolean): Box | null {
  const [got, bump] = useState(0)
  // Your own pieces as they stand: a string, so only an edit to one of them draws this again.
  const stamp = useWorkshop(() => (own && shard ? ownThumbKey(shard) : ''))
  useEffect(() => {
    if (!shard || measured.get(shard)?.stamp === stamp) return
    let live = true
    void measureModel(shard, own).then((x) => {
      if (!x || !live) return
      measured.set(shard, { stamp, box: { min: x.centre.map((c, k) => c - x.half[k]), max: x.centre.map((c, k) => c + x.half[k]) } })
      bump((n) => n + 1)
    }).catch(() => {})
    return () => { live = false }
  }, [shard, own, stamp])
  return useMemo(() => (shard ? heldShardBox(shard) : null), [shard, got])
}

/**
 * The model in hand, if the thing has a 3D form: a shard of yours, an ITEMS row's shard, a key's model. `own` when it
 * is a shard from your workshop: its pieces are drawn from there first (lib/parts.ts fetchOwnFirst), as its BAG SHARDS
 * tile and the workshop's MENU draw them. Read from the relays alone, a composite whose pieces no relay holds was only placeholder boxes in hand
 * (owner, 2026-12-15). What you found or were given is drawn as everyone sees it.
 */
function useHeldModel(e: HeldEntry | null): { shard: ShardModel | null; own: boolean } {
  const own = useWorkshop((s) => (e?.kind === 'shard' ? heldShard(s, e.id) : null))
  // The library is read when something shows it: the shard in hand (boot.tsx).
  useEffect(() => { if (e?.kind === 'shard') needWorkshop() }, [e?.kind])
  const item = useInventory((s) => (e?.kind === 'item' ? s.items[e.id] ?? null : null))
  const worn = useItemModel(item && !item.shard ? heldWear(item) : null)
  return { shard: own ?? item?.shard ?? worn?.shard ?? null, own: own !== null }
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

function Held({ shard, own, box, room }: { shard: ShardModel; own: boolean; box: Box; room: HeldRoom }): JSX.Element {
  const fit = useMemo(() => heldShardFit(box, room), [box, room])
  return (
    <group position={[fit.shift, fit.lift, -fit.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
      <group scale={fit.scale}>
        <group position={[-fit.centre[0], -fit.centre[1], -fit.centre[2]]}>
          <OwnPartsContext.Provider value={own}>
            <ShardMesh shard={shard} lit still />
          </OwnPartsContext.Provider>
        </group>
      </group>
    </group>
  )
}

/** Whether a placement just went out (useShards `deployStatus` reaching 'done'): once per placement, from MAIN's cards
 * as from VIEW's, the cards staying up for AGAIN or not. */
export function placedOut(st: { deployStatus: string }, was: { deployStatus: string }): boolean {
  return st.deployStatus === 'done' && was.deployStatus !== 'done'
}

/**
 * A dip each time a placement goes out while a typed thing is in hand: the carried block's and the Charge's dip, its
 * two names taking turns so it starts again without remaking anything.
 */
function useHeldDip(holding: boolean): number {
  const [dip, setDip] = useState(0)
  useEffect(() => useShards.subscribe((st, was) => {
    if (holding && placedOut(st, was)) setDip((d) => d + 1)
  }), [holding])
  return dip
}

/** The typed thing in hand (TerrainView.tsx mounts it in MAIN beside the carried block, which shows for blocks only). */
export function HeldShard(): JSX.Element | null {
  const e = useTerrain((s) => heldInHand(s.inventory))
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const itemType = useInventory((s) => (e?.kind === 'item' ? s.items[e.id]?.type : undefined))
  const { shard, own } = useHeldModel(e)
  const box = useHeldBox(shard, own)
  const [roomRef, room] = useHeldRoom()
  // The box, once made, stays for the visit (hidden for another slot); its canvas only while something shows in it and
  // a while after (scene/canvasKeep.ts), so a change of slot and back keeps its WebGL context, and a block in hand does
  // not hold one for nothing.
  const [made, setMade] = useState(false)
  useEffect(() => { if (shard && !made) setMade(true) }, [shard, made])
  const on = !!shard && !!box
  const kept = useCanvasKept(on)
  const walk = walking ? ' is-walking' : ''
  const dip = useHeldDip(e !== null)
  const dipCls = dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''
  return (
    <>
      {made && (
        <div ref={roomRef} className={`terrain-held terrain-held--shard${walk}`} aria-hidden style={on ? undefined : { visibility: 'hidden' }} data-held={on ? e?.kind : undefined}>
          <div className={`terrain-held-charge__dip${dipCls}`}>
          <div className="terrain-held-charge__sway">
            <div className="terrain-held-charge__view">
              {kept && (
              <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
                <Pacer on={on} stamp={[shard, box, room]} />
                <ShardLights />
                {on && <Held shard={shard!} own={own} box={box!} room={room} />}
              </Canvas>
              )}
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
