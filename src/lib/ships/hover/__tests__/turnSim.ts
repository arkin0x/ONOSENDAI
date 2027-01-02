/**
 * turnSim.ts - the steering chain of a hovercraft seat, one frame at a time, for tests and plots: the keys' wind-up
 * (ground/keySteer.ts) or a thumb's push, the steering's turn at the speed (ground/ride.ts steerRate), then the hover
 * frame (undertow/hover.ts hoverFrame: the airbrakes the steering opens, the lag, the seated craft's technique). Plain
 * numbers: nothing drawn, stored or sent.
 */
import { keySteerOut, keySteerStep } from '../../ground/keySteer'
import { steerRate, type GroundRide } from '../../ground/ride'
import { hoverFrame, hoverReset } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { hoverTuneOf, setHoverTuneForTest, type HoverTune } from '../profile'
import { hoverExtra } from '../technique'

export const SIM_DT = 1 / 60
const RAD = 180 / Math.PI

/** The steering a hover seat rides with (hover/kind.ts: UNDERTOW's ground steer with the craft's degS, halfAt and floor; power 1). */
export function seatSteer(t: HoverTune): GroundRide {
  return { steer: { degS: t.steer.degS, halfAt: t.steer.halfAt, floor: t.steer.floor, power: 1 } } as unknown as GroundRide
}

export interface TurnRun { t: number[]; yaw: number[]; push: number[] }

/**
 * Hold the steering for `seconds` at a steady `speed`: `input` 'keys' holds D (the wind-up), 'thumb' a push of `share`
 * from the first frame (a thumb's slide is already the push). Yaw in degrees a second, one sample a frame.
 */
export function holdTurn(id: string, input: 'keys' | 'thumb', share: number, speed: number, seconds = 2.5): TurnRun {
  const t = hoverTuneOf(id)
  if (!t) throw new Error(`no hover profile ${id}`)
  setHoverTuneForTest(t)
  hoverReset()
  hoverExtra.height = t.height ? t.height.start : 0.5
  undertowLive.speed = speed
  const ride = seatSteer(t)
  const wind = { wind: 0 }
  const out: TurnRun = { t: [], yaw: [], push: [] }
  let steer = 0
  for (let i = 0; i * SIM_DT < seconds; i++) {
    let push = share
    if (input === 'keys') { keySteerStep(wind, 1, SIM_DT, t.keys); push = keySteerOut(wind, t.keys) * share }
    // useShip's own smoothing of the steer (STEER_TAU_S)
    steer += (push - steer) * (1 - Math.exp(-SIM_DT / 0.03))
    const yaw = hoverFrame(SIM_DT, steer, steerRate(steer, speed, ride), true, 0).yaw
    out.t.push(i * SIM_DT); out.yaw.push(yaw * RAD); out.push.push(steer)
  }
  setHoverTuneForTest(null)
  return out
}

/** The largest yaw rate of a run, and when it first came within 10% of it. */
export function peak(r: TurnRun): { most: number; at90: number; overshoot: number } {
  let most = 0
  for (const y of r.yaw) most = Math.max(most, Math.abs(y))
  const end = Math.abs(r.yaw[r.yaw.length - 1])
  const i = r.yaw.findIndex((y) => Math.abs(y) >= 0.9 * end)
  return { most, at90: i < 0 ? Infinity : r.t[i], overshoot: end > 0 ? most / end : 1 }
}
