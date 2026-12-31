/**
 * PlaceNudge.tsx - NUDGE on the placing cards, in GO and in VIEW, for everything placed (owner, 2026-12-18: "the nudge
 * panel is the top left black/yellow button above the hotbar when you're in a standard VIEW mode. opening it reveals
 * the directional pad, zoom buttons, cyberspace and earth zooms, and region picker. This nudge button needs to be on the
 * top left of the place panel in any place mode/for any place item ... PLACE should be the same for all things").
 *
 * The very button VIEW has over its hotbar (hud/TouchControls.tsx, `nudgebtn`), at the left end of the row over the
 * cards (hud/DeployBar.tsx PlacingTop), across from BAG and GO/VIEW; open, the very pad VIEW's NUDGE opens (the region
 * picker, Earth and cyberspace, the six arrows, + 2^n -), over the cards' top left. One switch for both
 * (store/nudge.ts), so it stays open across the GO/VIEW toggle.
 *
 * In VIEW every key does what VIEW's own does: the arrows step the placement a cell (store/cursorStep.ts stepCursor, the
 * MOVE card's step), the rest zoom and pick a region, each with the key that does it while placing (hud/cursorMoves.tsx
 * PLACE_PAD_KEYS). In GO the arrows step it in GO as the
 * MOVE card's do (never into you or a block: dimmed there). MAIN has no zoom (2^0, first person), so zoom, Earth,
 * cyberspace and the region picker take the placement across to VIEW (store/placeToggle.ts, as the toggle does) and
 * then do it there (ruled with the owner's go, 2026-12-18). GO prints no keys: none of them steps it there. No Z on the
 * button: with something lined up Z turns it (hooks/useKeyboard.ts).
 */

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { Box, Globe, Move, Scan } from 'lucide-react'
import { noCallout, useRepeatable } from '../hooks/useRepeatable'
import { nudgeOwnClick, shutNudge, toggleNudge, useNudge } from '../store/nudge'
import { useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { mainPlacing } from '../store/mainPlace'
import { placeToggleWay, togglePlacing } from '../store/placeToggle'
import { canStepCursor, stepCursor } from '../store/cursorStep'
import { toggleRegion, useRegion } from '../store/useRegion'
import { EARTH_SCALE_EXP } from '../lib/hyperspace/interest'
import { MAX_SCALE_EXP } from '../lib/space'
import type { MoveName } from '../lib/moves'
import { PLACE_PAD_KEYS, cursorMoveKeys } from './cursorMoves'
import { pressNearestKey } from './padGap'

/** The six arrows' moves, in the pad's order. */
const MOVES: readonly MoveName[] = ['away', 'up', 'toward', 'left', 'down', 'right']

/**
 * `act` in VIEW. From GO, the placement goes across to VIEW first, on its placed point, the way the toggle takes it, and
 * `act` follows once VIEW's session holds it; nothing when the toggle is off (being sent, on a ride).
 */
export async function inViewThen(act: () => void): Promise<void> {
  if (!mainPlacing()) { act(); return }
  if (placeToggleWay() !== 'view') return
  await togglePlacing()
  if (!mainPlacing() && useCyberspace.getState().viewing() && useBuilder.getState().active) act()
}

/** A zoom by `delta` (positive coarser), in VIEW; from GO, in VIEW once across. */
export function nudgeZoom(delta: number | 'reset' | 'earth' | 'cube'): Promise<void> {
  return inViewThen(() => {
    const s = useCyberspace.getState()
    const d = delta === 'reset' ? -s.scaleExp : delta === 'earth' ? EARTH_SCALE_EXP - s.scaleExp : delta === 'cube' ? MAX_SCALE_EXP : delta
    s.adjustScale(d)
  })
}

/** The region picker on or off, in VIEW; from GO, on in VIEW once across. */
export function nudgeRegion(): Promise<void> {
  return inViewThen(() => toggleRegion())
}

/** NUDGE on the cards: VIEW's own button, at the row's left end. */
export function PlaceNudgeButton(): JSX.Element {
  const open = useNudge((n) => n.open)
  // The pointer that last pressed it (and toggled it), so that press's own click is not a second toggle.
  const pressId = useRef<number | null>(null)
  // The cards gone, the pad goes with them; the next placement starts with it shut.
  useEffect(() => () => shutNudge(), [])
  return (
    <button
      type="button"
      className={`nudgebtn chamfered${open ? ' is-on' : ''}`}
      aria-pressed={open}
      aria-expanded={open}
      title={open ? 'Shut the arrows and zooms' : 'Nudge: the six arrows, the zooms and the region'}
      aria-label={open ? 'Shut the nudge pad' : 'Nudge'}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); pressId.current = e.pointerId; toggleNudge() }}
      onClick={(e) => { e.stopPropagation(); if (!nudgeOwnClick(pressId.current, e.nativeEvent as { pointerId?: number }, e.detail)) toggleNudge(); pressId.current = null }}
    >
      <Move size={16} strokeWidth={2} aria-hidden />
      <span className="nudgebtn__word">NUDGE</span>
    </button>
  )
}

/** The pad NUDGE opens over the cards: VIEW's own keys, in VIEW's places (styles.css .touchpad--place). */
export function PlaceNudgePad({ inView }: { inView: boolean }): JSX.Element | null {
  const open = useNudge((n) => n.open)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const regionOn = useRegion((r) => r.active)
  // Over MAIN an arrow that would put it into you or into a block is dimmed, as on the MOVE card.
  const stuck = useCyberspace((s) => (!inView && s.placeAim !== null ? MOVES.filter((m) => !canStepCursor(m, s)).join(' ') : ''))
  const bind = useRepeatable()
  if (!open) return null
  const hint = (letter: string, arrow: string): string => (inView ? arrow : letter)
  const six = cursorMoveKeys(hint, inView ? PLACE_PAD_KEYS : {})
  // One press, one act, on the press itself (as VIEW's Earth and cube keys go).
  const tap = (act: () => void) => ({ ...noCallout, onPointerDown: (e: ReactPointerEvent) => { e.preventDefault(); e.stopPropagation(); act() } })
  // In VIEW the zoom steps repeat while held, as VIEW's do; from GO a press goes across once.
  const zoom = (delta: number) => (inView ? bind(() => { void nudgeZoom(delta) }) : tap(() => { void nudgeZoom(delta) }))
  return (
    <div className="touchpad touchpad--mode-view touchpad--nudge touchpad--place is-open" role="group" aria-label="Nudge what is being placed" onPointerDown={pressNearestKey}>
      <button type="button" className={`touchpad__key touchpad__key--region chamfered${regionOn ? ' is-on' : ''}`} title="Region: pick a region for a private speakeasy" aria-label="Region selector" aria-pressed={regionOn} {...tap(() => { void nudgeRegion() })}>
        <Scan size={16} strokeWidth={2.25} aria-hidden />
      </button>
      <button type="button" className="touchpad__key touchpad__key--earth chamfered" title="Zoom to Earth's scale (2^52)" aria-label="Zoom to 2^52" {...tap(() => { void nudgeZoom('earth') })}>
        <Globe size={16} strokeWidth={2.25} aria-hidden />
      </button>
      <button type="button" className="touchpad__key touchpad__key--cube chamfered" title="Zoom all the way out (2^84)" aria-label="Zoom out to 2^84" {...tap(() => { void nudgeZoom('cube') })}>
        <Box size={16} strokeWidth={2.25} aria-hidden />
      </button>
      {six.map((k) => (
        <button key={k.cell} type="button" className={`touchpad__key touchpad__key--${k.cell} chamfered`} title={inView ? k.title : k.title.replace(/ \(.*\)$/, '')} aria-label={k.title.replace(/ \(.*\)$/, '')} disabled={stuck.split(' ').includes(k.cell)} {...bind(() => stepCursor(k.cell))}>
          {k.glyph}
          {inView && k.keyHint && <span className="touchpad__keyhint" aria-hidden>{k.keyHint}</span>}
        </button>
      ))}
      <button type="button" className="touchpad__key touchpad__key--zoomout chamfered" title={inView ? 'Coarser scale (Q)' : 'Coarser scale'} aria-label="Coarser scale" disabled={inView && scaleExp >= MAX_SCALE_EXP} {...zoom(1)}>
        +{inView && <span className="touchpad__keyhint" aria-hidden>Q</span>}
      </button>
      <button type="button" className="touchpad__hub chamfered" aria-label={`Scale 2^${scaleExp}. Tap to reset scale to 2^0.`} title="Reset scale to 2^0" {...tap(() => { void nudgeZoom('reset') })}>2^{scaleExp}</button>
      <button type="button" className="touchpad__key touchpad__key--zoomin chamfered" title={inView ? 'Finer scale (E)' : 'Finer scale'} aria-label="Finer scale" disabled={scaleExp <= 0} {...zoom(-1)}>
        −{inView && <span className="touchpad__keyhint" aria-hidden>E</span>}
      </button>
    </div>
  )
}
