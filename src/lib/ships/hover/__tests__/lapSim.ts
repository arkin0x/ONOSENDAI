/**
 * lapSim.ts - a steady driver round a course in a hovercraft seat, for tests and plots: the steering chain of the seat
 * (turnSim.ts) on the Hornet's proven ride (lib/track/follow.ts), a driver who looks ahead along the road, steers for
 * its line and the middle, and brakes (both airbrakes, the full brake) for a corner the craft cannot turn at its speed.
 * WRACKLINE is laid here as its turns: every piece that turns as it does, the special floors (slot, half-pipe, pipe,
 * fallaway, the crooked leap) as flat channel of their length. Plain numbers: nothing drawn, stored or sent.
 */
import { layCourse, type Course, type CourseDef } from '../../../track/course'
import { freshRider, hoverHit, placeRider, stepRider, type RideInput, type Rider } from '../../../track/follow'
import { ARC, ST, addPieces, pieceDef, type PieceDef } from '../../../track/pieces'
import { CourseIndex } from '../../../track/surface'
import { HV_HALF, TIDEWAY } from '../../../track/hoverKit'
import { steerRate } from '../../ground/ride'
import { hoverAuto, hoverFrame, hoverKeys, hoverReset } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { hoverTuneOf, setHoverTuneForTest, type HoverTune } from '../profile'
import { padAsk } from '../../undertow/pad'
import { heightAccel, hoverAfter, hoverExtra, hoverLaunch, techniqueReset } from '../technique'
import { seatSteer, SIM_DT, holdTurn } from './turnSim'

const chan = pieceDef('HV-ST-256').sec
const canyon = pieceDef('HV-CN-256-90').sec
const WT: PieceDef[] = [
  { id: 'WT-ST-128', name: 'CHANNEL 128', path: ST(128), sec: chan, wallLines: 'LR' },
  { id: 'WT-ST-512', name: 'CHANNEL 512', path: ST(512), sec: chan, wallLines: 'LR' },
  { id: 'WT-S-512', name: 'S-CHANNEL', path: { kind: 'turtle', segs: [{ len: (512 * Math.PI) / 4, yaw: 45 }, { len: (512 * Math.PI) / 4, yaw: -45 }] }, sec: chan, wallLines: 'LR' },
  { id: 'WT-HP-128', name: 'HAIRPIN 128', path: ARC(128, 180), sec: canyon, wallLines: 'LR' },
]
addPieces(WT)

/** WRACKLINE's turns, in its order (lib/track/builder/share.ts READY_MADE on the track builder). */
export const WRACKLINE_TURNS: CourseDef = {
  id: 'wrackline-turns', name: 'WRACKLINE (its turns)', startS: 4,
  steps: [
    'HV-ST-256', 'WT-ST-128', 'WT-ST-128', 'HV-ST-256', ['HV-CN-256-90', true], 'WT-S-512', 'HV-ST-256', 'WT-HP-128', 'WT-ST-512',
    ['WT-ST-512', true], 'WT-ST-512', 'HV-ST-256', 'HV-CN-256-90', 'WT-ST-512', 'WT-ST-512', 'WT-ST-512', 'HV-SW-512-90',
    'HV-ST-1024', 'HV-ST-1024', 'HV-SW-512-45', 'HV-SW-512-90', 'HV-ST-256',
  ].map((x) => (Array.isArray(x) ? { id: x[0] as string, m: x[1] as boolean } : { id: x })),
}

export interface Lap {
  seconds: number; finished: boolean; curlShare: number; edgeShare: number; mostW: number; slowest: number; lost: number; air: number; brakeShare: number; mostYaw: number
  /** With `technique` (the seat's after-step, technique.ts hoverAfter): the crests' launches, the time in the air, the most a crest pressed (gibsons a second per second) and where, and the highest the hull rose over the track. */
  /** Where the craft was lost or first left the track (piece id @ s, speed), if it was. */
  lostAt?: string
  launches?: number; airS?: number; mostCrest?: number; mostCrestAt?: string; mostRise?: number
}

/** One frame of a lap, for a trace (lapSim's `onFrame`): where, how fast, the full brake, the airbrakes, off the floor. */
export interface LapFrame { piece: string; index: number; s: number; v: number; brake: number; brakeL: number; brakeR: number; w: number; air: boolean; want: number; grip: number }

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** `dist` gibsons on along the course from (piece, s); null past an open course's end. */
function along(c: Course, piece: number, s: number, dist: number): { piece: number; s: number } | null {
  let p = piece, q = s + dist
  while (q > c.placed[p].L) {
    q -= c.placed[p].L
    p++
    if (p >= c.placed.length) { if (!c.closed) return null; p = 0 }
  }
  return { piece: p, s: q }
}

/** The road's turn from (piece, s) to `dist` on, radians, positive right. */
function roadTurn(c: Course, probe: Rider, piece: number, s: number, dist: number): number {
  placeRider(c, probe, piece, s)
  const f0 = [...probe.fwd], u0 = [...probe.up]
  const right = [f0[1] * u0[2] - f0[2] * u0[1], f0[2] * u0[0] - f0[0] * u0[2], f0[0] * u0[1] - f0[1] * u0[0]]
  const to = along(c, piece, s, dist)
  if (!to) return 0
  placeRider(c, probe, to.piece, to.s)
  return Math.atan2(dot(probe.fwd, right), dot(probe.fwd, f0))
}

/** One lap (or the open course's length) for the craft `id`, the driver as described above. */
export function lapSim(id: string, def: CourseDef, opts: { top?: number; most?: number; technique?: boolean; float?: number; airbrake?: 'auto' | 'keys'; onFrame?: (f: LapFrame) => void } = {}): Lap {
  const t: HoverTune = hoverTuneOf(id)!
  const c = layCourse(def)
  const index = new CourseIndex(c.placed)
  const r = freshRider(), probe = freshRider()
  placeRider(c, r, 0, def.startS)
  const top = opts.top ?? 256
  r.v = 96
  // The craft's steady full turn at each speed (a thumb held all the way), for the driver's feel of it.
  const full = new Map<number, number>()
  // With the airbrake in (held 2.5 s): the driver's speed for a corner.
  const fullAt = (v: number) => {
    const k = Math.max(32, Math.min(320, Math.round(v / 32) * 32))
    if (!full.has(k)) { const run = holdTurn(id, 'thumb', 1, k, 2.5); full.set(k, Math.abs(run.yaw[run.yaw.length - 1]) * (Math.PI / 180)) }
    return full.get(k)!
  }
  // The grip turn alone (AUTO AIRBRAKE off): a driver steers by it, at full lock for a corner tighter than it, where
  // AUTO AIRBRAKE brings the airbrake in (owner, 2027-01-02: only past full lock, held).
  const grip = new Map<number, number>()
  const gripAt = (v: number) => {
    const k = Math.max(32, Math.min(320, Math.round(v / 32) * 32))
    if (!grip.has(k)) { const was = hoverAuto.on; hoverAuto.on = false; const run = holdTurn(id, 'thumb', 1, k, 1.5); hoverAuto.on = was; grip.set(k, Math.abs(run.yaw[run.yaw.length - 1]) * (Math.PI / 180)) }
    return grip.get(k)!
  }
  for (const v of [32, 64, 96, 128, 160, 192, 224, 256, 288, 320]) { fullAt(v); gripAt(v) }
  setHoverTuneForTest(t)
  hoverReset()
  const autoWas = hoverAuto.on
  hoverAuto.on = opts.airbrake !== 'keys'
  if (opts.technique) techniqueReset(t)
  hoverExtra.height = opts.float ?? (t.height ? t.height.start : 0.5)
  let lostAt = ''
  let launches = 0, airS = 0, mostCrest = 0, mostCrestAt = '', mostRise = 0
  const ride = seatSteer(t)
  const hover = { wallGravity: t.wallRide.gravity, lipBand: t.wallRide.lipBand, lipCost: t.wallRide.lipCost, air: t.air, land: t.land, scrape: t.scrape } as RideInput['hover']
  let time = 0, curl = 0, edge = 0, frames = 0, mostW = 0, slowest = Infinity, lost = 0, air = 0, braking = 0, mostYaw = 0, steer = 0
  let gone = 0
  const length = c.placed.reduce((a, p) => a + p.L, 0) - def.startS - 8
  let lastPiece = r.piece, lastS = r.s
  let finished = false
  while (time < 240) {
    const v = Math.max(1, r.v)
    // Steering: the road's turn a third of a second on, back toward its middle and its way.
    const look = Math.max(24, v * 0.3)
    const roadRate = (roadTurn(c, probe, r.piece, r.s, look) / look) * v
    const yawCmd = roadRate - 3 * Math.sin(r.psi) * Math.min(1, v / 64) - 0.012 * r.w
    const push = Math.max(-1, Math.min(1, yawCmd / Math.max(0.05, gripAt(v)) * 1.05))
    // Speed: the tightest of the road over the next 2.5 s, taken at 90% of the craft's full turn.
    let need = top
    for (let d = 32; d < Math.max(160, v * 2.5); d += 32) {
      const k = Math.abs(roadTurn(c, probe, r.piece, r.s, d + 48) - roadTurn(c, probe, r.piece, r.s, d)) / 48
      if (k > 1e-5) {
        const vk = (0.9 * fullAt(Math.min(v, top))) / k
        // braking at the full brake from here to there
        const vAllowed = Math.sqrt(vk * vk + 2 * t.fullBrake * 0.8 * d)
        need = Math.min(need, vAllowed, top)
      }
    }
    const brake = v > need + 6 ? 1 : 0
    // The airbrakes: AUTO AIRBRAKE (a touch screen's default: full lock held brings them), or by hand on Q and E (a
    // desktop's default): that side's held while the turn wanted passes the grip turn's.
    if (opts.airbrake === 'keys') {
      const over = Math.abs(yawCmd) / Math.max(0.05, gripAt(v))
      const on = over > (hoverKeys.left || hoverKeys.right ? 0.95 : 1.05)
      hoverKeys.left = on && yawCmd < 0
      hoverKeys.right = on && yawCmd > 0
    }
    if (brake) braking++
    undertowLive.speed = v
    steer += (push - steer) * (1 - Math.exp(-SIM_DT / 0.03))
    // On a touch screen a thumb can push on past full lock (STEER's overPx): the driver does for a turn well past the grip's.
    const over = opts.airbrake === 'keys' ? 0 : Math.max(0, Math.min(1, (Math.abs(yawCmd) / Math.max(0.05, gripAt(v)) - 1.2) / 0.6))
    const hv = hoverFrame(SIM_DT, steer, steerRate(steer, v, ride), true, brake, Math.abs(steer) >= 0.995 ? over : 0)
    mostYaw = Math.max(mostYaw, Math.abs(hv.yaw))
    const ev = stepRider(c, index, r, SIM_DT, {
      target: hv.full > 0.5 ? 0 : Math.min(top, need), accel: 40 * (opts.technique ? heightAccel(hoverExtra.height, t) : 1), decel: Math.max(22, hv.full * t.fullBrake), yawRate: hv.yaw,
      push: steer, laneOn: false, laneStrength: 1, jump: opts.technique ? hoverLaunch.next : 0, top, hover,
    }, time)
    if (hv.scrub > 0) r.v *= 1 - hv.scrub
    opts.onFrame?.({ piece: c.placed[r.piece].def.id, index: r.piece, s: r.s, v: r.v, brake, brakeL: undertowLive.brakeL, brakeR: undertowLive.brakeR, w: r.w, air: r.mode !== 'road', want: Math.abs(yawCmd), grip: gripAt(v) })
    if (opts.technique) {
      if (hoverLaunch.next > 0 && r.mode !== 'road') launches++
      if (opts.float !== undefined) hoverExtra.height = opts.float
      const after = hoverAfter(SIM_DT, r)
      r.v *= after.keep
      hoverLaunch.next = after.launch
      const press = -(Math.max(0, r.v) ** 2) * hoverExtra.curve
      if (r.mode === 'road' && press > mostCrest) { mostCrest = press; mostCrestAt = `${c.placed[r.piece].def.id}@${Math.round(r.s)} v${Math.round(r.v)}` }
      if (r.mode !== 'road') airS += SIM_DT
      if (r.mode === 'road') mostRise = Math.max(mostRise, undertowLive.float)
    }
    for (const e of ev) { if (e.kind === 'lost') lost++; if (e.kind === 'air') { air++; if (!lostAt) lostAt = `${c.placed[r.piece].def.id}@${Math.round(r.s)} v${Math.round(r.v)} w${Math.round(r.w)} t${time.toFixed(1)}` } }
    time += SIM_DT; frames++
    if (r.mode === 'road') {
      if (Math.abs(r.w) > HV_HALF) curl++
      if (hoverHit.scrape > 0) edge++
      mostW = Math.max(mostW, Math.abs(r.w))
      if (gone > 1200) slowest = Math.min(slowest, r.v)
      // distance gone along the road
      if (r.piece === lastPiece) gone += Math.max(0, r.s - lastS)
      else gone += Math.max(0, c.placed[lastPiece].L - lastS) + r.s
      lastPiece = r.piece; lastS = r.s
    }
    if (lost > 0) break
    if (gone >= length) { finished = true; break }
  }
  setHoverTuneForTest(null)
  hoverAuto.on = autoWas; hoverKeys.left = false; hoverKeys.right = false
  if (opts.technique) { hoverLaunch.next = 0; techniqueReset(t) }
  return { lostAt, launches, airS, mostCrest, mostCrestAt, mostRise, seconds: time, finished, curlShare: curl / Math.max(1, frames), edgeShare: edge / Math.max(1, frames), mostW, slowest, lost, air, brakeShare: braking / Math.max(1, frames), mostYaw: (mostYaw * 180) / Math.PI }
}

export const TIDEWAY_DEF = TIDEWAY
export { HV_HALF }

/** Seconds from rest to `to` g/s at height share `x`, the drive locked at full. */
export function restTo(x: number, to = 255.5): number {
  const t = hoverTuneOf('apsis')!
  setHoverTuneForTest(t)
  const share = heightAccel(x, t), dt = 1 / 60
  let asked: number | null = null, v = 0, time = 0
  while (v < to && time < 60) {
    asked = padAsk(asked, 1, dt, v, 256, share)
    v += Math.max(-t.coast.decel * dt, Math.min(Math.max(t.stageAccel, t.climb.to) * share * dt, asked - v))
    time += dt
  }
  setHoverTuneForTest(null)
  return time
}
