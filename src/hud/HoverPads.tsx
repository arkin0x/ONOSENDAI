/**
 * HoverPads.tsx - UNDERTOW's thumb pads (owner, 2026-12-31: "maybe have a steering joy pad on the left and throttle on
 * the right, or maybe an acceleration throttle combo pad"). Only in UNDERTOW's seat; every other seat keeps its throttle
 * lever and ACCEL. On every device (owner, 2027-01-01: "the mobile interface is great and worth showing on desktop even
 * if it's kinda 'read only'"; "even though I have a touch screen laptop I can't use the touch screen controls"): a
 * finger, a pen or a mouse works them anywhere, and with the keys they move as the keys do, STEER's handle with A and D
 * as the held key winds up, DRIVE's all the way up while W is held, down while S is. With a mouse and keys each pad
 * prints its keys at its ends (A and D, Q and E on STEER; W and S on DRIVE); under a finger it prints none.
 *
 * | Pad | Where | What a thumb does |
 * |---|---|---|
 * | STEER | the left, where the throttle lever stands | lands anywhere on it and slides left or right: the steering, analog, as far as it slides (store/useShip.ts pushSide). Past 90% of the slide the airbrake on that side eases open (lib/ships/undertow/hover.ts) |
 * | DRIVE | the right, where ACCEL stood | lands anywhere and slides up: the speed asked, that share of the top; let go, it coasts; slides down: both airbrakes, the brake, the harder the further (lib/ships/undertow/pad.ts) |
 *
 * | LOOK | inboard of DRIVE, its foot on DRIVE's foot | a drag turns the head, never the craft (lib/ships/rideLook.ts) |
 *
 * One cluster on the right, LOOK and DRIVE, the same chamfered violet plates, the same gap between them (owner,
 * 2027-01-01: "look sphere and jump button are in awkward places. they look like accidents"; "look sphere should be
 * styled with the ship"). No JUMP in a hovercraft (lib/ships/undertow/tune.ts jump). The brake in the airbrakes' amber.
 * No hint text.
 */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { pushSide, shipThumb } from '../store/useShip'
import { hoverDrive, hoverPad, hoverPadLet, padDriveMove, padShare } from '../lib/ships/undertow/pad'
import { shipFlight } from '../lib/ships/flight'
import { sphereRadPerPx } from '../lib/walkLook'
import { rideLookBy, rideLookLet } from '../lib/ships/rideLook'
import { Key } from '../terrain/TerrainKey'
import { OrbitSphere } from './ui/OrbitSphere'
import { heightIn, hoverExtra } from '../lib/ships/hover/technique'
// The seated craft's knobs (UNDERTOW's, APSIS's or NOCTURNE's: lib/ships/hover/profile.ts), read live.
import { HOVER as T } from '../lib/ships/hover/profile'
import { noCallout } from '../hooks/useRepeatable'
import { AUTO_AIRBRAKE_CAP, toggleAutoAirbrake, useAutoAirbrake } from '../store/autoAirbrake'
import { useFingerInput } from '../hooks/useFingerInput'
import { useCover } from '../hooks/useCover'

const plate = (w: number, h: number): string => `26,2 ${w - 26},2 ${w - 14},14 ${w - 14},${h - 14} ${w - 26},${h - 2} 26,${h - 2} 14,${h - 14} 14,14`
/** A plate filling its box to 2 px of every edge (LOOK), chamfered as the others are. */
const platePx = (w: number, h: number): string => `14,2 ${w - 14},2 ${w - 2},14 ${w - 2},${h - 14} ${w - 14},${h - 2} 14,${h - 2} 2,${h - 14} 2,14`

/** A value read every frame while `on` (the keys' steer, the throttle set), as state only when it moves. */
function useFrameValue(read: () => number, on: boolean): number {
  const [v, setV] = useState(0)
  const r = useRef(read)
  r.current = read
  useEffect(() => {
    if (!on) { setV(0); return }
    let id = 0, was = NaN
    const tick = (): void => {
      const x = Math.round(r.current() * 200) / 200
      if (x !== was) { was = x; setV(x) }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [on])
  return v
}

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

/**
 * What a racer's seat gives its pads (owner, 2027-01-01: "adopt the undertow steer/throttle controls for all racers"):
 * whether fingers drive the page, and the craft's own color for the plates (an "r, g, b" string; UNDERTOW's violet when
 * not given, styles.css .hoverpad --stick-rgb).
 */
export interface RacerPadProps { finger?: boolean; rgb?: string }
const tone = (rgb: string | undefined): CSSProperties | undefined => (rgb ? ({ '--stick-rgb': rgb } as CSSProperties) : undefined)

const SW = 150, SH = 104
/** APSIS's STEER, a pad of two ways: taller, the float up and down it (FLOAT HEIGHT). */
const FH = 170
/** A thumb's slide up or down STEER for the float's whole way, CSS px, past `FLOAT_DEAD` px (a steer's own wobble). */
const FLOAT_PX = 90, FLOAT_DEAD = 8

/**
 * The left pad: the steering. `finger`: fingers drive the page now (hooks/useFingerInput.ts), so the pads are the
 * controls (hoverPad.on: the drive pad asks the speed); else the keys are, and the pads show what they do.
 * On a craft with FLOAT HEIGHT (APSIS) it is a pad of two ways (owner, 2027-01-01: "the float controls need to modify
 * the steering UI: drag it up or down to change the float in real time"): left and right steer, up and down set the float
 * from where it was when the thumb landed, as the thumb slides; the handle stands at the float on a ladder each side.
 */
export function HoverSteerPad({ finger = true, rgb }: RacerPadProps): JSX.Element {
  const [thumb, setSteer] = useState(0)
  const cover = useCover('left', true)
  const floats = !!T.height
  const from = useRef(0)
  useEffect(() => { hoverPad.on = finger }, [finger])
  useEffect(() => () => { hoverPad.on = false; hoverPadLet(); pushSide(0); heightIn.to = null }, [])
  const t = useThumb(
    (dx, dy) => {
      const s = padShare(dx, T.pads.steerPx); hoverPad.steer = s; hoverPad.steering = true; shipThumb.on = true; pushSide(s); setSteer(s)
      // Pushed on past full lock: AUTO AIRBRAKE's extra (tune.ts autoAirbrake overPx).
      hoverPad.over = Math.max(0, Math.min(1, (Math.abs(dx) - T.pads.steerPx) / Math.max(1, T.autoAirbrake.overPx)))
      if (floats) {
        if (dx === 0 && dy === 0) from.current = hoverExtra.height
        const up = -dy, past = Math.max(0, Math.abs(up) - FLOAT_DEAD) * Math.sign(up)
        heightIn.to = Math.max(0, Math.min(1, from.current + past / FLOAT_PX))
      }
    },
    () => { hoverPad.steer = 0; hoverPad.steering = false; hoverPad.over = 0; shipThumb.on = hoverPad.driving; pushSide(0); setSteer(0); heightIn.to = null },
  )
  // Held, the thumb's slide; else the steer as it is (A and D winding up, or nothing).
  const keyed = useFrameValue(() => shipFlight.strafe, !t.held)
  const steer = t.held ? thumb : Math.max(-1, Math.min(1, keyed))
  // The float as it is (the thumb's, or Space and C's), 0 lowest to 1 highest.
  const level = useFrameValue(() => hoverExtra.height, floats)
  const H = floats ? FH : SH
  const mid = SW / 2, reach = mid - 34
  // The float's way down the pad: the handle's line from the low mark to the high one.
  const hiY = 46, loY = H - 66
  const y = floats ? loY + (hiY - loY) * Math.max(0, Math.min(1, level)) : SH / 2 - 6
  const hx = mid + steer * reach
  // The airbrake's point on each side: full lock, where AUTO AIRBRAKE starts to open it when held (tune.ts autoAirbrake).
  const brakeAt = reach
  const RUNGS = 6
  const ladder = (x: number): JSX.Element[] => Array.from({ length: RUNGS }, (_, i) => {
    const k = i / (RUNGS - 1), yy = loY + (hiY - loY) * k
    return <line key={i} className={`hoversteer__rung${level >= k - 0.02 ? ' is-lit' : ''}`} x1={x - 3 - 2 * k} y1={yy} x2={x + 3 + 2 * k} y2={yy} />
  })
  return (
    <div ref={cover} className={`hoverpad hoversteer${floats ? ' hoversteer--float' : ''}${t.held ? ' is-held' : ''}`} style={{ width: SW, height: H, ...tone(rgb) }} role="slider" aria-orientation="horizontal" aria-label={floats ? 'Steer, and the float up and down' : 'Steer'}
      aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(steer * 100)} {...(floats ? { 'aria-valuetext': `steer ${Math.round(steer * 100)}, float ${Math.round(level * 100)}%` } : {})} {...noCallout} onPointerDown={t.down} onPointerMove={t.move}>
      <svg className="hoverpad__face" viewBox={`0 0 ${SW} ${H}`} aria-hidden>
        <polygon className="hoverpad__plate" points={plate(SW, H)} />
        {floats && <>
          <line className="hoverpad__track hoversteer__float" x1={mid} y1={hiY} x2={mid} y2={loY} />
          <g className="hoversteer__ladder">{ladder(24)}{ladder(SW - 24)}</g>
        </>}
        <line className="hoverpad__track" x1={mid - reach} y1={y} x2={mid + reach} y2={y} />
        <line className="hoverpad__zero" x1={mid} y1={y - 9} x2={mid} y2={y + 9} />
        <line className="hoverpad__edge" x1={mid - brakeAt} y1={y - 5} x2={mid - brakeAt} y2={y + 5} />
        <line className="hoverpad__edge" x1={mid + brakeAt} y1={y - 5} x2={mid + brakeAt} y2={y + 5} />
        {steer !== 0 && <line className="hoverpad__fill" x1={mid} y1={y} x2={hx} y2={y} />}
        <g transform={`translate(${hx.toFixed(1)} ${y.toFixed(1)})`} className="hoverpad__handle">
          <polygon points="-10,-21 10,-21 10,-15 4,-15 4,15 10,15 10,21 -10,21 -10,15 -4,15 -4,-15 -10,-15" />
        </g>
      </svg>
      <span className="hoverpad__word" aria-hidden>STEER</span>
      {!finger && <span className={`hoverpad__caps hoverpad__caps--steer${floats ? ' hoverpad__caps--float' : ''}`} aria-hidden>
        <span className="hoverpad__cap hoverpad__cap--l"><Key>Q</Key><Key>A</Key></span><span className="hoverpad__cap hoverpad__cap--r"><Key>D</Key><Key>E</Key></span>
        {floats && <><span className="hoverpad__cap hoverpad__cap--top"><Key>SPACE</Key></span><span className="hoverpad__cap hoverpad__cap--bottom"><Key>C</Key></span></>}
      </span>}
    </div>
  )
}

const DW = 122, DH = 236
/**
 * The right pad: the drive up, the brake down, and THE TOP DETENT over full (lib/ships/undertow/pad.ts hoverLock): pushed
 * on past full the handle drops into it and the drive stays at full with the thumb gone; a slide down lets it go.
 */
export function HoverDrivePad({ finger = true, rgb }: RacerPadProps): JSX.Element {
  const [thumb, setDrive] = useState(0)
  const cover = useCover('right', true)
  useEffect(() => () => { hoverPad.drive = 0; hoverPad.driving = false }, [])
  const t = useThumb(
    (_dx, dy) => { const d = padDriveMove(-dy); shipThumb.on = true; setDrive(d) },
    () => { hoverPad.drive = 0; hoverPad.driving = false; shipThumb.on = hoverPad.steering; setDrive(0) },
  )
  const locked = useFrameValue(() => (hoverPad.locked ? 1 : 0), true) === 1
  // Held, the thumb's slide; with the keys, the drive they ask (W all the way up, S all the way down, let go 0); locked,
  // full, the handle in the detent.
  const keyed = useFrameValue(hoverDrive, !t.held && !finger)
  const drive = t.held ? (locked && thumb >= 0 ? 1 : thumb) : locked ? 1 : finger ? 0 : keyed
  const mid = DW / 2, zero = DH * 0.62, upReach = zero - 46, downReach = DH - 34 - zero, detentY = 24
  const hy = locked && drive >= 1 ? detentY : drive >= 0 ? zero - drive * upReach : zero - drive * downReach
  // The drive's wedge widening toward the top, filled to the thumb; the brake's bars under the line.
  const wedge = (to: number): string => { const w = (yy: number): number => 4 + ((zero - yy) / Math.max(1, upReach)) * 14; return `${mid - w(to)},${to} ${mid + w(to)},${to} ${mid + 4},${zero} ${mid - 4},${zero}` }
  return (
    <div ref={cover} className={`hoverpad hoverdrive${t.held ? ' is-held' : ''}${drive < 0 ? ' is-brake' : ''}${locked ? ' is-locked' : ''}`} style={{ width: DW, height: DH, ...tone(rgb) }} role="slider" aria-orientation="vertical" aria-label="Drive and brake"
      aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(drive * 100)} aria-valuetext={locked ? 'locked at full' : undefined} {...noCallout} onPointerDown={t.down} onPointerMove={t.move}>
      <svg className="hoverpad__face" viewBox={`0 0 ${DW} ${DH}`} aria-hidden>
        <polygon className="hoverpad__plate" points={plate(DW, DH)} />
        <polygon className="hoverpad__wedge" points={wedge(zero - upReach)} />
        {drive > 0 && <polygon className="hoverpad__wedge is-lit" points={wedge(hy)} />}
        <line className="hoverpad__zero" x1={mid - 14} y1={zero} x2={mid + 14} y2={zero} />
        {/* The top detent: a notch over full, its jaws either side of where the handle sits locked. */}
        <polyline className="hoverpad__detent" points={`${mid - 38},${detentY - 11} ${mid - 33},${detentY - 11} ${mid - 33},${detentY + 11} ${mid - 38},${detentY + 11}`} />
        <polyline className="hoverpad__detent" points={`${mid + 38},${detentY - 11} ${mid + 33},${detentY - 11} ${mid + 33},${detentY + 11} ${mid + 38},${detentY + 11}`} />
        <line className="hoverpad__detent" x1={mid - 12} y1={zero - upReach - 8} x2={mid + 12} y2={zero - upReach - 8} />
        {[0.34, 0.67, 1].map((k) => <line key={k} className={`hoverpad__brake${drive < 0 && -drive >= k - 0.2 ? ' is-lit' : ''}`} x1={mid - 8 - 6 * k} y1={zero + k * downReach} x2={mid + 8 + 6 * k} y2={zero + k * downReach} />)}
        <g transform={`translate(${mid} ${hy.toFixed(1)})`} className="hoverpad__handle">
          <polygon points="-21,-10 21,-10 27,-4 27,4 21,10 -21,10 -27,4 -27,-4" />
          <line x1={-10} y1={0} x2={10} y2={0} />
        </g>
      </svg>
      <span className="hoverpad__word" aria-hidden>DRIVE</span>
      {/* W or SHIFT drives (held at full a moment, it locks in the detent); S brakes and lets the lock go. */}
      {!finger && <span className="hoverpad__caps hoverpad__caps--drive" aria-hidden><span className="hoverpad__cap hoverpad__cap--top"><Key>W</Key><Key>SHIFT</Key></span><span className="hoverpad__cap hoverpad__cap--bottom"><Key>S</Key></span></span>}
    </div>
  )
}

/**
 * LOOK in the seat, one of the cluster's plates (owner, 2027-01-01: "look sphere should be styled with the ship"): the
 * workshop's orbit ball drawn in UNDERTOW's violet inside a chamfered plate, the same family as STEER and DRIVE. A drag
 * anywhere on the plate turns the head round the craft, never the craft (lib/ships/rideLook.ts), as the ball did
 * (hud/WalkLookSphere.tsx rideTurn).
 */
/**
 * AUTO AIRBRAKE, the racer's cockpit switch (store/autoAirbrake.ts; owner, 2027-01-02): a chamfered plate in the
 * cluster over LOOK, lit in the craft's color when on. On by default on a touch screen, off on a desktop, kept per
 * device. Off, the airbrakes open only by hand (Q and E, printed on STEER).
 */
function AutoAirbrakeSwitch(): JSX.Element {
  const on = useAutoAirbrake()
  // Its key printed with a keyboard and mouse (H: store/autoAirbrake.ts), as the pads print theirs; under a finger none.
  const finger = useFingerInput()
  return (
    <button type="button" className={`hoverpad autobrake${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label="Auto airbrake"
      aria-keyshortcuts={finger ? undefined : AUTO_AIRBRAKE_CAP}
      /* Never keeps the focus (a focused button takes Space and Enter: APSIS's float up would switch it instead). */
      onClick={(e) => { toggleAutoAirbrake(); e.currentTarget.blur() }} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <svg className="hoverpad__face" viewBox="0 0 104 36" preserveAspectRatio="none" aria-hidden>
        <polygon className="hoverpad__plate autobrake__plate" points="8,1.5 96,1.5 102.5,8 102.5,28 96,34.5 8,34.5 1.5,28 1.5,8" />
      </svg>
      <span className="autobrake__lamp" aria-hidden />
      <span className="autobrake__word">AUTO<br />AIRBRAKE</span>
      <span className="autobrake__state" aria-hidden>{on ? 'ON' : 'OFF'}</span>
      {!finger && <span className="hoverpad__cap autobrake__cap" aria-hidden><Key>{AUTO_AIRBRAKE_CAP}</Key></span>}
    </button>
  )
}

/**
 * A racer's own control in the cluster's middle, standing over LOOK: keyed by the seat's kind (shipDef.ts), one line
 * each; a kind with none has nothing there. It takes the seat's colours as the pads do. None now: APSIS's float moved
 * onto STEER (owner, 2027-01-01: "the current arrangement is impossible because you need to hold the throttle").
 */
export const RACER_MIDDLE: Partial<Record<string, () => JSX.Element>> = { undertow: AutoAirbrakeSwitch, apsis: AutoAirbrakeSwitch, nocturne: AutoAirbrakeSwitch }

/** The seat's middle control, if its kind has one (RACER_MIDDLE), in the cluster's slot over LOOK. */
export function RacerMiddle({ kind, rgb }: { kind: string | null; rgb?: string }): JSX.Element | null {
  const Middle = kind ? RACER_MIDDLE[kind] : undefined
  if (!Middle) return null
  return <div className="racer-middle" style={tone(rgb)}><Middle /></div>
}

export function HoverLook({ rgb }: Pick<RacerPadProps, 'rgb'> = {}): JSX.Element {
  const [held, setHeld] = useState(false)
  const turn = (dx: number, dy: number, size: number): void => {
    if (!held) setHeld(true)
    const k = sphereRadPerPx(size)
    rideLookBy(dx * k, -dy * k)
  }
  const end = (): void => { setHeld(false); rideLookLet() }
  const L = 100, c = L / 2, r = 27, cy = c - 7
  return (
    <span className="hoverlook-slot" style={tone(rgb)}>
    <OrbitSphere className={`hoverpad hoverlook${held ? ' is-held' : ''}`} onTurn={turn} onEnd={end} label="LOOK" title="" ariaLabel="Look around. Drag to turn your view.">
      <svg className="hoverpad__face" viewBox={`0 0 ${L} ${L}`} aria-hidden>
        <polygon className="hoverpad__plate" points={platePx(L, L)} />
        <circle className="hoverlook__globe" cx={c} cy={cy} r={r} />
        <ellipse className="hoverlook__line" cx={c} cy={cy} rx={r} ry={r * 0.34} />
        <ellipse className="hoverlook__line" cx={c} cy={cy} rx={r * 0.4} ry={r} />
        <circle className="hoverlook__rim" cx={c} cy={cy} r={r} />
      </svg>
      <span className="hoverpad__word" aria-hidden>LOOK</span>
    </OrbitSphere>
    </span>
  )
}
