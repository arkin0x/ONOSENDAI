/**
 * HoverPads.tsx - UNDERTOW's two thumb pads on a touch screen (owner, 2026-12-31: "maybe have a steering joy pad on the
 * left and throttle on the right, or maybe an acceleration throttle combo pad"). Only in UNDERTOW's seat, only under a
 * finger; every other seat keeps its throttle lever and ACCEL.
 *
 * | Pad | Where | What a thumb does |
 * |---|---|---|
 * | STEER | the left, where the throttle lever stands | lands anywhere on it and slides left or right: the steering, analog, as far as it slides (store/useShip.ts pushSide). Past 90% of the slide the airbrake on that side eases open (lib/ships/undertow/hover.ts) |
 * | DRIVE | the right, where ACCEL stood | lands anywhere and slides up: the speed asked, that share of the top; let go, it coasts; slides down: both airbrakes, the brake, the harder the further (lib/ships/undertow/pad.ts) |
 *
 * LOOK stays: the ball stands smaller beside DRIVE, inboard, over JUMP (styles.css .app:has(.hoverdrive)). The same
 * chamfered plates as the throttle lever, in UNDERTOW's violet; the brake in the airbrakes' amber. No hint text.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { pushSide, shipThumb } from '../store/useShip'
import { hoverPad, hoverPadLet, padShare } from '../lib/ships/undertow/pad'
// The seated craft's knobs (UNDERTOW's, APSIS's or NOCTURNE's: lib/ships/hover/profile.ts), read live.
import { HOVER as T } from '../lib/ships/hover/profile'
import { noCallout } from '../hooks/useRepeatable'
import { useCover } from '../hooks/useCover'

const plate = (w: number, h: number): string => `26,2 ${w - 26},2 ${w - 14},14 ${w - 14},${h - 14} ${w - 26},${h - 2} 26,${h - 2} 14,${h - 14} 14,14`

/** A thumb held on a pad: its pointer and where it landed. Lifted anywhere (or the window lost), it lets go. */
function useThumb(onMove: (dx: number, dy: number) => void, onLift: () => void): {
  down: (e: ReactPointerEvent<HTMLDivElement>) => void
  move: (e: ReactPointerEvent<HTMLDivElement>) => void
  held: boolean
} {
  const at = useRef<{ id: number; x: number; y: number } | null>(null)
  const [held, setHeld] = useState(false)
  const lift = useRef(onLift)
  lift.current = onLift
  useEffect(() => {
    const up = (e: PointerEvent): void => { if (at.current && at.current.id === e.pointerId) { at.current = null; setHeld(false); lift.current() } }
    const away = (): void => { if (at.current) { at.current = null; setHeld(false); lift.current() } }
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
  }, [])
  return {
    held,
    down: (e) => {
      if (at.current) return
      e.preventDefault(); e.stopPropagation()
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* the window hears the lift */ }
      at.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      setHeld(true)
      onMove(0, 0)
    },
    move: (e) => {
      const a = at.current
      if (!a || a.id !== e.pointerId) return
      onMove(e.clientX - a.x, e.clientY - a.y)
    },
  }
}

const SW = 150, SH = 104
/** The left pad: the steering. */
export function HoverSteerPad(): JSX.Element {
  const [steer, setSteer] = useState(0)
  const cover = useCover('left', true)
  useEffect(() => { hoverPad.on = true; return () => { hoverPad.on = false; hoverPadLet(); pushSide(0) } }, [])
  const t = useThumb(
    (dx) => { const s = padShare(dx, T.pads.steerPx); hoverPad.steer = s; hoverPad.steering = true; shipThumb.on = true; pushSide(s); setSteer(s) },
    () => { hoverPad.steer = 0; hoverPad.steering = false; shipThumb.on = hoverPad.driving; pushSide(0); setSteer(0) },
  )
  const mid = SW / 2, y = SH / 2 - 6, reach = mid - 34
  const hx = mid + steer * reach
  // The airbrake's point on each side (tune.ts airbrakeFrom): a short mark where it starts to open.
  const brakeAt = T.airbrakeFrom * reach
  return (
    <div ref={cover} className={`hoverpad hoversteer${t.held ? ' is-held' : ''}`} style={{ width: SW, height: SH }} role="slider" aria-orientation="horizontal" aria-label="Steer"
      aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(steer * 100)} {...noCallout} onPointerDown={t.down} onPointerMove={t.move}>
      <svg className="hoverpad__face" viewBox={`0 0 ${SW} ${SH}`} aria-hidden>
        <polygon className="hoverpad__plate" points={plate(SW, SH)} />
        <line className="hoverpad__track" x1={mid - reach} y1={y} x2={mid + reach} y2={y} />
        <line className="hoverpad__zero" x1={mid} y1={y - 9} x2={mid} y2={y + 9} />
        <line className="hoverpad__edge" x1={mid - brakeAt} y1={y - 5} x2={mid - brakeAt} y2={y + 5} />
        <line className="hoverpad__edge" x1={mid + brakeAt} y1={y - 5} x2={mid + brakeAt} y2={y + 5} />
        {steer !== 0 && <line className="hoverpad__fill" x1={mid} y1={y} x2={hx} y2={y} />}
        <g transform={`translate(${hx.toFixed(1)} ${y})`} className="hoverpad__handle">
          <polygon points="-10,-21 10,-21 10,-15 4,-15 4,15 10,15 10,21 -10,21 -10,15 -4,15 -4,-15 -10,-15" />
        </g>
      </svg>
      <span className="hoverpad__word" aria-hidden>STEER</span>
    </div>
  )
}

const DW = 122, DH = 236
/** The right pad: the drive up, the brake down. */
export function HoverDrivePad(): JSX.Element {
  const [drive, setDrive] = useState(0)
  const cover = useCover('right', true)
  useEffect(() => () => { hoverPad.drive = 0; hoverPad.driving = false }, [])
  const t = useThumb(
    (_dx, dy) => { const d = padShare(-dy, T.pads.drivePx); hoverPad.drive = d; hoverPad.driving = true; shipThumb.on = true; setDrive(d) },
    () => { hoverPad.drive = 0; hoverPad.driving = false; shipThumb.on = hoverPad.steering; setDrive(0) },
  )
  const mid = DW / 2, zero = DH * 0.62, upReach = zero - 30, downReach = DH - 34 - zero
  const hy = drive >= 0 ? zero - drive * upReach : zero - drive * downReach
  // The drive's wedge widening toward the top, filled to the thumb; the brake's bars under the line.
  const wedge = (to: number): string => { const w = (yy: number): number => 4 + ((zero - yy) / Math.max(1, upReach)) * 14; return `${mid - w(to)},${to} ${mid + w(to)},${to} ${mid + 4},${zero} ${mid - 4},${zero}` }
  return (
    <div ref={cover} className={`hoverpad hoverdrive${t.held ? ' is-held' : ''}${drive < 0 ? ' is-brake' : ''}`} style={{ width: DW, height: DH }} role="slider" aria-orientation="vertical" aria-label="Drive and brake"
      aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(drive * 100)} {...noCallout} onPointerDown={t.down} onPointerMove={t.move}>
      <svg className="hoverpad__face" viewBox={`0 0 ${DW} ${DH}`} aria-hidden>
        <polygon className="hoverpad__plate" points={plate(DW, DH)} />
        <polygon className="hoverpad__wedge" points={wedge(zero - upReach)} />
        {drive > 0 && <polygon className="hoverpad__wedge is-lit" points={wedge(hy)} />}
        <line className="hoverpad__zero" x1={mid - 14} y1={zero} x2={mid + 14} y2={zero} />
        {[0.34, 0.67, 1].map((k) => <line key={k} className={`hoverpad__brake${drive < 0 && -drive >= k - 0.2 ? ' is-lit' : ''}`} x1={mid - 8 - 6 * k} y1={zero + k * downReach} x2={mid + 8 + 6 * k} y2={zero + k * downReach} />)}
        <g transform={`translate(${mid} ${hy.toFixed(1)})`} className="hoverpad__handle">
          <polygon points="-21,-10 21,-10 27,-4 27,4 21,10 -21,10 -27,4 -27,-4" />
          <line x1={-10} y1={0} x2={10} y2={0} />
        </g>
      </svg>
      <span className="hoverpad__word" aria-hidden>DRIVE</span>
    </div>
  )
}
