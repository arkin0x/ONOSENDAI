/**
 * Chamfer.tsx - a picture's frame with its top-left and bottom-right corners
 * cut at 45 degrees (owner, 2026-11-15: "the pictures should maybe have a
 * border. I think the top left and bottom right corners cut (chamfered) to
 * give it a cyberpunk vibe").
 *
 * Drawn by the house chamfer (hud/ui/chamfer.css, the one place a cut corner
 * is drawn; read its rule before cutting a corner anywhere): the line runs
 * round every edge, the two cuts included, at the same width as the straight
 * sides. What it frames sits in .chamfer__in, a line's width in and clipped
 * to the inner shape, which holds the fill, so a picture never pokes past a
 * cut corner.
 *
 * One size for every picture in a row of things, THUMB_PX: the Shard Feed's
 * ("the shard picture is a good size ... Make all pictures/icons the size of
 * the shard sizes").
 */

import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'

/** Every row picture's width and height, in CSS pixels: the Shard Feed's thumbnails (FeedList, .feed__thumb). */
export const THUMB_PX = 80

/** What else a frame may carry: a picture's handlers, as a row's drag handle (terrain/bagPlace.ts useRowGrab). */
export type ChamferHandle = Omit<HTMLAttributes<HTMLSpanElement>, 'className' | 'style' | 'children'>

/** `decorative` (the default) hides it from a screen reader, for a picture beside the words that name it; false keeps an <img>'s alt text heard. */
export function Chamfer({ size = THUMB_PX, className, decorative = true, children, ...handle }: { size?: number; className?: string; decorative?: boolean; children: ReactNode } & ChamferHandle): JSX.Element {
  const style = { '--chamfer-size': `${size}px` } as CSSProperties
  return (
    <span {...handle} className={className ? `chamfer ${className}` : 'chamfer'} style={style} aria-hidden={decorative ? 'true' : undefined}>
      <span className="chamfer__in">{children}</span>
    </span>
  )
}
