/**
 * lift.ts - the LIFT between two stacked courses (coordinator for the owner, 2027-01-01: "a way to reach WRACKLINE from
 * THE TIDEWAY without flags or flying: a LIFT pad beside THE TIDEWAY's start that carries you, seated, smoothly, up to
 * WRACKLINE's gate, and one back down; the pad itself reads as a lift"). LOCAL ONLY, as the courses are.
 *
 * The two start gates stand one straight over the other, the same way (lib/track/stack.ts hoverStack), so a pad on the
 * left of one gate's deck lies straight under (or over) the same spot on the other's: the lift is a straight rise or
 * fall from one to the other, the craft kept level and facing the way it came, eased in and out over LIFT.seconds, and
 * set down on the other gate at the same place along and across. It takes you only when you come onto the pad slowly
 * (under LIFT.slower g/s, for LIFT.dwell s), so a lap crossing the line at speed runs over it; once set down it waits for
 * you to leave that pad before it takes you again.
 */

import type { Stack } from './stack'
import type { Rider } from './follow'

/** The pad on a gate's deck and how the lift rides: along (s) and across (u, negative on your left), gibsons. */
export const LIFT = { s0: 150, s1: 214, u0: -22, u1: -8, slower: 40, dwell: 0.4, seconds: 2.6 } as const

export interface LiftPad {
  /** The course the pad is on and the one it takes you to. */
  from: string
  to: string
  /** The two gate pieces, as indices in the stack's one list. */
  piece: number
  toPiece: number
  /** Up (+1) or down (-1). */
  dir: 1 | -1
}

/** The lifts of a stack: one up from THE TIDEWAY's gate to WRACKLINE's, one down, where both are laid. */
export function liftPads(s: Stack): LiftPad[] {
  const lo = s.courses.find((c) => c.def.id === 'tideway'), hi = s.courses.find((c) => c.def.id === 'wrackline')
  if (!lo || !hi) return []
  const a = lo.gate + s.offset[lo.def.id], b = hi.gate + s.offset[hi.def.id]
  return [{ from: 'tideway', to: 'wrackline', piece: a, toPiece: b, dir: 1 }, { from: 'wrackline', to: 'tideway', piece: b, toPiece: a, dir: -1 }]
}

/** Whether a rider on the road is over a pad's plate. */
export function onPad(r: Pick<Rider, 'mode' | 'piece' | 's' | 'w' | 'face'>, p: LiftPad): boolean {
  return r.mode === 'road' && r.face === 'top' && r.piece === p.piece && r.s >= LIFT.s0 && r.s <= LIFT.s1 && r.w >= LIFT.u0 && r.w <= LIFT.u1
}

/** The lift's own state: riding one (which, how far), or waiting (how long you have idled on a pad, and whether it may take you). */
export interface LiftState {
  on: LiftPad | null
  t: number
  /** Where you started, course space, and how far it rises (negative: falls). */
  from: [number, number, number]
  rise: number
  idle: number
  armed: boolean
}

export const freshLift = (): LiftState => ({ on: null, t: 0, from: [0, 0, 0], rise: 0, idle: 0, armed: true })

/** Eased in and out: 0 to 1 over 0 to 1, still at both ends. */
export const liftEase = (k: number): number => { const x = Math.max(0, Math.min(1, k)); return x * x * x * (x * (x * 6 - 15) + 10) }

/**
 * One step of the lifts for a rider: starts one when you have idled slowly on a pad, moves you up or down while one
 * carries you (true: the ride is the lift's this step, nothing else moves you), and when it is done hands you to
 * `arrive` on the other gate. `rise(p)` is how far the other gate's deck lies over (or under) this one at the pad.
 */
export function liftStep(st: LiftState, pads: readonly LiftPad[], r: Rider, dt: number, rise: (p: LiftPad) => number, arrive: (p: LiftPad) => void): boolean {
  if (st.on) {
    st.t += Math.max(0, Math.min(0.1, dt))
    const k = liftEase(st.t / LIFT.seconds)
    r.v = 0
    r.at[0] = st.from[0]; r.at[1] = st.from[1] + st.rise * k; r.at[2] = st.from[2]
    if (st.t >= LIFT.seconds) {
      const p = st.on
      st.on = null
      st.armed = false
      st.idle = 0
      arrive(p)
    }
    return true
  }
  const pad = pads.find((p) => onPad(r, p))
  if (!pad) { st.armed = true; st.idle = 0; return false }
  if (!st.armed || r.v > LIFT.slower) { st.idle = 0; return false }
  st.idle += Math.max(0, dt)
  if (st.idle < LIFT.dwell) return false
  st.on = pad
  st.t = 0
  st.from = [r.at[0], r.at[1], r.at[2]]
  st.rise = rise(pad)
  r.v = 0
  return true
}
