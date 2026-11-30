/**
 * Sheet.tsx - what a top-level area, the palette or the object picker opens
 * in (workshop redesign, phase 1): a sheet risen from the bottom, over the
 * strip but never over the dock, and never over the top bar or the rail, so
 * the object stays in sight above it (the bench frames it there). One at a
 * time. Its header says which area and which shard; X, the area's button
 * again, Esc, or a swipe down on the header puts it away.
 *
 * A picker sheet may have two heights (`full` and `onFull`; the STAMP
 * sheet, owner 2026-11-29: "this panel needs to be most of the screen until
 * something is selected"): FULL up to the top bar, so a list gets the room,
 * and its resting height (the CSS `--ws-sheet-rest`, in pixels) so the
 * object shows above it. A swipe up on the header raises it to FULL; a swipe
 * down lowers it to rest, and only from rest puts it away.
 */

import { useRef, type ReactNode, type Ref } from 'react'
import { ModalClose } from '../../hud/ui/ModalClose'

/** How far a swipe on the header must travel, in CSS pixels, to change the sheet's height or put it away. */
const SWIPE_CLOSE_PX = 56

/** What a swipe on the header does: a sheet of one height only goes away (down); a sheet of two goes up to FULL, down to rest, and away from rest. */
export function sheetSwipe(twoHeights: boolean, full: boolean, dir: 'up' | 'down'): 'full' | 'rest' | 'close' | null {
  if (!twoHeights) return dir === 'down' ? 'close' : null
  if (dir === 'up') return full ? null : 'full'
  return full ? 'rest' : 'close'
}

interface SheetProps {
  /** The region's accessible name: Menu, Shard, Motion, Avatar, Grid. */
  name: string
  /** The words in the header. */
  title: string
  /** After the title, dimmer: the shard's name, a count. */
  sub?: ReactNode
  onClose: () => void
  /** `tall` stands on the strip rather than covering it (the palette, the object picker). */
  tall?: boolean
  /** A sheet of two heights: whether it is up at FULL now (see the top of this file). */
  full?: boolean
  /** Given, the sheet has two heights and a swipe on its header moves between them. */
  onFull?: (full: boolean) => void
  /** The scrolling body, for a sheet that remembers where it was scrolled to. */
  bodyRef?: Ref<HTMLDivElement>
  className?: string
  children: ReactNode
}

export function Sheet({ name, title, sub, onClose, tall = false, full = false, onFull, bodyRef, className, children }: SheetProps): JSX.Element {
  const swipe = useRef<{ id: number; y: number } | null>(null)
  const swiped = (dir: 'up' | 'down'): void => {
    const to = sheetSwipe(!!onFull, full, dir)
    if (to === 'close') onClose()
    else if (to) onFull?.(to === 'full')
  }
  const heights = onFull ? ` ws__sheet--snap${full ? ' ws__sheet--full' : ''}` : ''
  return (
    <section className={`ws__sheet${tall ? ' ws__sheet--tall' : ''}${heights}${className ? ` ${className}` : ''}`} role="region" aria-label={name}>
      <div
        className="ws__sheet-head"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return
          swipe.current = { id: e.pointerId, y: e.clientY }
          try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* followed while over the header anyway */ }
        }}
        onPointerMove={(e) => {
          const s = swipe.current
          if (!s || s.id !== e.pointerId) return
          const dy = e.clientY - s.y
          if (Math.abs(dy) <= SWIPE_CLOSE_PX) return
          swipe.current = null
          swiped(dy > 0 ? 'down' : 'up')
        }}
        onPointerUp={() => { swipe.current = null }}
        onPointerCancel={() => { swipe.current = null }}
      >
        <span className="ws__sheet-grab" aria-hidden />
        <h2 className="ws__sheet-title">{title}</h2>
        {sub !== undefined && <span className="ws__sheet-sub">{sub}</span>}
        <ModalClose onClose={onClose} label={`Close ${title}`} title={`Close ${title} (Esc)`} />
      </div>
      <div className="ws__sheet-body" ref={bodyRef}>
        {children}
      </div>
    </section>
  )
}
