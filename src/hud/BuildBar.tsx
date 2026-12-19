/**
 * BuildBar.tsx - BUILD mode on screen: where the build cursor is, how big a
 * cell is, what to place, and the ways out.
 *
 * It stands in the instrument stack where the free view's FocusBar would,
 * since BUILD mode rides that view (store/useBuilder.ts). Minimal by
 * arkinox's ruling (2026-10-07): the wrench and BUILD with EXIT, one line
 * with the plane and cell size (the cursor's coordinate left it on
 * 2026-11-02), and the buttons. That
 * building does not move your avatar (design note §4.2) is said in EXPLAIN,
 * kept to short lines under a cap that fits a phone. EXIT goes back to HOP at your
 * avatar (arkinox, 2026-11-17), like the workshop's close; Escape does the same, as a chip on the Escape stack
 * that the mode itself registers (store/useBuilder.ts), after anything opened
 * inside the mode (a deploy's bar closes first).
 * RETURN TO AVATAR brings the build cursor back to you without leaving. It
 * sits beside EXIT and is there only while it has something to do: the
 * cursor away from you, or a chain explorer mark to clear (arkinox,
 * 2026-11-09: "move Avatar up to the same row as the exit button ... make it
 * disappear when its inactive"). On a narrow bar it has a second header row,
 * under EXIT on the right, kept even while it is gone, so nothing moves.
 *
 * While a deploy is lined up the deploy bar is the working surface and the
 * instrument stack, this bar with it, steps aside (App.tsx), as it always has.
 *
 * BUILD mode is the teaching list's only (newcomers, the tour; store/modeOrder.ts TEACHING_MODES). Its row of makers
 * became one BUILD button (unified BAG plan, decision 3, ruled A) that opens the BAG on MAKE (hud/BagMake.tsx), the one
 * place everyone makes things, and what MAKE makes lands at the build cursor. TERRAIN stays beside it where a tour
 * step lets TERRAIN through. Past the tour there is no BUILD mode and no bar: a placing session in VIEW shows only the
 * deploy cards (store/placeSession.ts), and BUILD (CREATE, the compass menu, B) opens the bag on MAKE.
 */

import { formatCellSize, formatDistance } from 'sno-core/scale'
import { samePosition, useCyberspace , ownStand} from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { SCAN_MAX_HEIGHT } from '../store/useShards'
import { buildPlane, moveUnderWay } from '../lib/buildCursor'
import { axisDistance } from '../lib/nearby'
import { Explanation } from './Explanation'
import { useCover } from '../hooks/useCover'
import { useLayoutEffect, useRef } from 'react'
import { Blocks, House, PackagePlus, Wrench } from 'lucide-react'
import { enterTerrainMode } from '../store/padMode'
import { TEACHING_MODES, useEffectiveModes } from '../store/modeOrder'
import { openBagOnMake } from '../terrain/openBag'

/** The buttons' icons, one size for all, matched to the 8px capitals beside them. */
const ICON = 12

export function BuildBar(): JSX.Element | null {
  // Covers the scene from above: BUILD frames the cursor below it (hooks/useCover).
  const coverRef = useCover('top')
  const active = useBuilder((s) => s.active)
  const quiet = useBuilder((s) => s.quiet)
  // TERRAIN is off in the teaching list (newcomers, the tour, /demo, TV): no button for it there.
  const terrainOffered = useEffectiveModes() !== TEACHING_MODES
  const cursor = useCyberspace((s) => s.cursor)
  // Where you stand on your own screen (ownStand): your head, or where you stood while a walk you left lands.
  const position = useCyberspace(ownStand)
  const plane = useCyberspace(buildPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // On your avatar: the same coordinate in the plane your head shows.
  const onAvatar = useCyberspace((s) => samePosition(s.cursor, ownStand(s)) && buildPlane(s) === s.plane)
  // A move committed before building that is still going: a proof being
  // computed, or a route stepping. Not a paused or failed route, which is
  // waiting on you and moves nothing. It is not the Builder's, and the bar
  // says so, with a STOP, since the pad's STOP is not shown while building.
  const moving = useCyberspace(moveUnderWay)
  // A mark from the chain explorer ([ ] Home End) can stand with the cursor
  // on your avatar (your own head, a boarding head): RETURN TO AVATAR still
  // clears it (toAvatar), so it stays while the mark does.
  const marked = useBuilder((s) => s.scrub !== null)
  const showHome = !onAvatar || marked
  // When RETURN TO AVATAR leaves the screen while it has the focus, however
  // it was done (pressed, Enter or Space on it, or X with it focused), the
  // focus goes to EXIT beside it rather than falling off the bar. Focus is
  // never taken from anywhere else: X from the canvas leaves it there.
  const exitRef = useRef<HTMLButtonElement>(null)
  const homeFocused = useRef(false)
  useLayoutEffect(() => {
    if (!active) { homeFocused.current = false; return }
    if (showHome || !homeFocused.current) return
    homeFocused.current = false
    exitRef.current?.focus()
  }, [active, showHome])
  // A placing session past the tour (store/placeSession.ts): no BUILD and no EXIT, only the deploy cards.
  if (!active || quiet) return null

  const stop = (): void => {
    const s = useCyberspace.getState()
    if (s.plan) s.cancelPlan()
    // Finished since the render: X here would end BUILD's view, not a move.
    else if (moveUnderWay(s)) s.cancel()
  }

  return (
    <div ref={coverRef} className="hyperbar buildbar" role="group" aria-label="Build mode">
      <div className="buildbar__head">
        <Wrench className="buildbar__glyph" size={14} strokeWidth={2.25} aria-hidden />
        {/* No BUILD here: the row's BUILD button says it once (review of #1147); the wrench and the line name the bar. */}
        <span className="hyperbar__text">
          {/* The plane, and the cell a placement lands in, which the zoom
              sets: one line. No coordinate (arkinox, 2026-11-02). */}
          <span className="hyperbar__meta">
            {plane === 0 ? 'DATASPACE' : 'IDEASPACE'} · 2^{scaleExp} · {formatCellSize(scaleExp)}
          </span>
        </span>
        {/* The header's second row: BUILD (and TERRAIN), with RETURN TO AVATAR at its right end while it has something to
            do. The row is there whether it is or not, a button tall, so nothing moves when it comes and goes and no empty
            row is kept for it (styles.css .buildbar__row); on a wide bar the row's buttons go into the header's own cells,
            RETURN TO AVATAR just left of EXIT. X does the same as RETURN TO AVATAR. */}
        {/* What can be made is the BAG's MAKE now (decision 3, ruled A): one BUILD that opens it, its wrench as the bar's.
            TERRAIN beside it where the teaching list lets TERRAIN through. The tooltips keep the verbs, and the
            accessible names hold their visible word (WCAG 2.5.3, label in name). */}
        <div className="buildbar__row">
          <div className="buildbar__acts">
            <button className="buildbar__act buildbar__make chamfered" onClick={openBagOnMake} aria-label="Build: make something" title="Build: make a message, an item, a chest and more, or place a shard; it lands at the build cursor"><PackagePlus className="item-icon buildbar__icon" size={ICON} strokeWidth={2.25} aria-hidden />BUILD</button>
            {terrainOffered && <button className="buildbar__act chamfered" onClick={() => { enterTerrainMode() }} aria-label="Terrain" title="Terrain: walk, mine and place blocks near your avatar (T)"><Blocks className="item-icon buildbar__icon" size={ICON} strokeWidth={2.25} aria-hidden />TERRAIN</button>}
          </div>
          {showHome && (
            <button className="buildbar__act buildbar__home chamfered" onClick={() => useBuilder.getState().toAvatar()} onFocus={() => { homeFocused.current = true }} onBlur={() => { homeFocused.current = false }} aria-label="Return to avatar" title="Return to avatar: bring the build cursor and the view back to your avatar, still building (X)"><House className="buildbar__icon" size={ICON} strokeWidth={2.25} aria-hidden />RETURN TO AVATAR</button>
          )}
        </div>
        <button ref={exitRef} className="hyperbar__end buildbar__exit chamfered" onClick={() => useBuilder.getState().exit()} title="Leave build mode, back to HOP at your avatar (Esc, or B)">EXIT</button>
      </div>

      {moving && (
        <div className="buildbar__warn">
          A move you committed before building is still under way; it moves your avatar when it finishes.
          <button className="buildbar__stop" onClick={stop} title="Stop that move (X)">STOP</button>
        </div>
      )}

      <Explanation pillClassName="chamfered">
        <ul className="buildbar__explain">
          <li>The white cube marked BUILD is the build cursor: what you place lands in its cell.</li>
          <li>Move it with the pad or W A S D (R and F for depth). + and − (Q and E on a keyboard) make the cells bigger or smaller. VIEW in the View panel jumps it anywhere; P switches the plane.</li>
          <li>TERRAIN (T) walks you through the ground near your avatar, to mine and place blocks; T or Esc comes back here.</li>
          <li>[ ] Home End aim it along a chain, yours or a spectated avatar's: each step puts it on that action. Spectating keeps build mode on.</li>
          <li>When you place something, its ghost shows where it lands and the green box is the region someone must compute to find it; the height you hide it at sets that box.</li>
          {/* The cutoff in words a touch screen shows: the deploy bar's chip
              explains itself only in a tooltip (arkinox, 2026-10-19). */}
          <li>At height {SCAN_MAX_HEIGHT} or less, any view that stops inside that box finds it; at {SCAN_MAX_HEIGHT + 1} or more, only someone who knows the spot and height.</li>
          <li>BUILD opens your bag on MAKE: what you make there lands at the build cursor. After a placement, AGAIN in MAKE lines it up with the same settings.</li>
          <li>While placing, STEP (, and . on a keyboard) moves and snaps it in smaller steps inside the cube, shown by the small white box, without moving the camera.</li>
          <li>Building never moves your avatar and signs no move.{onAvatar ? '' : ` Your avatar is ${formatDistance(axisDistance(cursor, position))} away.`}</li>
          <li>EXIT, Esc or B leaves build mode, back to HOP at your avatar.</li>
        </ul>
      </Explanation>
    </div>
  )
}
