/**
 * PlaneChip.tsx: the plane you are in, under the compass (owner, 2026-11-29:
 * "can we get an I-Space/D-Space toggle persistently under the compass?"; then "the
 * dspace/ispace toggle should be the exact width of the compass ... If both D space
 * and I space don't fit on the same button as a left right toggle, then make it simply
 * show the one that you're currently in. Pressing toggles it.").
 *
 * One button, as wide as the compass: D-SPACE in DATASPACE's cyan or I-SPACE in
 * IDEASPACE's violet (styles.css .planechip), its key (P) printed under the word, the
 * two as one block in the middle of the plate by their capitals (owner, 2026-12-05:
 * "i-space is not vertically centered as it should be"). A
 * press flips the plane, the same as the view menu's button and the P key
 * (hooks/usePlaneToggle). It shows wherever the compass shows and is hidden with it.
 *
 * First person (WALK, and TERRAIN which walks under it) shows only the letter, D or I,
 * on the compass's corner (owner, 2026-12-03, decision 1 A: "MAIN shows a D/I letter on
 * the compass corner; the button only in VIEW"): you walk in one plane there, so the
 * plane is still on screen and the button's row goes back to the scene. The flip is one
 * tap away: the compass opens the view menu, the plane first in it (hud/ViewMenu.tsx).
 */
import { usePlaneToggle } from '../hooks/usePlaneToggle'
import { useCyberspace } from '../store/useCyberspace'
import { useMainHistory } from '../store/mainHistory'

/** What the button says for each plane. */
export const PLANE_WORDS = ['D-SPACE', 'I-SPACE'] as const
/** The letter on the compass's corner in first person. */
export const PLANE_LETTERS = ['D', 'I'] as const

export function PlaneChip({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const { plane, toggle } = usePlaneToggle()
  // First person: the letter only (decision 1 A). MAIN looking back along your chain is still MAIN's first person here,
  // so the letter stays and no plate comes up (store/mainHistory.ts).
  const mainBack = useMainHistory()
  const firstPerson = useCyberspace((s) => s.walking) || mainBack
  if (hidden) return null
  const p = plane === 1 ? 1 : 0
  if (firstPerson) {
    return <span className={`planeletter planeletter--${p}`} role="img" aria-label={`Plane: ${PLANE_WORDS[p]}`}>{PLANE_LETTERS[p]}</span>
  }
  return (
    <button
      type="button"
      className={`planechip planechip--${p} chamfered`}
      aria-label={`Plane: ${PLANE_WORDS[p]}. Press for ${PLANE_WORDS[1 - p]}.`}
      aria-keyshortcuts="P"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggle() }}
    ><span className="planechip__word">{PLANE_WORDS[p]}</span><span className="planechip__key" aria-hidden>P</span></button>
  )
}
