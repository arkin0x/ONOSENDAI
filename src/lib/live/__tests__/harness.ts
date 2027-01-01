/**
 * harness.ts - a sender, a network and a viewer on one fixed clock, 60 frames
 * a second, for the tests of live state. Every message goes through its text
 * (writeLive, readLive), as on a relay.
 */
import { expect } from 'vitest'
import type { Position } from '../../space'
import { IN_AIR, readLive, type LiveMessage, type ShipState } from '../message'
import { turnBetween, type Quat, type Vec3 } from '../turn'
import { LiveViewer, type ChainStand, type Drawn } from '../viewer'
import { LiveWriter, type ClearLine, type LiveOut } from '../writer'

export const ORIGIN: Position = { x: (1n << 40n) + 1_000n, y: (1n << 40n) + 1_000n, z: (1n << 40n) + 1_000n }
export const EPOCH = 1_798_000_000_000
export const FRAME = 1_000 / 60
/** The viewer's clock is nothing like the sender's. */
export const VIEW = 5_000
export const TRIP = 80
/** With no spare used up, what is drawn at `now` is this long ago. */
export const DELAY = 1_000 + 750 + TRIP

export interface Pose { x: number; y: number; z: number; mode?: number; look?: [number, number, number]; up?: [number, number, number]; attitude?: boolean; item?: string; ship?: ShipState | null; jump?: 1 | 2; plane?: 0 | 1 }
export interface Stand { ms: number; x: number; y: number; z: number; kind?: string; plane?: 0 | 1 }

export interface Run {
  ms: number
  path: (ms: number) => Pose
  /** Chain events: when they arrive (signed as they are sent). The first is where the viewer finds them. */
  chain?: Stand[]
  /** When message `i`, sent at `ms`, arrives: ms, several, or null for never. */
  net?: (i: number, ms: number, out: LiveOut) => number | number[] | null
  clear?: ClearLine
  gap?: (ms: number) => number
  /** Change a message on the wire. */
  wire?: (m: LiveMessage) => unknown
  /** The sender stops and comes back at these times. */
  stopAt?: number
  resumeAt?: number
  /** The sender's clock is `by` ms fast until `at`, and then put right. */
  fast?: { by: number; at: number }
  /** The viewer draws no frame between these. */
  away?: [number, number]
  knows?: (item: string) => boolean
}

export interface Shot extends Drawn { ms: number; speed: number; time: number }
export interface Played { shots: Shot[]; sent: LiveOut[]; viewer: LiveViewer }

export const position = (x: number, y: number, z: number): Position => ({ x: ORIGIN.x + BigInt(Math.floor(x)), y: ORIGIN.y + BigInt(Math.floor(y)), z: ORIGIN.z + BigInt(Math.floor(z)) })
const standOf = (s: Stand): ChainStand => ({ position: position(s.x, s.y, s.z), at: Math.floor((EPOCH + s.ms) / 1_000), kind: s.kind ?? 'hop', plane: s.plane ?? 0 })

export function play(run: Run): Played {
  const p0 = run.path(0)
  const chain = run.chain ?? [{ ms: 0, x: p0.x, y: p0.y, z: p0.z }]
  // The tests' walls are told in gibsons from ORIGIN, wherever the viewer counts from.
  const walls = run.clear
  const clear: ClearLine | undefined = walls && ((o, ax, ay, az, bx, by, bz) => {
    const x = Number(o.x - ORIGIN.x), y = Number(o.y - ORIGIN.y), z = Number(o.z - ORIGIN.z)
    return walls(ORIGIN, ax + x, ay + y, az + z, bx + x, by + y, bz + z)
  })
  const viewer = new LiveViewer(standOf(chain[0]), { clear, knows: run.knows })
  const sent: LiveOut[] = []
  const due: Array<{ at: number; go: (now: number) => void }> = chain.slice(1).map((s) => ({ at: s.ms + TRIP, go: (now) => viewer.chain(standOf(s), now) }))
  let ms = 0
  const writer = new LiveWriter({
    clear: run.clear,
    send: (out) => {
      const i = sent.push(out) - 1
      const at = run.net ? run.net(i, ms, out) : ms + TRIP
      for (const a of at === null ? [] : Array.isArray(at) ? at : [at]) {
        due.push({
          at: a,
          go: (now) => {
            const msg = readLive(run.wire ? JSON.stringify(run.wire(out.message)) : out.text)
            if (msg) viewer.live(msg, out.room, now)
          },
        })
      }
    },
  })
  const shots: Shot[] = []
  for (let f = 0; f * FRAME <= run.ms; f++) {
    ms = f * FRAME
    if (run.stopAt !== undefined && ms >= run.stopAt && ms - FRAME < run.stopAt) writer.stop()
    if (run.resumeAt !== undefined && ms >= run.resumeAt && ms - FRAME < run.resumeAt) writer.resume()
    if (run.gap) writer.setGap(run.gap(ms))
    const p = run.path(ms), fast = run.fast && ms < run.fast.at ? run.fast.by : 0
    // As the host does it (host.ts clockSet).
    if (run.fast && ms >= run.fast.at && ms - FRAME < run.fast.at) { writer.stop(); writer.resume() }
    writer.frame({ t: EPOCH + ms + fast, origin: ORIGIN, x: p.x, y: p.y, z: p.z, mode: p.mode ?? 0, plane: p.plane ?? 0, look: p.look ?? [0, 0, 1], up: p.up ?? [0, 1, 0], attitude: p.attitude, item: p.item ?? '', ship: p.ship ?? null, jump: p.jump })
    due.sort((a, b) => a.at - b.at)
    while (due.length && due[0].at <= ms) { const d = due.shift()!; d.go(VIEW + d.at) }
    if (run.away && ms > run.away[0] && ms < run.away[1]) continue
    const d = viewer.at(VIEW + ms)
    // In the tests' own gibsons, wherever the viewer counts from.
    shots.push({ ...d, turn: [...d.turn] as Quat, up: [...d.up] as Vec3, x: d.x + Number(d.origin.x - ORIGIN.x), y: d.y + Number(d.origin.y - ORIGIN.y), z: d.z + Number(d.origin.z - ORIGIN.z), ms, speed: viewer.playing.speed, time: viewer.playing.time - EPOCH })
  }
  return { shots, sent, viewer }
}

export const near = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/**
 * The three checks every run is held to.
 * No pop: nothing drawn moves faster than twice the true top speed, plus a
 * gibson a frame while blending, or turns more than twice the true turn plus 25 degrees.
 * No wall: no step crosses a wall, unless unseen.
 * No guess: playing live and not blending, every place drawn is on the path that was sent.
 */
export function holds(p: Played, opts: { top: number; turn?: number; clear?: ClearLine; path?: (ms: number) => Pose; lost?: boolean }): void {
  const problems: string[] = []
  const lines = p.sent.map((o) => {
    const b = [Number(o.room.x - ORIGIN.x), Number(o.room.y - ORIGIN.y), Number(o.room.z - ORIGIN.z)]
    return o.message.m.map((q) => ({ t: o.message.t - EPOCH + q[0], x: b[0] + q[1] / 16, y: b[1] + q[2] / 16, z: b[2] + q[3] / 16, mode: q[4] }))
  })
  for (let i = 1; i < p.shots.length; i++) {
    const a = p.shots[i - 1], b = p.shots[i], dt = (b.ms - a.ms) / 1_000
    const step = near(a, b)
    if (!b.cut) {
      const most = 2 * opts.top * dt + (b.blending || a.blending || b.source === 'chain' ? 1 : 0) + 0.02
      if (step > most) problems.push(`pop ${step.toFixed(2)} > ${most.toFixed(2)} at ${b.ms.toFixed(0)} ${b.source}`)
      const turned = turnBetween(a.turn, b.turn), mostTurn = 2 * (opts.turn ?? 0) * dt + (b.blending || a.blending ? 25 : 0) + 1
      if (opts.turn !== undefined && turned > mostTurn) problems.push(`spun ${turned.toFixed(1)} > ${mostTurn.toFixed(1)} at ${b.ms.toFixed(0)} ${b.source}`)
    }
    if (opts.clear && !(b.cut && (b.opacity === 0 || b.size + b.shipSize === 0)) && !opts.clear(ORIGIN, a.x, a.y, a.z, b.x, b.y, b.z)) problems.push(`wall at ${b.ms.toFixed(0)} ${b.source}`)
    for (const v of [b.x, b.y, b.z, ...b.turn, b.size, b.shipSize, b.opacity, b.itemSize]) if (!Number.isFinite(v)) problems.push(`not a number at ${b.ms.toFixed(0)}`)
    if (!opts.lost && b.source === 'live' && !b.blending && !b.cut) {
      let best = Infinity, air = false
      for (const l of lines) for (let k = 0; k < l.length; k++) {
        const s = l[k], e = l[Math.min(k + 1, l.length - 1)]
        if (s.t > b.time + 600 || e.t < b.time - 600) continue
        const dx = e.x - s.x, dy = e.y - s.y, dz = e.z - s.z, n = dx * dx + dy * dy + dz * dz
        const u = n ? Math.min(1, Math.max(0, ((b.x - s.x) * dx + (b.y - s.y) * dy + (b.z - s.z) * dz) / n)) : 0
        const d = Math.hypot(s.x + dx * u - b.x, s.y + dy * u - b.y, s.z + dz * u - b.z)
        if (d < best) { best = d; air = s.mode >= IN_AIR }
      }
      if (best < Infinity && best > (air ? 0.52 : 0.1)) problems.push(`off the path by ${best.toFixed(2)} at ${b.ms.toFixed(0)}`)
    }
  }
  expect(problems.slice(0, 8)).toEqual([])
}

/** A walk through points at one speed, at rest before `from` and after the last: exactly on each corner when a frame falls there. */
export function walkThrough(points: Array<[number, number, number]>, speed: number, from = 0): { at: (ms: number) => Pose; end: number; corners: number[] } {
  const corners = [from]
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    // Each corner on a frame, so the writer sees it.
    corners.push(Math.ceil((corners[i - 1] + (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / speed) * 1_000) / FRAME) * FRAME)
  }
  const end = corners[corners.length - 1]
  return {
    end,
    corners,
    at: (ms) => {
      if (ms <= from) return { x: points[0][0], y: points[0][1], z: points[0][2] }
      for (let i = 1; i < points.length; i++) if (ms < corners[i] - 1e-6) {
        const u = (ms - corners[i - 1]) / (corners[i] - corners[i - 1]), a = points[i - 1], b = points[i]
        return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, z: a[2] + (b[2] - a[2]) * u, look: [b[0] - a[0], 0, b[2] - a[2]] }
      }
      const l = points[points.length - 1], k = points[points.length - 2]
      return { x: l[0], y: l[1], z: l[2], look: [l[0] - k[0], 0, l[2] - k[2]] }
    },
  }
}
