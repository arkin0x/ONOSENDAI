/**
 * PlaneChip.tsx: the plane you are in, always under the compass (owner, 2026-11-29:
 * "can we get an I-Space/D-Space toggle persistently under the compass?"; then "the
 * dspace/ispace toggle should be the exact width of the compass ... If both D space
 * and I space don't fit on the same button as a left right toggle, then make it simply
 * show the one that you're currently in. Pressing toggles it.").
 *
 * One thin button, as wide as the compass: D-SPACE in DATASPACE's cyan or I-SPACE in
 * IDEASPACE's violet (styles.css .planechip). A press flips the plane, the same as the
 * view menu's button and the P key (hooks/usePlaneToggle). It shows wherever the
 * compass shows and is hidden with it.
 */
import { usePlaneToggle } from '../hooks/usePlaneToggle'

/** What the button says for each plane. */
export const PLANE_WORDS = ['D-SPACE', 'I-SPACE'] as const

export function PlaneChip({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const { plane, toggle } = usePlaneToggle()
  if (hidden) return null
  const p = plane === 1 ? 1 : 0
  return (
    <button
      type="button"
      className={`planechip planechip--${p}`}
      aria-label={`Plane: ${PLANE_WORDS[p]}. Press for ${PLANE_WORDS[1 - p]}.`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggle() }}
    >{PLANE_WORDS[p]}</button>
  )
}
