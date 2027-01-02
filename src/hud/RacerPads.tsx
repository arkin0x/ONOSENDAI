/**
 * RacerPads.tsx - the racers' shared thumb controls (owner, 2027-01-01: "adopt the undertow steer/throttle controls for
 * all racers and the Cyber Hornet"): STEER on the left, the craft's own speed control on the right with LOOK inboard of
 * it, in the craft's own colors. A kind has them when its ShipKind says `racerPads` (lib/ships/shipDef.ts); every other
 * seat keeps its throttle lever and ACCEL.
 *
 * On every device (owner, 2027-01-01: "the mobile interface is great and worth showing on desktop even if it's kinda
 * 'read only'"; "even though I have a touch screen laptop I can't use the touch screen controls"): a finger, a pen or a
 * mouse works them, and with the keys they move as the keys do, STEER's handle with A and D as the held key winds up.
 * With a mouse and keys each pad prints its keys at its ends; under a finger it prints none.
 *
 * | Pad | Where | What a thumb does |
 * |---|---|---|
 * | STEER | the left, where the throttle lever stood | lands anywhere on it and slides left or right: the steering, analog, on the kind's own thumb curve (lib/ships/ground/ride.ts steer.thumb; store/useShip.ts pushSide) |
 * | the speed | the right | the craft's own: the Cyber Hornet's staged throttle lever (hud/ShipThrottle.tsx, smooth to the first stage, then a detent a stage) |
 * | LOOK | inboard of the speed control, its foot on its foot | a drag turns the head round the craft, never the craft (lib/ships/rideLook.ts) |
 * | a middle control | over LOOK | a craft's own, when it has one (RACER_MIDDLE) |
 *
 * JUMP, where a craft has it, stands under the speed control (TouchControls' walkside). No ACCEL button: the speed
 * control is it. No hint text.
 *
 * Each pad is in a generic slot of a vehicle's HUD (styles.css .app--vehicle, one spacing system for every vehicle):
 * vslot-steer, vslot-lever (the speed control), vslot-under (what stands under it: the Hornet's JUMP), vslot-look,
 * vslot-middle; its drawn plate is vslot-plate, which the slot's edge lines are measured to. Another vehicle's pads take
 * the same classes and snap to the same margins and gaps.
 */

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { pushSide, shipThumb, useShip } from '../store/useShip'
import { shipFlight } from '../lib/ships/flight'
import { curvedSide, thumbCurve, type SideCurve } from '../lib/ships/throttleDrag'
import { sphereRadPerPx } from '../lib/walkLook'
import { rideLookBy, rideLookLet } from '../lib/ships/rideLook'
import { Key } from '../terrain/TerrainKey'
import { OrbitSphere } from './ui/OrbitSphere'
import { noCallout } from '../hooks/useRepeatable'
import { useCover } from '../hooks/useCover'

/** A chamfered plate inset 14 px at the sides (STEER), as the throttle lever's. */
const plate = (w: number, h: number): string => `26,2 ${w - 26},2 ${w - 14},14 ${w - 14},${h - 14} ${w - 26},${h - 2} 26,${h - 2} 14,${h - 14} 14,14`
/** A plate filling its box to 2 px of every edge (LOOK), chamfered as the others are. */
const platePx = (w: number, h: number): string => `14,2 ${w - 14},2 ${w - 2},14 ${w - 2},${h - 14} ${w - 14},${h - 2} 14,${h - 2} 2,${h - 14} 2,14`

/** The craft's own color on its pads ("r, g, b"), as a CSS custom property; none keeps the pads' own. */
export const racerTone = (rgb: string | undefined): CSSProperties | undefined => (rgb ? ({ '--racer-rgb': rgb } as CSSProperties) : undefined)

/** A value read every frame while `on` (the keys' steer), as state only when it moves. */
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

/** STEER's curve when a kind gives none: 2 px against jitter, full lock at 60 px, straight between. */
export const STEER_CURVE: SideCurve = { take: 0, dead: 2, full: 60, power: 1 }

/**
 * The steer a thumb asks, -1 to 1, `dx` px from where it landed on STEER, on the kind's own thumb curve: the pad is
 * nothing but the steering, so the drag holds from the landing (no `take`), the rest of the curve as the kind has it.
 */
export function steerShare(dx: number, curve: SideCurve | undefined): number {
  return curvedSide(dx, curve ?? STEER_CURVE)
}

/** What a racer's seat gives its pads: whether fingers drive the page (hooks/useFingerInput.ts), and its color. */
export interface RacerPadProps { finger?: boolean; rgb?: string }

const SW = 150, SH = 104
/**
 * STEER as wide as the lever's box (hud/ShipThrottle.tsx W) on an upright phone, the lever's mirror there, the speed and
 * VIEW/GO between them at the bottom: the thumb's slide is the same (STEER_CURVE), only the drawn travel is shorter.
 */
export const SW_NARROW = 122
/**
 * Upright and under this window width (a phone, not a tablet) STEER is drawn narrow, px: one width for every upright
 * phone, never one at 390 and another at 412 (design review, 2027-01-02).
 */
export const NARROW_UNDER = 600
const narrowNow = (): boolean => typeof window !== 'undefined' && window.innerWidth < NARROW_UNDER && window.innerHeight > window.innerWidth
export function useNarrow(): boolean {
  return useSyncExternalStore((on) => { window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, narrowNow, () => false)
}
/** The left pad: the steering, analog. With the keys (A and D) its handle shows the steer as it winds up. */
export function RacerSteerPad({ finger = true, rgb }: RacerPadProps): JSX.Element {
  const [thumb, setSteer] = useState(0)
  const cover = useCover('left', true, { guard: true })
  const curve = useShip((s) => s.seated?.ground?.steer.thumb)
  useEffect(() => () => { pushSide(0); shipThumb.on = false }, [])
  const t = useThumb(
    (dx) => { const s = steerShare(dx, thumbCurve(curve)); shipThumb.on = true; pushSide(s); setSteer(s) },
    () => { shipThumb.on = false; pushSide(0); setSteer(0) },
  )
  // Held, the thumb's slide; else the steer as it is (A and D winding up, or nothing).
  const keyed = useFrameValue(() => shipFlight.strafe, !t.held)
  const steer = t.held ? thumb : Math.max(-1, Math.min(1, keyed))
  const sw = useNarrow() ? SW_NARROW : SW
  const mid = sw / 2, y = SH / 2 - 6, reach = mid - 34
  const hx = mid + steer * reach
  return (
    <div ref={cover} className={`racerpad racersteer vslot-steer${t.held ? ' is-held' : ''}`} style={{ width: sw, height: SH, ...racerTone(rgb) }} role="slider" aria-orientation="horizontal" aria-label="Steer"
      aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(steer * 100)} {...noCallout} onPointerDown={t.down} onPointerMove={t.move}>
      <svg className="racerpad__face" viewBox={`0 0 ${sw} ${SH}`} aria-hidden>
        <polygon className="racerpad__plate vslot-plate" points={plate(sw, SH)} />
        <line className="racerpad__track" x1={mid - reach} y1={y} x2={mid + reach} y2={y} />
        <line className="racerpad__zero" x1={mid} y1={y - 9} x2={mid} y2={y + 9} />
        {steer !== 0 && <line className="racerpad__fill" x1={mid} y1={y} x2={hx} y2={y} />}
        <g transform={`translate(${hx.toFixed(1)} ${y})`} className="racerpad__handle">
          <polygon points="-10,-21 10,-21 10,-15 4,-15 4,15 10,15 10,21 -10,21 -10,15 -4,15 -4,-15 -10,-15" />
        </g>
      </svg>
      <span className="racerpad__word" aria-hidden>STEER</span>
      {!finger && <span className="racerpad__caps racerpad__caps--steer" aria-hidden><span className="racerpad__cap racerpad__cap--l"><Key>A</Key></span><span className="racerpad__cap racerpad__cap--r"><Key>D</Key></span></span>}
    </div>
  )
}

/**
 * LOOK in the seat, one of the cluster's plates (owner, 2027-01-01: "look sphere should be styled with the ship"): the
 * workshop's orbit ball drawn in the craft's color inside a chamfered plate, the same family as STEER. A drag anywhere on
 * the plate turns the head round the craft, never the craft (lib/ships/rideLook.ts; the cockpit undoes the turn).
 */
export function RacerLook({ rgb }: Pick<RacerPadProps, 'rgb'> = {}): JSX.Element {
  const [held, setHeld] = useState(false)
  const turn = (dx: number, dy: number, size: number): void => {
    if (!held) setHeld(true)
    const k = sphereRadPerPx(size)
    rideLookBy(dx * k, -dy * k)
  }
  const end = (): void => { setHeld(false); rideLookLet() }
  // A target marker stops short of it and a scene label gives way to it (hooks/useCover.ts): in a vehicle it stands at
  // the top right, in the compass's place (hud/VehicleHud.tsx).
  const cover = useCover('right', true, { guard: true })
  const L = 100, c = L / 2, r = 27, cy = c - 7
  return (
    <span className="racerlook-slot" style={racerTone(rgb)}>
      <OrbitSphere buttonRef={cover} className={`racerpad racerlook vslot-look${held ? ' is-held' : ''}`} onTurn={turn} onEnd={end} label="LOOK" title="" ariaLabel="Look around. Drag to turn your view.">
        <svg className="racerpad__face" viewBox={`0 0 ${L} ${L}`} aria-hidden>
          <polygon className="racerpad__plate vslot-plate" points={platePx(L, L)} />
          <circle className="racerlook__globe" cx={c} cy={cy} r={r} />
          <ellipse className="racerlook__line" cx={c} cy={cy} rx={r} ry={r * 0.34} />
          <ellipse className="racerlook__line" cx={c} cy={cy} rx={r * 0.4} ry={r} />
          <circle className="racerlook__rim" cx={c} cy={cy} r={r} />
        </svg>
        <span className="racerpad__word" aria-hidden>LOOK</span>
      </OrbitSphere>
    </span>
  )
}

/** The craft's own speed control in the cluster's right-hand slot (the Cyber Hornet's lever: hud/ShipThrottle.tsx). */
export function RacerSpeedSlot({ rgb, children }: { rgb?: string; children: ReactNode }): JSX.Element {
  return <span className="racer-speed vslot-lever" style={racerTone(rgb)}>{children}</span>
}

/**
 * A racer's own control in the cluster's middle, standing over LOOK (APSIS's FLOAT rocker where JUMP was): keyed by the
 * seat's kind (shipDef.ts), one line each; a kind with none has nothing there. It takes the seat's colors as the pads do.
 */
export const RACER_MIDDLE: Partial<Record<string, () => JSX.Element>> = {}

/** The seat's middle control, if its kind has one (RACER_MIDDLE), in the cluster's slot over LOOK. */
export function RacerMiddle({ kind, rgb }: { kind: string | null; rgb?: string }): JSX.Element | null {
  const Middle = kind ? RACER_MIDDLE[kind] : undefined
  if (!Middle) return null
  return <div className="racer-middle vslot-middle" style={racerTone(rgb)}><Middle /></div>
}
