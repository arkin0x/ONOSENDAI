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
 * | a mouse or keys | TERRAIN draws no walk pad there: the throttle is the chip beside the hotbar, with its keys printed (terrain/TerrainView.tsx ShipKeysChip; hooks/useKeyboard.ts walkKeyDown) |
 * | the ship's WORK PAD set down (store/workPadStore.ts) | the same plate, its shape, size and outline, holds STOW WORKPAD (E) in place of the lever: a tap stows the pad and the lever is back. Nothing flies until then. Shown with a mouse and keys too (owner, 2026-12-29: with the keys alone he could not see why the throttle did nothing), and W or S pressed meanwhile gives it a short pulse (store/useShip.ts useThrustBlocked) |
 *
 * It stands on the walk pad's box, the same width, rising above it; nothing
 * else moves when you sit down or get out. It never folds with a tap on the
 * scene as the pad does, so the target markers stop beside it, as beside a
 * panel (hooks/useCover): a name at the left edge is never behind it.
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AnalogDrag, BAND_DETENTS, DETENT_PX, ThrottleDrag, type AnalogAsk, type ThrottleAsk, thumbCurve } from '../lib/ships/throttleDrag'
import { allStop, holdBurn, holdReverse, letBandGo, pushSide, setEase, setThrottle, shipThumb, useShip, useThrustBlocked } from '../store/useShip'
import { noCallout } from '../hooks/useRepeatable'
import { useCover } from '../hooks/useCover'
import { stowWorkPad, useWorkPad } from '../store/workPadStore'
import { Key } from '../terrain/TerrainKey'

const W = 122
/** The afterburner's cell, then the top step: y of each centre in the lever's box. */
const FULL_BURN_Y = 24
const FULL_TOP_Y = 58
/** The handle's sideways travel at a full side push, CSS px. */
const SIDE_PX = 20

/** The lever's measures: the afterburner's cell and the top step (y of each centre), the room under the lowest step, and the steps' spacing. */
export interface LeverFit { burnY: number; topY: number; foot: number; gap: number }
const FULL: LeverFit = { burnY: FULL_BURN_Y, topY: FULL_TOP_Y, foot: 40, gap: DETENT_PX }
/** As short as it gets: the steps close together, the handle (the thumb's size) as it is. */
const SHORT: LeverFit = { burnY: 20, topY: 48, foot: 34, gap: 12 }
const high = (n: number, f: LeverFit): number => f.topY + (n - 1) * f.gap + f.foot

/** The lever's notches counted as a plain lever's: an analog band takes BAND_DETENTS detents where a plain lever's first step takes one. */
const spanOf = (n: number, analog: boolean): number => (analog ? n + BAND_DETENTS - 1 : n)
/** The lever's height for a kind with `n` steps (stationary included); `analog`, its band under the first step is BAND_DETENTS detents tall. */
export const heightFor = (n: number, analog = false): number => high(spanOf(n, analog), FULL)

/** Under this many px of window height (a phone on its side) the lever makes room for the chips over it. */
export const SIDEWAYS_UNDER = 480
/** Kept clear between the lowest chip and the lever's top, px. */
const CLEAR = 4

/**
 * The lever for `room` px of height: as it always is where it fits, otherwise shorter by just what is missing, every
 * measure by the same share, and never shorter than SHORT. The thumb's travel a step (DETENT_PX) is not changed.
 */
export function leverFit(n: number, room: number): LeverFit {
  const full = high(n, FULL), least = high(n, SHORT)
  if (!(room < full)) return FULL
  const t = Math.min(1, (full - room) / (full - least))
  const mix = (a: number, b: number): number => a + (b - a) * t
  return { burnY: mix(FULL.burnY, SHORT.burnY), topY: mix(FULL.topY, SHORT.topY), foot: mix(FULL.foot, SHORT.foot), gap: mix(FULL.gap, SHORT.gap) }
}

/**
 * The chips at the top left that the lever must not lie on: the status row, and the notice line's first row (its one
 * notice and the "+N" beside it). Not the opened "+N" list: that is a panel laid over what is under the line so that
 * nothing moves as it opens (hud/NoticeLine.tsx), and the lever does not move for it either.
 */
const CHIPS = '.statusrow, .hudnotices__first'
/** Riding a vehicle (hud/VehicleHud.tsx), at every height: LOOK at the top right over the lever's column, and what stands under it. */
const VEHICLE_OVER = '.vslot-look, .vslot-middle'
/** Kept clear under LOOK in a vehicle's column where nothing says the system's gap, px. */
const VEHICLE_CLEAR = 8

/** How much height the lever has under the lowest chip over it, or Infinity when no chip is over it or the window is tall. */
function roomUnderChips(el: HTMLElement): number {
  const vehicle = typeof el.closest === 'function' && !!el.closest('.app--vehicle')
  if (typeof window === 'undefined' || (window.innerHeight >= SIDEWAYS_UNDER && !vehicle)) return Infinity
  const me = el.getBoundingClientRect()
  let lowest = -Infinity
  for (const c of document.querySelectorAll(vehicle ? `${CHIPS}, ${VEHICLE_OVER}` : CHIPS)) {
    const r = c.getBoundingClientRect()
    if (r.width === 0 || r.height === 0 || r.right <= me.left + 14 || r.left >= me.right - 14 || r.top >= me.bottom) continue
    lowest = Math.max(lowest, r.bottom)
  }
  if (lowest === -Infinity) return Infinity
  if (!vehicle) return me.bottom - lowest - CLEAR
  // In a vehicle the column keeps one gap (styles.css .app--vehicle --v-gap): LOOK's plate to the lever's plate as the
  // lever's plate to JUMP. That gap is read off the page: JUMP's top less the lever's plate foot (2px over its box foot).
  // The lever drawn a size up where the HUD is (styles.css .app--vehicle --v-z on a desktop): its px on the page over
  // its own px. What this returns is in its own px (leverFit's).
  const z = el.offsetHeight > 0 ? me.height / el.offsetHeight : 1
  const jump = document.querySelector('.vslot-under')?.getBoundingClientRect()
  const look = document.querySelector('.vslot-look')?.getBoundingClientRect()
  const gap = jump && jump.height > 0 ? jump.top - (me.bottom - 2 * z) : VEHICLE_CLEAR
  // LOOK to the lever at least the edge inset (LOOK's plate from the screen's right, the column's line), never the two
  // run together as one slab on a phone on its side (design review, 2027-01-02); else the column's one gap.
  const inset = look && look.width > 0 ? innerWidth - (look.right - look.width * 0.02) : 0
  const want = Math.max(gap, inset)
  // Plate to plate: LOOK's plate is 2% of its box in from its foot, the lever's 2px (its own) in from its top.
  return (me.bottom - lowest - Math.max(0, want - 2 * z - (look ? look.height * 0.02 : 0))) / z
}

/** The lever's classes: TERRAIN's colour, the afterburner, back thrust, an empty tank, an analog band in its tone. */
const cls = (analog: { tone: string } | null, terrain: boolean, burn: boolean, reverse: boolean, empty: boolean): string =>
  `ship-throttle${terrain ? ' is-terrain' : ''}${burn ? ' is-burn' : ''}${reverse ? ' is-reverse' : ''}${empty ? ' is-empty' : ''}${analog ? ` is-analog is-${analog.tone}` : ''}`

/**
 * STOW WORKPAD's pulse (here and terrain/TerrainView.tsx ShipKeysChip): W or S pressed while the pad holds the ship
 * (store/useShip.ts useThrustBlocked). `key` changes with each press, so a control keyed by it plays its pulse again
 * every time; `on` once a press has come since the pad was set down, never for one from before.
 */
export function useStowPulse(padOut: boolean): { key: number; on: boolean } {
  const n = useThrustBlocked((b) => b.n)
  const [from, setFrom] = useState(n)
  useEffect(() => { if (!padOut) setFrom(n) }, [padOut, n])
  return { key: n, on: padOut && n !== from }
}

/**
 * `racer` (hud/RacerPads.tsx; a kind with ShipKind racerPads, the Cyber Hornet): the lever is the cluster's speed control
 * on the right, on every device: a finger, a pen or a mouse drags it, the keys move it, and with a mouse its keys are
 * printed at its ends (W at the top, S at the foot). Only the speed: STEER has the sides.
 */
export function ShipThrottle({ finger, terrain, racer = false }: { finger: boolean; terrain: boolean; racer?: boolean }): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  const step = useShip((s) => s.step)
  const ease = useShip((s) => s.ease)
  const burn = useShip((s) => s.burn)
  const reverse = useShip((s) => s.reverse)
  // An empty tank: no step is lit, in the gauge's red; the handle stays on the step asked for, which fuel picks up again.
  const empty = useShip((s) => s.empty)
  // Its WORK PAD set down: the plate is STOW WORKPAD (store/workPadStore.ts).
  const padOut = useWorkPad((s) => !!kind && s.placed?.kind === kind.id)
  const pulse = useStowPulse(padOut)
  const [side, setSide] = useState(0)
  // A phone on its side: the chips at the top left come and go, so the room under them is looked at now and then.
  const box = useRef<HTMLDivElement | null>(null)
  const [room, setRoom] = useState(Infinity)
  // What stands in the lever's place while the pad is out shows for every input; the lever itself only under a finger.
  const on = !!kind && (finger || padOut || racer)
  const cover = useCover(racer ? 'right' : 'left', on, { guard: racer })
  const hold = useCallback((el: HTMLDivElement | null) => { box.current = el; cover(el) }, [cover])
  useEffect(() => {
    if (!on) return
    const look = (): void => { const el = box.current; if (el) setRoom(Math.round(roomUnderChips(el))) }
    look()
    const t = setInterval(look, 400)
    window.addEventListener('resize', look)
    return () => { clearInterval(t); window.removeEventListener('resize', look) }
  }, [on])
  const drag = useRef<{ id: number; x: number; y: number; d: ThrottleDrag | AnalogDrag; last: ThrottleAsk | AnalogAsk } | null>(null)

  const lift = (id: number | null): void => {
    const g = drag.current
    if (!g || (id !== null && g.id !== id)) return
    drag.current = null
    shipThumb.on = false
    const stay = g.d instanceof AnalogDrag ? g.d.end(g.last as AnalogAsk) : g.d.end(g.last)
    holdBurn(false)
    holdReverse(false)
    // A racer's STEER keeps its own thumb's steer: this lever never pushed the sides.
    if (!racer) { pushSide(0); setSide(0) }
    // Not seated any more (the ship was left mid drag): nothing to set. Below an analog band's first step the lever
    // springs back to 0 (lib/ships/analogThrottle.ts).
    if (!useShip.getState().seated) return
    if (g.d instanceof AnalogDrag && stay === 0) letBandGo()
    else setThrottle(stay)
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

  // With a mouse the throttle is the chip beside the hotbar (terrain/TerrainView.tsx ShipKeysChip); STOW WORKPAD shows here for both.
  if (!kind || (!finger && !padOut && !racer)) return null
  const n = kind.steps.length
  // An analog band (shipDef.ts ShipKind analog): the foot of the lever eases, in the kind's own colour, and the steps over it hold.
  const analog = kind.analog ?? null
  const span = spanOf(n, !!analog)
  const fit = leverFit(span, room)
  const H = high(span, fit)
  /** y of a position in detents from the foot (an analog band's run 0 to BAND_DETENTS, then a detent a step). */
  const atY = (at: number): number => fit.topY + (span - 1 - at) * fit.gap
  const posOf = (st: number): number => (analog && st > 0 ? BAND_DETENTS + st - 1 : st)
  const stepY = (st: number): number => atY(posOf(st))
  const BURN_Y = fit.burnY, TOP_Y = fit.topY

  if (padOut) {
    const plate = `26,2 ${W - 26},2 ${W - 14},14 ${W - 14},${H - 14} ${W - 26},${H - 2} 26,${H - 2} 14,${H - 14} 14,14`
    return (
      <div
        key={pulse.key} ref={hold} className={`${cls(analog, terrain, false, false, false)} is-stow${pulse.on ? ' is-pulse' : ''}`} style={{ height: H }}
        role="button" aria-label="Stow work pad (E)" tabIndex={0} {...noCallout}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); stowWorkPad() }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stowWorkPad() } }}
      >
        <svg className="ship-throttle__face" viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <polygon className="ship-throttle__plate vslot-plate" points={plate} />
        </svg>
        <span className="ship-throttle__stow" aria-hidden><span>STOW</span><span>WORKPAD</span><Key>E</Key></span>
      </div>
    )
  }

  const down = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (drag.current || (e.pointerType === 'mouse' && !racer)) return
    e.preventDefault(); e.stopPropagation()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* the window hears the lift */ }
    shipThumb.on = true
    const now = useShip.getState()
    const curve = thumbCurve(now.seated?.ground?.steer.thumb)
    const d = analog ? new AnalogDrag(now.step, now.ease, n - 1, curve) : new ThrottleDrag(now.step, n - 1, performance.now(), curve)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, d, last: { step: now.step, ease: now.ease, burn: false, reverse: false, side: 0 } }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    const band = g.d instanceof AnalogDrag ? g.d.move(e.clientX - g.x, e.clientY - g.y) : null
    const ask: ThrottleAsk = band ?? (g.d as ThrottleDrag).move(e.clientX - g.x, e.clientY - g.y, performance.now())
    g.last = ask
    if (ask.burn) { if (useShip.getState().step !== ask.step) setThrottle(ask.step); holdBurn(true) }
    else if (ask.reverse) holdReverse(true)
    else if (band && band.step === 0) { holdReverse(false); setEase(band.ease) }
    else setThrottle(ask.step)
    // A racer's lever is the speed alone: STEER has the sides.
    if (racer) return
    pushSide(ask.side)
    setSide(ask.side)
  }

  const y = burn ? BURN_Y : reverse ? stepY(0) + 16 : analog && step === 0 ? atY(ease * BAND_DETENTS) : stepY(step)
  // The band: a wedge from a point at zero to the first step's width, filled to where the lever stands.
  const bandTop = stepY(1), bandFoot = stepY(0), fillY = step > 0 || burn ? bandTop : atY(ease * BAND_DETENTS)
  const wedge = (top: number): string => { const w = (yy: number): number => 3 + ((bandFoot - yy) / Math.max(1, bandFoot - bandTop)) * 11; return `${W / 2 - w(top)},${top} ${W / 2 + w(top)},${top} ${W / 2 + 3},${bandFoot} ${W / 2 - 3},${bandFoot}` }
  return (
    <div
      ref={hold} className={cls(analog, terrain, burn, reverse, empty)} style={{ height: H }} role="slider" aria-orientation="vertical" aria-label="Throttle"
      aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={step} aria-valuetext={burn ? 'Afterburner' : reverse ? 'Back' : step === 0 ? 'Stopped' : `Step ${step}`}
      data-step={step} data-burn={burn ? '1' : undefined}
      {...noCallout} onPointerDown={down} onPointerMove={move} onDoubleClick={() => allStop()}
    >
      <svg className="ship-throttle__face" viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <polygon className="ship-throttle__plate vslot-plate" points={`26,2 ${W - 26},2 ${W - 14},14 ${W - 14},${H - 14} ${W - 26},${H - 2} 26,${H - 2} 14,${H - 14} 14,14`} />
        {/* The afterburner's cell: two chevrons, lit while it burns. */}
        <g className="ship-throttle__burn">
          <path d={`M ${W / 2 - 13} ${BURN_Y + 3} L ${W / 2} ${BURN_Y - 7} L ${W / 2 + 13} ${BURN_Y + 3}`} />
          <path d={`M ${W / 2 - 13} ${BURN_Y + 11} L ${W / 2} ${BURN_Y + 1} L ${W / 2 + 13} ${BURN_Y + 11}`} />
        </g>
        <line className="ship-throttle__track" x1={W / 2} y1={TOP_Y - 12} x2={W / 2} y2={stepY(0) + 8} />
        {analog && <g className="ship-throttle__band">
          <polygon className="ship-throttle__wedge" points={wedge(bandTop)} />
          {fillY < bandFoot - 0.5 && <polygon className="ship-throttle__wedge is-lit" points={wedge(fillY)} />}
        </g>}
        {kind.steps.map((_, s) => {
          // A notch a step, wider the faster, lit up to the step you are on.
          const half = s === 0 ? 7 : 9 + s * 5
          return <line key={s} className={`ship-throttle__notch${s <= step && s > 0 && !reverse && !empty ? ' is-lit' : ''}${s === 0 ? ' is-zero' : ''}`} x1={W / 2 - half} y1={stepY(s)} x2={W / 2 + half} y2={stepY(s)} />
        })}
      </svg>
      <div className="ship-throttle__handle" style={{ transform: `translate(${side * SIDE_PX}px, ${y - 11}px)` }} aria-hidden>
        <svg viewBox="-28 -11 56 22"><polygon points="-21,-10 21,-10 27,-4 27,4 21,10 -21,10 -27,4 -27,-4" /><line x1={-10} y1={0} x2={10} y2={0} /></svg>
      </div>
      <span className="ship-throttle__word" aria-hidden>THROTTLE</span>
      {/* W up a stage, SHIFT (ACCEL) climbing to the top while held, S down (owner, 2027-01-01: "SHIFT accelerates but that isn't on the key hints"). */}
      {racer && !finger && <span className="racerpad__caps racerpad__caps--speed" aria-hidden><span className="racerpad__cap racerpad__cap--top"><Key>W</Key><Key>SHIFT</Key></span><span className="racerpad__cap racerpad__cap--bottom"><Key>S</Key></span></span>}
    </div>
  )
}
