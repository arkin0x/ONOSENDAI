/**
 * PlaneChip.tsx: the plane you are in, a letter on the compass's corner in every mode (owner, 2026-12-05, of the
 * I-SPACE plate showing under the small compass: "that probably shouldn't happen"; then, the plate going in VIEW and
 * every view that does not walk too: "agree, yes"). D or I, in the plane's colour, inside the compass's box at every
 * size it takes; it takes no tap: the compass's tap opens the view menu, the plane first in it (hud/ViewMenu.tsx), and
 * P flips it (hooks/usePlaneToggle).
 *
 * How it came to be, kept for the record: the plane under the compass (owner, 2026-11-29:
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

/** What the button says for each plane. */
export const PLANE_WORDS = ['D-SPACE', 'I-SPACE'] as const
/** The letter on the compass's corner in first person. */
export const PLANE_LETTERS = ['D', 'I'] as const

export function PlaneChip({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const { plane } = usePlaneToggle()
  if (hidden) return null
  const p = plane === 1 ? 1 : 0
  return <span className={`planeletter planeletter--${p}`} role="img" aria-label={`Plane: ${PLANE_WORDS[p]}`}>{PLANE_LETTERS[p]}</span>
}
