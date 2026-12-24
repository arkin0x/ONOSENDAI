/**
 * BagDragGhost.tsx - the picture of a BAG tile that follows the finger or the pointer while it is dragged onto the
 * hotbar (terrain/bagDrag.ts). The tile's own face in the house chamfer, gold-lined as a typed slot is, standing over
 * the finger (clear of the fingertip) or the pointer. Over a slot it stands clear above that slot's top edge, so the
 * lit slot and its number show: neither the finger nor the ghost hides it. It takes no touch and no click.
 */

import { createPortal } from 'react-dom'
import type { CSSProperties } from 'react'
import quarryIcon from '../assets/quarry-charge.png'
import quarryPlusIcon from '../assets/quarry-charge-plus.png'
import compilerHead from '../assets/compiler-head.png'
import { Chamfer } from '../hud/ui/Chamfer'
import { HeldFace } from './SlotStrip'
import { Swatch } from './Swatch'
import { useBagDrag, type BagLoad } from './bagDrag'

/** The ghost's size, CSS pixels: the MINING tiles' picture. */
export const GHOST_PX = 64
/** How far over a finger the ghost's middle stands, CSS pixels: its bottom edge clears the fingertip and a slot under it. */
export const GHOST_LIFT_TOUCH_PX = 66
/** How far over a mouse pointer the ghost's middle stands, CSS pixels: the pointer and what it points at show. */
export const GHOST_LIFT_MOUSE_PX = 44
/** The gap kept between the ghost's bottom edge and the top edge of the slot under the drag, CSS pixels. */
export const GHOST_CLEAR_PX = 6

/**
 * Where the ghost's middle stands: over the point by the lift, and never lower than clear above the slot under it;
 * across, never closer than half its width to either edge of a screen `width` wide, so it is whole over slot 1 or 9 on
 * a phone (review of #1157).
 */
export function ghostCentre(x: number, y: number, touch: boolean, overTop: number | null, width = Infinity): { x: number; y: number } {
  const lifted = y - (touch ? GHOST_LIFT_TOUCH_PX : GHOST_LIFT_MOUSE_PX)
  const half = GHOST_PX / 2
  const across = width >= GHOST_PX ? Math.min(Math.max(x, half), width - half) : x
  return { x: across, y: overTop === null ? lifted : Math.min(lifted, overTop - GHOST_CLEAR_PX - half) }
}

/** The face a load shows: a block's swatch, the charges' picture, the Compiler's hammer, a shard's thumbnail (or its kind's icon). */
function Face({ load }: { load: BagLoad }): JSX.Element {
  if (load.kind === 'block') return <Swatch id={load.id} size={34} />
  if (load.kind === 'charges') return <img className="terrain-kind__charge" src={load.plus ? quarryPlusIcon : quarryIcon} alt="" aria-hidden draggable={false} />
  if (load.kind === 'compiler') return <img className="compiler-art" src={load.art ?? compilerHead} alt="" aria-hidden draggable={false} />
  return <HeldFace e={load.entry} size={GHOST_PX - 8} />
}

export function BagDragGhost(): JSX.Element | null {
  const up = useBagDrag((d) => d.phase === 'dragging')
  const load = useBagDrag((d) => d.load)
  const x = useBagDrag((d) => d.x)
  const y = useBagDrag((d) => d.y)
  const touch = useBagDrag((d) => d.touch)
  const overTop = useBagDrag((d) => d.overTop)
  if (!up || !load || typeof document === 'undefined' || !document.body) return null
  const at = ghostCentre(x, y, touch, overTop, typeof window !== 'undefined' ? window.innerWidth : Infinity)
  const style = { transform: `translate3d(${Math.round(at.x - GHOST_PX / 2)}px, ${Math.round(at.y - GHOST_PX / 2)}px, 0)` } as CSSProperties
  return createPortal(
    <div className="bagdrag-ghost" style={style} aria-hidden>
      <Chamfer size={GHOST_PX}><Face load={load} /></Chamfer>
    </div>,
    document.body,
  )
}
