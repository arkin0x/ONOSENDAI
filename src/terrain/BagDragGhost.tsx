/**
 * BagDragGhost.tsx - the picture of a BAG tile that follows the finger or the pointer while it is dragged onto the
 * hotbar (terrain/bagDrag.ts). The tile's own face in the house chamfer, gold-lined as a typed slot is, standing just
 * over the finger or the pointer, so neither the finger nor the ghost hides the slot that lights under it. It takes no
 * touch and no click.
 */

import { createPortal } from 'react-dom'
import type { CSSProperties } from 'react'
import quarryIcon from '../assets/quarry-charge.png'
import { Chamfer } from '../hud/ui/Chamfer'
import { HeldFace } from './SlotStrip'
import { Swatch } from './Swatch'
import { useBagDrag, type BagLoad } from './bagDrag'

/** The ghost's size, CSS pixels: the RESOURCES tiles' picture. */
export const GHOST_PX = 64
/** How far over the finger or the pointer the ghost's middle stands, CSS pixels: its bottom edge clears the fingertip. */
export const GHOST_LIFT_PX = 44

/** The face a load shows: a block's swatch, the charges' picture, a shard's thumbnail (or its kind's icon). */
function Face({ load }: { load: BagLoad }): JSX.Element {
  if (load.kind === 'block') return <Swatch id={load.id} size={34} />
  if (load.kind === 'charges') return <img className="terrain-kind__charge" src={quarryIcon} alt="" aria-hidden draggable={false} />
  return <HeldFace e={load.entry} size={GHOST_PX - 8} />
}

export function BagDragGhost(): JSX.Element | null {
  const up = useBagDrag((d) => d.phase === 'dragging')
  const load = useBagDrag((d) => d.load)
  const x = useBagDrag((d) => d.x)
  const y = useBagDrag((d) => d.y)
  if (!up || !load || typeof document === 'undefined' || !document.body) return null
  const style = { transform: `translate3d(${Math.round(x - GHOST_PX / 2)}px, ${Math.round(y - GHOST_PX / 2 - GHOST_LIFT_PX)}px, 0)` } as CSSProperties
  return createPortal(
    <div className="bagdrag-ghost" style={style} aria-hidden>
      <Chamfer size={GHOST_PX}><Face load={load} /></Chamfer>
    </div>,
    document.body,
  )
}
