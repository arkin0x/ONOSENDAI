/**
 * WalkStick.tsx - WALK's and TERRAIN's stick for a phone's left thumb, in
 * place of the FORWARD, BACK and side keys (owner, 2026-11-28: "design a
 * great ux ui joystick to replace the directional buttons on the left side
 * ... Where you start touching is where the amount comes from ... joystick
 * is only on the left for planar movement; vertical movement belongs to
 * the buttons on the right").
 *
 * | Part | What it does |
 * |---|---|
 * | the zone (.walkstick) | an invisible box over the lower left of the scene, under every button (z 99): a finger landing in it takes the stick; a finger landing on a button, the LOOK ball or the scene elsewhere never does. With the menu open on a wide screen it starts 8px past the left panel and keeps to the scene between the panels (owner, 2026-11-29: "the move joystick doesnt work with the menu open") |
 * | the centre | where the finger lands (lib/walkStick.ts): it starts at no movement, wherever it lands |
 * | the ring and the knob | drawn where the finger landed (kept whole in the scene: on screen and clear of the menu's panels), fading in; the knob follows the finger, kept inside the ring; past the ring the ring trails the finger (followCentre), so pulling back reverses at once |
 * | the direction mark | an arc on the ring: the way the stick walks, snapped to the 8 directions the step WALK takes, or as pushed in fluid WALK; as bright as the push |
 * | let go | the ring fades out, the walk stops (store/walkHold.ts stickHold) |
 * | at rest (.walkstick-home, in the walk pad's box) | a faint ring where the walk pad stood, with MOVE in it: where to put a thumb. Hidden while the stick is held |
 * | a mouse or keys (hooks/useFingerInput.ts) | no zone; the home box prints W A S D instead, as every control prints its key |
 * | the newcomer view | veiled with the walk keys it replaced (pad.arrows): hidden, it takes no touch |
 * | haptics | none: the stick never vibrates (owner, 2026-11-28: "the haptics on the move controls are distracting") |
 *
 * Only one finger takes the stick; it keeps it wherever it slides until it
 * lifts (pointer capture), so a thumb walking off the zone keeps walking.
 * Every other finger is its own: JUMP, DOWN (GRAVITY), PLACE, SMASH, the
 * LOOK ball and the scene's look drag all work while the stick is held.
 * The ring moves by style writes, never a render, so a drag costs nothing.
 * Under reduced motion nothing fades (styles.css).
 */

import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { StickTracker, ringCentre, type StickBounds, type StickState } from '../lib/walkStick'
import { stickHold, stickRunsNow } from '../store/walkHold'
import { fluidOn } from '../store/fluidSwitch'
import { noCallout } from '../hooks/useRepeatable'

/** The knob's reach from the centre, CSS px: the push is 1 at this distance (a 112px ring, the walk pad's box). */
export const STICK_REACH = 48
/** The ring's drawn half-width, CSS px. */
const RING_HALF = 56
/** How far inside the screen's edges the ring is kept, CSS px. */
const RING_MARGIN = 4

/** The ring's chamfered outline (an octagon, flat sides square to the screen) in its 120-unit box. */
const OCTAGON = (() => {
  const r = 56
  const pts: string[] = []
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + 45 * k) * Math.PI) / 180
    pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`)
  }
  return pts.join(' ')
})()

/** The ring's drawing: chamfered outline, the 8 directions' notches, the dead zone's dot, and the direction arc (rotated by --stick-a). */
function Ring(): JSX.Element {
  const notch = (k: number): JSX.Element => {
    const a = (k * 45 * Math.PI) / 180
    const long = k % 2 === 0
    const r0 = long ? 41 : 44
    return <line key={k} className={long ? 'walkstick__notch is-axis' : 'walkstick__notch'} x1={r0 * Math.cos(a)} y1={r0 * Math.sin(a)} x2={49 * Math.cos(a)} y2={49 * Math.sin(a)} />
  }
  return (
    <svg className="walkstick__ring" viewBox="-60 -60 120 120" aria-hidden>
      <polygon className="walkstick__plate" points={OCTAGON} />
      <circle className="walkstick__track" r={49} />
      {Array.from({ length: 8 }, (_, k) => notch(k))}
      <circle className="walkstick__dead" r={STICK_REACH * 0.12 + 2} />
      <g className="walkstick__dir">
        <path d="M 46.6 -17 A 49.6 49.6 0 0 1 46.6 17" />
      </g>
    </svg>
  )
}

/** The knob: a small chamfered plate with a bright centre. */
function Knob(): JSX.Element {
  return (
    <svg className="walkstick__knobface" viewBox="-24 -24 48 48" aria-hidden>
      <polygon points="-9,-21 9,-21 21,-9 21,9 9,21 -9,21 -21,9 -21,-9" />
      <circle r={4} />
    </svg>
  )
}

/**
 * What stands in the walk pad's box: the faint ring at rest (fingers), or
 * W A S D (a mouse or keys). `held`: the stick is held, so the rest ring
 * steps back.
 */
export function WalkStickHome({ finger, held, terrain }: { finger: boolean; held: boolean; terrain: boolean }): JSX.Element {
  if (!finger) {
    return (
      <div className={`walkstick-home walkstick-home--keys${terrain ? ' is-terrain' : ''}`} aria-hidden>
        <span className="walkstick-home__caps">
          <span className="walkstick-home__cap walkstick-home__cap--w">W</span>
          <span className="walkstick-home__cap walkstick-home__cap--a">A</span>
          <span className="walkstick-home__cap walkstick-home__cap--s">S</span>
          <span className="walkstick-home__cap walkstick-home__cap--d">D</span>
        </span>
        <span className="walkstick-home__word">MOVE</span>
      </div>
    )
  }
  return (
    <div className={`walkstick-home${held ? ' is-held' : ''}${terrain ? ' is-terrain' : ''}`} aria-hidden>
      <Ring />
      <span className="walkstick-home__word">MOVE</span>
    </div>
  )
}

/**
 * Where the live ring may be drawn: the screen, from the zone's left edge
 * (past the left panel and its margin while the menu is open on a wide
 * screen: styles.css .walkstick) to the right panel's inner edge
 * (--hud-cover-r, hooks/useMenuInset.ts, 0 with the menu closed).
 */
export function sceneBounds(zone: { left: number }): StickBounds {
  if (typeof window === 'undefined') return { left: zone.left, right: Infinity, top: 0, bottom: Infinity }
  const coverR = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-cover-r')) || 0
  return { left: Math.max(0, zone.left), right: window.innerWidth - coverR, top: 0, bottom: window.innerHeight }
}

/**
 * The zone and the live ring. `onHeld` hears the stick taken and let go
 * (the rest ring steps back meanwhile).
 */
export function WalkStickZone({ terrain, onHeld, veil = '', onLand }: { terrain: boolean; onHeld: (held: boolean) => void; veil?: string; onLand?: () => boolean }): JSX.Element {
  const zone = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const tracker = useMemo(() => new StickTracker(() => STICK_REACH), [])
  // The zone's box, read once as the finger lands (the ring is placed from it on every move).
  const rect = useRef<DOMRect | null>(null)
  // The part of the screen the ring may be drawn in, read with the zone's box.
  const area = useRef<StickBounds | null>(null)
  // Whether the finger's pointer was captured; without it, its moves come from the window (below).
  const captured = useRef(false)

  const draw = (s: Readonly<StickState> | null): void => {
    const z = zone.current
    const b = base.current
    const k = knob.current
    if (!z || !b || !k) return
    if (!s) { b.classList.remove('is-on', 'is-run'); return }
    const box = rect.current ?? z.getBoundingClientRect()
    // The ring where the centre is, kept whole in the scene (on screen, and clear of the menu's panels); the knob from there.
    const { x: cx, y: cy } = ringCentre(s.origin, area.current ?? sceneBounds(box), RING_HALF + RING_MARGIN)
    b.style.transform = `translate(${cx - box.left - RING_HALF}px, ${cy - box.top - RING_HALF}px)`
    k.style.transform = `translate(${s.knob.dx}px, ${s.knob.dy}px)`
    // The direction arc: the 8-way step the step WALK takes, or the push itself in fluid WALK.
    const angle = s.dir ? (fluidOn() ? Math.atan2(-s.vec.fwd, s.vec.strafe) : -(s.sector ?? 0) * (Math.PI / 4)) : 0
    b.style.setProperty('--stick-a', `${angle}rad`)
    b.style.setProperty('--stick-m', `${s.dir ? 0.35 + 0.65 * s.vec.mag : 0}`)
    // Pushed into its edge: the run (store/walkHold.ts runHeld), and the ring's outline and arc go white to say so.
    b.classList.toggle('is-run', s.dir !== null && stickRunsNow())
    b.classList.add('is-on')
  }

  const release = (id: number | null): void => {
    if (id !== null ? !tracker.up(id) : !tracker.state) return
    tracker.clear()
    captured.current = false
    rect.current = null
    area.current = null
    if (zone.current) Object.assign(zone.current.style, { translate: '', height: '' })
    stickHold({ fwd: 0, strafe: 0, mag: 0 }, null)
    draw(null)
    onHeld(false)
  }

  /** The stick's finger moved to (x, y): true when it was the stick's. */
  const moveTo = (id: number, x: number, y: number): boolean => {
    const s = tracker.move(id, x, y)
    if (!s) return false
    stickHold(s.vec, s.dir)
    draw(s)
    return true
  }

  // Whatever takes the page away lets go: WALK ending unmounts this, a lost focus or a hidden page. The window also
  // hears the stick's finger lift (and, if its pointer could not be captured, move) wherever it is, so a lift off
  // the zone with no capture never leaves the stick held.
  useEffect(() => {
    const away = (): void => release(null)
    const hidden = (): void => { if (document.visibilityState !== 'visible') away() }
    const lifted = (e: PointerEvent): void => { if (tracker.state?.id === e.pointerId) release(e.pointerId) }
    const moved = (e: PointerEvent): void => { if (!captured.current && tracker.state?.id === e.pointerId) moveTo(e.pointerId, e.clientX, e.clientY) }
    // The phone turned: the zone is elsewhere, and the ring is drawn from it.
    const turned = (): void => {
      if (!tracker.state || !zone.current) return
      rect.current = zone.current.getBoundingClientRect()
      area.current = sceneBounds(rect.current)
      draw(tracker.state)
    }
    const opts = { capture: true, passive: true }
    window.addEventListener('resize', turned)
    window.addEventListener('blur', away)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pointerup', lifted, opts)
    window.addEventListener('pointercancel', lifted, opts)
    window.addEventListener('pointermove', moved, opts)
    return () => {
      window.removeEventListener('resize', turned)
      window.removeEventListener('blur', away)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pointerup', lifted, opts)
      window.removeEventListener('pointercancel', lifted, opts)
      window.removeEventListener('pointermove', moved, opts)
      away()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    // A mouse walks with WASD; only a finger or a pen takes the stick.
    if (e.pointerType === 'mouse') return
    // A finger that lands to do something else first (`onLand` true: MAIN's history comes back to the latest,
    // store/mainHistory.ts) is taken, and holds nothing.
    if (!tracker.state && onLand?.()) { e.preventDefault(); e.stopPropagation(); return }
    // A second finger while one holds the stick is not taken, and goes on as if the zone were not there.
    if (!tracker.down(e.pointerId, e.clientX, e.clientY)) return
    e.preventDefault()
    e.stopPropagation()
    rect.current = e.currentTarget.getBoundingClientRect()
    area.current = sceneBounds(rect.current)
    // The zone keeps its place while held, wherever the HUD takes the resting ring meanwhile: the live ring is drawn in it.
    const { translate, height } = getComputedStyle(e.currentTarget)
    Object.assign(e.currentTarget.style, { translate, height })
    try { e.currentTarget.setPointerCapture(e.pointerId); captured.current = true } catch { captured.current = false /* the window hears its moves and lift */ }
    draw(tracker.move(e.pointerId, e.clientX, e.clientY))
    onHeld(true)
  }
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (moveTo(e.pointerId, e.clientX, e.clientY)) e.preventDefault()
  }
  const onUp = (e: ReactPointerEvent<HTMLDivElement>): void => release(e.pointerId)

  return (
    <div
      ref={zone}
      className={`walkstick${terrain ? ' is-terrain' : ''}${veil}`}
      role="group"
      aria-label="Move: drag from where you touch"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
      {...noCallout}
    >
      <div ref={base} className="walkstick__base">
        <Ring />
        <div ref={knob} className="walkstick__knob"><Knob /></div>
      </div>
    </div>
  )
}
