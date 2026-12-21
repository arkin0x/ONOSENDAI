/**
 * ShipThrottle.tsx - a ship's throttle, where WALK's MOVE stick stands while
 * you sit in one (owner, 2026-12-21: "the ship exposes a new throttle UI,
 * which replaces the traditional move joypad ... stationary, 5, 10, 25 and
 * then if you push the throttle all the way forward, that will engage
 * afterburners").
 *
 * | Part | What it does |
 * |---|---|
 * | the lever | a chamfered plate with a notch a step (stationary at the foot, the kind's steps above it) and the afterburner's cell at the top; the handle stands on the step you are on |
 * | a thumb (lib/ships/throttleDrag.ts) | lands anywhere on the lever and drags: a notch up or down a step, past the top for the afterburner while held, sideways for the side thrusters. One thumb flies it; the other looks, and has JUMP and DOWN for the vertical thrusters, as in WALK |
 * | a mouse or keys | no dragging: the keys are printed on it instead, W and S a step, SHIFT the afterburner, A and D the side thrusters, X all stop (hooks/useKeyboard.ts walkKeyDown) |
 *
 * It stands on the walk pad's box, the same width, rising above it; nothing
 * else moves when you sit down or get out.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { DETENT_PX, ThrottleDrag, type ThrottleAsk } from '../lib/ships/throttleDrag'
import { allStop, holdBurn, holdReverse, pushSide, setThrottle, useShip } from '../store/useShip'
import { noCallout } from '../hooks/useRepeatable'

const W = 122
/** The afterburner's cell, then the top step: y of each centre in the lever's box. */
const BURN_Y = 24
const TOP_Y = 58
/** The handle's sideways travel at a full side push, CSS px. */
const SIDE_PX = 20

/** The lever's height for a kind with `n` steps (stationary included). */
const heightFor = (n: number): number => TOP_Y + (n - 1) * DETENT_PX + 40
const stepY = (step: number, n: number): number => TOP_Y + (n - 1 - step) * DETENT_PX

export function ShipThrottle({ finger, terrain }: { finger: boolean; terrain: boolean }): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  const step = useShip((s) => s.step)
  const burn = useShip((s) => s.burn)
  const reverse = useShip((s) => s.reverse)
  const [side, setSide] = useState(0)
  const drag = useRef<{ id: number; x: number; y: number; d: ThrottleDrag; last: ThrottleAsk } | null>(null)

  const lift = (id: number | null): void => {
    const g = drag.current
    if (!g || (id !== null && g.id !== id)) return
    drag.current = null
    const stay = g.d.end(g.last)
    holdBurn(false)
    holdReverse(false)
    pushSide(0)
    setSide(0)
    // Not seated any more (the ship was left mid drag): nothing to set.
    if (useShip.getState().seated) setThrottle(stay)
  }

  // A finger that lifts anywhere, a lost focus or a hidden page lets go, as the MOVE stick does.
  useEffect(() => {
    const up = (e: PointerEvent): void => lift(e.pointerId)
    const away = (): void => lift(null)
    const opts = { capture: true, passive: true }
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', up, opts)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('pointerup', up, opts)
      window.removeEventListener('pointercancel', up, opts)
      window.removeEventListener('blur', away)
      away()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!kind) return null
  const n = kind.steps.length
  const H = heightFor(n)

  const down = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (drag.current || e.pointerType === 'mouse') return
    e.preventDefault(); e.stopPropagation()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* the window hears the lift */ }
    const d = new ThrottleDrag(useShip.getState().step, n - 1, performance.now())
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, d, last: { step: useShip.getState().step, burn: false, reverse: false, side: 0 } }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    const ask = g.d.move(e.clientX - g.x, e.clientY - g.y, performance.now())
    g.last = ask
    if (ask.burn) { if (useShip.getState().step !== ask.step) setThrottle(ask.step); holdBurn(true) }
    else if (ask.reverse) holdReverse(true)
    else setThrottle(ask.step)
    pushSide(ask.side)
    setSide(ask.side)
  }

  const y = burn ? BURN_Y : reverse ? stepY(0, n) + 16 : stepY(step, n)
  const cls = `ship-throttle${finger ? '' : ' ship-throttle--keys'}${terrain ? ' is-terrain' : ''}${burn ? ' is-burn' : ''}${reverse ? ' is-reverse' : ''}`
  return (
    <div
      className={cls} style={{ height: H }} role="slider" aria-orientation="vertical" aria-label="Throttle"
      aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={step} aria-valuetext={burn ? 'Afterburner' : reverse ? 'Back' : step === 0 ? 'Stopped' : `Step ${step}`}
      data-step={step} data-burn={burn ? '1' : undefined}
      {...noCallout} onPointerDown={down} onPointerMove={move} onDoubleClick={() => allStop()}
    >
      <svg className="ship-throttle__face" viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <polygon className="ship-throttle__plate" points={`26,2 ${W - 26},2 ${W - 14},14 ${W - 14},${H - 14} ${W - 26},${H - 2} 26,${H - 2} 14,${H - 14} 14,14`} />
        {/* The afterburner's cell: two chevrons, lit while it burns. */}
        <g className="ship-throttle__burn">
          <path d={`M ${W / 2 - 13} ${BURN_Y + 3} L ${W / 2} ${BURN_Y - 7} L ${W / 2 + 13} ${BURN_Y + 3}`} />
          <path d={`M ${W / 2 - 13} ${BURN_Y + 11} L ${W / 2} ${BURN_Y + 1} L ${W / 2 + 13} ${BURN_Y + 11}`} />
        </g>
        <line className="ship-throttle__track" x1={W / 2} y1={TOP_Y - 12} x2={W / 2} y2={stepY(0, n) + 8} />
        {kind.steps.map((_, s) => {
          // A notch a step, wider the faster, lit up to the step you are on.
          const half = s === 0 ? 7 : 9 + s * 5
          return <line key={s} className={`ship-throttle__notch${s <= step && s > 0 && !reverse ? ' is-lit' : ''}${s === 0 ? ' is-zero' : ''}`} x1={W / 2 - half} y1={stepY(s, n)} x2={W / 2 + half} y2={stepY(s, n)} />
        })}
      </svg>
      <div className="ship-throttle__handle" style={{ transform: `translate(${side * SIDE_PX}px, ${y - 11}px)` }} aria-hidden>
        <svg viewBox="-28 -11 56 22"><polygon points="-21,-10 21,-10 27,-4 27,4 21,10 -21,10 -27,4 -27,-4" /><line x1={-10} y1={0} x2={10} y2={0} /></svg>
      </div>
      {!finger && (
        <>
          <span className="ship-throttle__cap ship-throttle__cap--shift" style={{ top: BURN_Y - 9 }} aria-hidden>SHIFT</span>
          <span className="ship-throttle__cap ship-throttle__cap--w" style={{ top: stepY(n - 1, n) - 9 }} aria-hidden>W</span>
          <span className="ship-throttle__cap ship-throttle__cap--s" style={{ top: stepY(1, n) - 9 }} aria-hidden>S</span>
          <span className="ship-throttle__cap ship-throttle__cap--x" style={{ top: stepY(0, n) - 9 }} aria-hidden>X</span>
          <span className="ship-throttle__cap ship-throttle__cap--a" style={{ top: stepY(2, n) - 9 }} aria-hidden>A</span>
          <span className="ship-throttle__cap ship-throttle__cap--d" style={{ top: stepY(2, n) - 9 }} aria-hidden>D</span>
        </>
      )}
      <span className="ship-throttle__word" aria-hidden>THROTTLE</span>
    </div>
  )
}
