/**
 * FocusBar.tsx - the way home from a plain focus view.
 *
 * GO TO IT on a hidden thing, VIEW on a loot item, or tapping one of your
 * deployments flies the scene to a point that is not your avatar: the store's
 * `focus` is set and the controls stand down. Spectating has SpectateBar and
 * hyperspace views have HyperspaceBar, but a focus reached any other way had
 * no exit at all: on a keyboard Escape worked, on a phone nothing did. This bar is that
 * exit. It shows whenever a focus is standing and no other bar owns it, and
 * RETURN puts the anchor back on your avatar at the zoom you left.
 *
 * Not in VIEW (store/viewToggle.ts): there VIEW again is the way back, and
 * RETURN TO AVATAR, which ended VIEW for HOP, changed the mode under the
 * player (owner, 2026-12-03: "the viewing a coord returned to Avatar toast
 * seems unnecessary now. And it changes the mode which shouldn't be allowed
 * nor present"). RECALL brings the cursor home still in VIEW, and Escape goes
 * back to MAIN as VIEW again does (the old RETURN only where MAIN will not
 * open, the teaching list).
 *
 * Past the tour RETURN never leaves the old HOP standing (viewToggle viewOrMain): back on your avatar it is MAIN, and
 * a cursor left off you (a goal lined up as the view ended) is VIEW there with HOP HERE ready.
 */

import { useCyberspace, type CyberFocus } from '../store/useCyberspace'
import type { Position } from '../lib/space'
import { useHyperspace } from '../store/useHyperspace'
import { useEscape } from '../hooks/useEscape'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { pressView, viewOrMain } from '../store/viewToggle'

/** What VIEWING says for a free view (VIEW, SCAN, a pin or a place gone to). */
export const FREE_VIEW_LABEL = 'A COORD'

/**
 * What VIEWING says. A fixed look says what it looks at. A free view says
 * only that it is on a coordinate, not which: the pad moves it, and the axes
 * made the chip too long (arkinox, 2026-11-02). Unless the view has a name,
 * a starred place or a person (arkinox, 2026-11-03, ruled): then the name,
 * for as long as the cursor is on the very place the name was given for, in
 * its plane (CyberFocus.named). Driven off it, re-anchored past it or turned
 * to the other plane, it is A COORD again. A /C/ prefix's name holds in both
 * planes (named.plane null): the region is the same box in each.
 */
export function viewingLabel(focus: CyberFocus | null, cursor: Position, plane: number): string | null {
  if (focus === null) return null
  if (!focus.drive) return focus.label
  const at = focus.named
  const onIt = at !== undefined && at.position.x === cursor.x && at.position.y === cursor.y && at.position.z === cursor.z && (at.plane === null || at.plane === plane)
  return onIt && focus.label.trim() !== '' ? focus.label : FREE_VIEW_LABEL
}

export function FocusBar(): JSX.Element | null {
  const focus = useCyberspace((s) => s.focus)
  const focusLabel = useCyberspace((s) => viewingLabel(s.focus, s.cursor, s.anchorPlane))
  const spectating = useCyberspace((s) => s.spectate !== null)
  const viewOwned = useHyperspace((s) => s.viewOwned)
  // BUILD mode rides the free view and has its own bar (BuildBar), with its
  // own EXIT and RETURN TO AVATAR. EXIT ends the view with the mode (HOP);
  // this bar comes back only for a view the mode ended under or handed on.
  // Every VIEW has this bar, hyperspace's too; the ride's look has its own
  // (HyperspaceViewBar).
  // A placing session past the tour is VIEW to the player (store/placeSession.ts): VIEW's bar stays up.
  const building = useBuilder((s) => s.active && !s.quiet)
  const shown = !(focusLabel === null || spectating || (viewOwned && !focus?.view) || building)
  // SCAN rides VIEW's view (store/useScan.ts): the bar says so, and RETURN ends both.
  const scanning = useScan((s) => s.active)
  // VIEW's own view: no bar, and Escape back to MAIN (see the head). SCAN, BUILD and the views other bars own are not
  // it.
  // The pad's own VIEW (viewing(), no BUILD), so a VIEW focus under the chain history (exploreIndex) keeps its bar and
  // its Escape. SCAN is VIEW's visor now (PROPOSAL-v2.md 2.2): no SCANNING bar either; VIEW again ends both.
  const viewingNow = useCyberspace((s) => s.focus?.view === true && s.exploreIndex === null)
  const inView = !building && viewingNow
  // Escape is RETURN while this bar stands, a chip on the Escape stack
  // (arkinox, 2026-10-01); it used to be a fallback in the keyboard hook.
  useEscape('chip', shown, () => {
    if (inView) { const now = pressView(); if (now !== 'view' && now !== 'scan') return }
    useCyberspace.getState().clearFocus()
    viewOrMain()
  })
  if (!shown || inView) return null
  return (
    <div className="hyperbar hyperbar--focus" role="status">
      <span className="hyperbar__glyph" aria-hidden="true">◈</span>
      <span className="hyperbar__text">
        <span className="hyperbar__label">{scanning ? 'SCANNING' : 'VIEWING'}</span>
        <span className="hyperbar__meta">{focusLabel}</span>
      </span>
      {/* A free view (VIEW, SCAN, a pin or a place gone to)
          says where RETURN goes, since the pad drives it like your head. */}
      <button className="hyperbar__end" onClick={() => { useCyberspace.getState().clearFocus(); viewOrMain() }} title="Back to your avatar (Esc)">{focus?.drive ? 'RETURN TO AVATAR' : 'RETURN'}</button>
    </div>
  )
}
