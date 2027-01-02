/**
 * build.ts - a track as the builder holds it, and the joining math (owner, 2027-01-01: "you just pick the piece and you
 * pick whether it's flipped forward or backward ... and you just click the pieces together ... getting that final
 * gibson gap smoothed out and making sure everything is lined up perfectly, that's the time-consuming part"). LOCAL
 * ONLY: nothing here is drawn, stored or sent.
 *
 * | Part | What |
 * |---|---|
 * | a track | its kit and a list of steps: a palette item, turned round (flip) and or mirrored, or FIT with its three numbers. The start piece is always first and is not in the list |
 * | sockets | each piece's two connectors in closed form (lib/track/pieces.ts exactEnds): a point, a way and an up. A piece is laid by the one rigid move that puts its entry on the open socket, so no joint has a gap or a seam to nudge |
 * | laying | lib/track/course.ts layCourse, the same as every test course: the geometry is always worked out again from the list |
 * | closing | from the open end, every one or two closers (the kit's straights, turns, banks and jogs, both ways, both hands) and then, where the way matches the start's, a FIT: a straight or a smooth S that ends exactly on the start. Without one: how far off, and the nearest the palette gets |
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { addPieces, hasPiece, type PieceDef } from '../pieces'
import { layCourse, ringRoll, type Course, type CourseDef, type CourseStep } from '../course'
import { builderKit, itemConn, itemKit, itemSteps, paletteItem, type KitId, type PaletteItem } from './kits'

/** One step of a built track: a palette item's id (or FIT), laid turned round and or mirrored. */
export interface BuildStep {
  id: string
  flip?: boolean
  mirror?: boolean
  /** A glass tube laid rolled round the ring's axis, degrees to the right (kits.ts ROLLS). */
  roll?: number
  /** FIT only: how far it moves right, up and forward, gibsons (its exit in its own entry's frame). */
  fit?: [number, number, number]
}

export interface TrackBuild {
  kit: KitId
  name: string
  steps: BuildStep[]
}

export const FIT = 'FIT'

// ---------------------------------------------------------------- FIT

const sm2 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10) }

/** FIT's piece id for a kit and its three numbers (full precision: the same numbers always make the same piece). */
export const fitId = (kit: KitId, [x, y, z]: readonly [number, number, number]): string => `FIT/${kit}/${x}/${y}/${z}`

/**
 * FIT: a piece made to measure, level and square at both ends, that ends exactly `x` to the right, `y` up and `z`
 * forward of where it begins: a plain straight when x and y are 0, else a smooth S. Its section is the kit's connector.
 */
export function fitPiece(kit: KitId, fit: readonly [number, number, number]): PieceDef {
  const id = fitId(kit, fit)
  if (!hasPiece(id)) {
    const [x, y, z] = fit
    const k = builderKit(kit).fit
    const def: PieceDef = {
      id, name: x === 0 && y === 0 ? `FIT ${fmtG(z)}` : 'FIT',
      path: { kind: 'func', f: (t) => [x * sm2(t), y * sm2(t), z * t] },
      ...(k.sec ? { sec: k.sec } : {}),
      ...(k.wallLines ? { wallLines: k.wallLines } : {}),
      ...(k.glassTube ? { glassTube: k.glassTube } : {}),
    }
    addPieces([def])
  }
  return { id } as PieceDef
}

/** A length in gibsons as the builder shows it: whole, or to a tenth. */
export function fmtG(g: number): string {
  const a = Math.abs(g)
  return a >= 99.95 || Math.abs(a - Math.round(a)) < 0.05 ? String(Math.round(g)) : g.toFixed(1)
}

/** Whether FIT's numbers are within its kit's limits: forward, not too short or long, not too steep across or up. */
export function fitOk(kit: KitId, [x, y, z]: readonly [number, number, number]): boolean {
  const k = builderKit(kit).fit
  return [x, y, z].every(Number.isFinite) && z >= k.min - 1e-9 && z <= k.max && Math.abs(x) <= k.across * z + 1e-9 && Math.abs(y) <= k.up * z + 1e-9
}

// ---------------------------------------------------------------- laying

/** A build step's course steps. Throws on an id the kit has not got. */
export function stepCourseSteps(kit: KitId, st: BuildStep): CourseStep[] {
  if (st.id === FIT) {
    if (!st.fit) throw new Error('FIT without its numbers')
    return [{ id: fitPiece(kit, st.fit).id }]
  }
  const item = paletteItem(kit, st.id)
  if (!item) throw new Error(`${st.id} is not in the ${kit} kit`)
  return itemSteps(item, !!st.flip, !!st.mirror, st.roll ?? 0)
}

/** A built track as a course: the start piece, then each step's pieces; `shardStep[k]` is the build step course shard k was laid for (-1: the start piece). */
export function buildCourseDef(b: TrackBuild): { def: CourseDef; shardStep: number[] } {
  const kit = builderKit(b.kit)
  const steps: CourseStep[] = [{ id: kit.start }]
  const shardStep = [-1]
  b.steps.forEach((st, k) => {
    for (const cs of stepCourseSteps(b.kit, st)) {
      steps.push(cs)
      if (!('gap' in cs)) shardStep.push(k)
    }
  })
  return { def: { id: `built-${b.kit}-${hashSteps(b)}`, name: b.name || 'MY TRACK', startS: kit.startS, steps }, shardStep }
}

/** A short, stable hash of a track's kit and steps: its own best lap, a new one when it changes. */
export function hashSteps(b: Pick<TrackBuild, 'kit' | 'steps'>): string {
  let h = 5381
  const s = b.kit + JSON.stringify(b.steps.map((q) => (q.roll ? [q.id, q.flip ? 1 : 0, q.mirror ? 1 : 0, q.fit ?? 0, q.roll] : [q.id, q.flip ? 1 : 0, q.mirror ? 1 : 0, q.fit ?? 0])))
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export interface Laid {
  course: Course
  /** Which build step each placed piece belongs to (-1: the start piece). */
  stepOf: number[]
}

/** A built track laid out (course space: the start's entry at the origin, heading -Z). */
export function layBuild(b: TrackBuild): Laid {
  const { def, shardStep } = buildCourseDef(b)
  const course = layCourse(def)
  const stepOf = course.placed.map((pl) => shardStep[pl.shard] ?? -1)
  return { course, stepOf }
}

// ---------------------------------------------------------------- moves

const moves = new Map<string, Matrix4>()
/** The rigid move from a step's entry socket to its exit socket (course steps laid from the origin). */
export function stepMove(kit: KitId, st: BuildStep): Matrix4 {
  const key = `${kit}|${st.id}|${st.flip ? 1 : 0}|${st.mirror ? 1 : 0}|${st.fit ?? ''}|${st.roll ?? 0}`
  let m = moves.get(key)
  if (!m) {
    m = layCourse({ id: 'move', name: 'move', startS: 0, steps: stepCourseSteps(kit, st) }).end.clone()
    moves.set(key, m)
  }
  return m
}

/** The rolls a close tries a glass tube at: its own way, and turned a quarter, a half and three quarters round the ring. */
const CLOSE_ROLLS = [0, 90, 180, 270]

/** Every different way a closer can be laid: each item forward and turned round, each hand (and, for glass, each quarter roll), twins that move alike counted once. */
export function closerSteps(kit: KitId): BuildStep[] {
  const out: BuildStep[] = []
  const seen: Matrix4[] = []
  const rolls = builderKit(kit).ring ? CLOSE_ROLLS : [0]
  for (const item of builderKit(kit).items) {
    if (!item.closer) continue
    for (const flip of item.flip ? [false, true] : [false]) for (const mirror of item.mirror ? [false, true] : [false]) for (const roll of item.roll ? rolls : [0]) {
      const st: BuildStep = { id: item.id, ...(flip ? { flip } : {}), ...(mirror ? { mirror } : {}), ...(roll ? { roll } : {}) }
      const m = stepMove(kit, st)
      // A straight turned round, a curve's two ways to turn right, a bank that moves as its flat curve: tried once.
      if (seen.some((q) => sameMove(q, m))) continue
      seen.push(m)
      out.push(st)
    }
  }
  return out
}

const sameMove = (a: Matrix4, b: Matrix4, eps = 1e-7): boolean => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < eps)

// ---------------------------------------------------------------- closing

const qq = new Quaternion(), pv = new Vector3(), sv = new Vector3()

/** The rotation angle of a rigid move, radians. */
export function moveAngle(m: Matrix4): number {
  m.decompose(pv, qq, sv)
  return 2 * Math.acos(Math.min(1, Math.abs(qq.w)))
}

/** How far a move's end is from where it began, and by what angle it turns: the gap left at a joint. */
export function gapOf(end: Matrix4, start: Matrix4 = new Matrix4()): { g: number; deg: number; d: Matrix4 } {
  const d = end.clone().invert().multiply(start)
  const e = d.elements
  return { g: Math.hypot(e[12], e[13], e[14]), deg: (moveAngle(d) * 180) / Math.PI, d }
}

/**
 * The start socket turned round the glass ring's axis to the roll of `end` (both course space): a glass tube meets the
 * start at any roll (lib/track/course.ts ringClose), so what is left to close is only what that roll does not take up.
 */
export function rollToMeet(end: Matrix4, start: Matrix4 = new Matrix4()): Matrix4 {
  // The end's up seen from the start, and the roll round the start's way that brings the start's up onto it.
  const rel = start.clone().invert().multiply(end).elements
  const deg = (Math.atan2(-rel[4], rel[5]) * 180) / Math.PI
  return start.clone().multiply(ringRoll(deg))
}

/** gapOf for a kit: a glass kit's close met at the end's roll (rollToMeet). */
export function kitGap(kit: KitId, end: Matrix4): { g: number; deg: number; d: Matrix4 } {
  return builderKit(kit).ring ? gapOf(end, rollToMeet(end)) : gapOf(end)
}

/** Under this a gap is none at all, gibsons and radians. */
export const EXACT_G = 1e-6
export const EXACT_RAD = 1e-7

export interface CloseOption {
  /** The steps to add to close the track exactly. */
  steps: BuildStep[]
  /** Whether it needs a FIT made to measure. */
  fit: boolean
}

export interface CloseReport {
  /** How far the open end is from the start's entry, gibsons, and the angle between their ways, degrees. */
  g: number
  deg: number
  /** Already closed (the open end is the start). */
  closed: boolean
  /** Within the kit's near distance: the builder says whether it closes. */
  near: boolean
  /** Ways to close it exactly, best first. */
  options: CloseOption[]
  /** With none: the one or two palette pieces that come nearest, and how far off they leave it. */
  nearest: { steps: BuildStep[]; g: number; deg: number } | null
}

/** The most close options offered. */
export const MAX_OPTIONS = 4

/**
 * How the open end `end` (course space) can be closed onto the start's entry (the origin, heading -Z): every one or
 * two closers, then nothing (it closes as laid) or a FIT where the way matches the start's and what is left is a fair
 * straight or S. Best first: no FIT, then fewest pieces, then the least sideways and upward, then the shortest.
 * Only within the kit's near distance of the start unless `anywhere`.
 */
export function closeTrack(kit: KitId, end: Matrix4, count: number, anywhere = false): CloseReport {
  const k = builderKit(kit)
  const here = kitGap(kit, end)
  const closed = count > 0 && here.g < 1e-4 && here.deg < 1e-3
  const report: CloseReport = { g: here.g, deg: here.deg, closed, near: count > 0 && here.g <= k.near, options: [], nearest: null }
  // Searched only near the start (it is only offered there), unless asked: a long track's every PLACE stays quick.
  if (closed || count < 2 || (!report.near && !anywhere)) return report
  const cands = closerSteps(kit)
  const found: Array<{ o: CloseOption; score: number }> = []
  let best: { steps: BuildStep[]; g: number; deg: number; score: number } | null = null
  const E2 = new Matrix4()
  const tryOne = (seq: BuildStep[], E: Matrix4): void => {
    const { g, deg, d } = kitGap(kit, E)
    const rad = (deg * Math.PI) / 180
    if (seq.length) {
      const score = g + deg * 4
      if (!best || score < best.score) best = { steps: seq, g, deg, score }
    }
    if (rad > EXACT_RAD) return
    const e = d.elements
    const x = e[12], y = e[13], z = -e[14]
    if (g < EXACT_G) { if (seq.length) found.push({ o: { steps: seq, fit: false }, score: seq.length }); return }
    const fit: [number, number, number] = [clean(x), clean(y), clean(z)]
    if (!fitOk(kit, fit)) return
    const shape = (Math.abs(x) + Math.abs(y)) / Math.max(1, z)
    found.push({ o: { steps: [...seq, { id: FIT, fit }], fit: true }, score: 100 + seq.length * 10 + shape * 5 + z / 4096 })
  }
  tryOne([], end)
  for (const a of cands) {
    const Ea = end.clone().multiply(stepMove(kit, a))
    tryOne([a], Ea)
    for (const b of cands) tryOne([a, b], E2.copy(Ea).multiply(stepMove(kit, b)))
  }
  found.sort((p, q) => p.score - q.score)
  const seen = new Set<string>()
  for (const f of found) {
    const sig = JSON.stringify(f.o.steps.map((q) => [q.id, !!q.flip, !!q.mirror, q.roll ?? 0, q.fit?.map((v) => Math.round(v * 1000))]))
    if (seen.has(sig)) continue
    seen.add(sig)
    report.options.push(f.o)
    if (report.options.length >= MAX_OPTIONS) break
  }
  const b = best as { steps: BuildStep[]; g: number; deg: number } | null
  if (!report.options.length && b) report.nearest = { steps: b.steps, g: b.g, deg: b.deg }
  return report
}

/** A number with the last bits of rounding taken off (a whole gibson stays whole). */
const clean = (v: number): number => {
  const r = Math.round(v * 1e6) / 1e6
  return Math.abs(r) < 1e-9 ? 0 : r
}

// ---------------------------------------------------------------- editing

/** The track with `st` put at `at` (replacing what is there), or added at the end (`at` null or past the end). */
export function putStep(b: TrackBuild, st: BuildStep | BuildStep[], at: number | null): TrackBuild {
  const add = Array.isArray(st) ? st : [st]
  const steps = b.steps.slice()
  if (at === null || at >= steps.length) steps.push(...add)
  else steps.splice(at, 1, ...add)
  return { ...b, steps }
}

/** The track without its step `at` (the last when null). */
export function dropStep(b: TrackBuild, at: number | null = null): TrackBuild {
  if (!b.steps.length) return b
  const steps = b.steps.slice()
  steps.splice(at === null ? steps.length - 1 : at, 1)
  return { ...b, steps }
}

/** A palette item laid as a step (rolled round the glass ring, `roll` degrees, where it may be). */
export const itemStep = (item: PaletteItem, flip: boolean, mirror: boolean, roll = 0): BuildStep => ({
  id: item.id, ...(flip && item.flip ? { flip: true } : {}), ...(mirror && item.mirror ? { mirror: true } : {}), ...(roll && item.roll ? { roll } : {}),
})

/** What a step is called in the builder. */
export function stepName(kit: KitId, st: BuildStep): string {
  if (st.id === FIT) return `FIT ${fmtG(st.fit?.[2] ?? 0)}`
  const name = paletteItem(kit, st.id)?.name ?? st.id
  return st.roll ? `${name} · ROLL ${st.roll}` : name
}

// ---------------------------------------------------------------- sockets along a track

let startMoves: Partial<Record<KitId, Matrix4>> = {}
/** The start piece's move (its entry to its exit). */
export function startMove(kit: KitId): Matrix4 {
  return (startMoves[kit] ??= layCourse({ id: 'start', name: 'start', startS: 0, steps: [{ id: builderKit(kit).start }] }).end.clone())
}

/**
 * Every socket along a track, course space: `[k]` the one step k is laid on (the exit of the step before it, or of the
 * start piece), the last the open end. The same rigid moves layCourse makes, multiplied in order.
 */
export function socketsOf(b: TrackBuild): Matrix4[] {
  const out = [startMove(b.kit).clone()]
  for (const st of b.steps) out.push(out[out.length - 1].clone().multiply(stepMove(b.kit, st)))
  return out
}

const sv3 = new Vector3(), su3 = new Vector3()
/** Whether a socket is level with the start (its up the start's up): a jump is laid only there. */
export function levelSocket(m: Matrix4): boolean {
  const e = m.elements
  su3.set(e[4], e[5], e[6]); sv3.set(e[8], e[9], e[10])
  return su3.y > 1 - 1e-9 && Math.abs(sv3.y) < 1e-9
}

/** Each socket's connector, as socketsOf: the kit's own, or the other kit's past an adapter. */
export function socketConns(b: TrackBuild): KitId[] {
  const out: KitId[] = [b.kit]
  for (const st of b.steps) {
    const was = out[out.length - 1]
    const item = st.id === FIT ? undefined : paletteItem(b.kit, st.id)
    out.push(item ? itemConn(item, itemKit(b.kit, st.id), !!st.flip).out : was)
  }
  return out
}

/**
 * Whether a palette item may be laid on a socket: its entry the socket's connector (`conn`) and, laid in place of a
 * piece, its exit the next one's (`next`); a jump only where the socket is level.
 */
export function fitsSocket(item: PaletteItem, m: Matrix4, conn?: KitId, next?: KitId, kit?: KitId, flip = false): boolean {
  if (item.parts.some((q) => 'gap' in q) && !levelSocket(m)) return false
  if (conn === undefined) return true
  const c = itemConn(item, kit ?? conn, flip)
  return c.in === conn && (next === undefined || (c.out === next && !item.end))
}
