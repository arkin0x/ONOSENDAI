/**
 * stack.ts - the test courses stacked one over another, all at once (owner, 2026-12-31: "build the glassworks course
 * above the meridian course" and "build the gauntlet below the meridian track. then i can test all 3"). LOCAL ONLY, as
 * every course is: drawn on this device behind a preview's `?track=1`, nothing published, nothing placed in the world.
 *
 * | Level | Course | Where |
 * |---|---|---|
 * | above | THE GLASSWORKS | its lowest point (the Drop's catch road, every tube's underside) at least CLEAR_G over The Meridian's highest (the loop's top) |
 * | middle | THE MERIDIAN | where it is laid: you stand on its start line |
 * | below | THE GAUNTLET | its highest point (the top of the Drill Spire) at least CLEAR_G under The Meridian's lowest |
 *
 * Each course's start gate stands straight over (or under) The Meridian's, the same way, so a hop or a flight straight
 * up or down from one start line finds the next. Every level a whole 32 g, on the kit's grid. Each course keeps its own
 * gate, its own lap timer and its own best lap (lib/track/lap.ts, by its id).
 *
 * The pieces of all three are one list (placed indices run on from one course to the next), so a rider is on one list
 * and the near-track lookup (lib/track/surface.ts CourseIndex) finds any of them by segment, whichever course it is.
 */

import { Matrix4 } from 'three'
import { GAUNTLET, GLASSWORKS, GLASSWORKS_IN, MERIDIAN, layCourse, shiftPlaced, type Course, type CourseDef, type Placed } from './course'
import { sectionOf, sectionPoint, edgeL, edgeR, type Section } from './pieces'
import { TIDEWAY } from './hoverKit'
import { undertowOn } from '../ships/undertow/flag'
import { buildCourseDef } from './builder/build'
import { READY_MADE, importTrack } from './builder/share'

/** The least clear space between two levels, gibsons (owner: room to hop or fly between them). */
export const CLEAR_G = 128

export interface Stack {
  /** The courses, top to bottom as laid: their pieces at their own indices (each course's own list). */
  courses: Course[]
  /** Every piece of every course, one list: what a rider rides (lib/track/follow.ts). */
  placed: Placed[]
  /** Where each course's pieces start in that list. */
  offset: Record<string, number>
  /** The lowest and highest the road goes, any course. */
  minY: number
  maxY: number
}

const sec: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }
const sp = new Float64Array(6)

/** Everything a course's slabs reach, every face (the deck, its curls, its underside, its column), course space. */
export function courseBox(c: { placed: readonly Placed[] }): { lo: [number, number, number]; hi: [number, number, number] } {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const put = (x: number, y: number, z: number): void => { lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); lo[2] = Math.min(lo[2], z); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); hi[2] = Math.max(hi[2], z) }
  for (const pl of c.placed) {
    for (let i = 0; i < pl.n; i++) {
      sectionOf(pl.sec, i, sec)
      const eL = edgeL(sec), eR = edgeR(sec), N = 24
      for (let j = 0; j <= N; j++) {
        sectionPoint(sec, eL + ((eR - eL) * j) / N, sp)
        for (const t of [0, -sec.th]) {
          const x = sp[0] + sp[2] * t, y = sp[1] + sp[3] * t, o = i * 3
          put(pl.p[o] + pl.R[o] * x + pl.U[o] * y, pl.p[o + 1] + pl.R[o + 1] * x + pl.U[o + 1] * y, pl.p[o + 2] + pl.R[o + 2] * x + pl.U[o + 2] * y)
        }
      }
    }
    const col = pl.def.column
    if (col) {
      // The column: its axis `z` forward of the piece's start, from a point 72 under it to its dome.
      const m = pl.M.elements
      for (const [x, y, z] of [[-col.r, -72, -col.z - col.r], [col.r, col.top + col.r, -col.z + col.r], [col.r, -72, -col.z + col.r], [-col.r, col.top + col.r, -col.z - col.r]]) {
        put(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])
      }
    }
  }
  return { lo, hi }
}

/** The arches over a start gate stand this high over its deck: counted in a course's highest point. */
export const GATE_ARCH_G = 26

const up32 = (y: number): number => Math.ceil(y / 32) * 32
const down32 = (y: number): number => Math.floor(y / 32) * 32

let stack: Stack | null = null
let stackIn: Stack | null = null

/** The three courses laid as one stack (`insideBraid`: The Glassworks with THE BRAID (INSIDE) swapped in). Laid once. */
export function trackStack(insideBraid = false): Stack {
  const got = insideBraid ? stackIn : stack
  if (got) return got
  // UNDERTOW's preview (lib/ships/undertow/flag.ts): THE TIDEWAY (lib/track/hoverKit.ts) with WRACKLINE over it.
  if (undertowOn()) {
    const out = hoverStack()
    if (insideBraid) stackIn = out
    else stack = out
    return out
  }
  const mer = layCourse(MERIDIAN)
  const mb = courseBox(mer)
  const gwDef = insideBraid ? GLASSWORKS_IN : GLASSWORKS
  const gw0 = courseBox(layCourse(gwDef)), ga0 = courseBox(layCourse(GAUNTLET))
  const gwY = up32(mb.hi[1] + CLEAR_G - gw0.lo[1])
  const gaY = down32(mb.lo[1] - CLEAR_G - Math.max(ga0.hi[1], GATE_ARCH_G))
  const gw = layCourse(gwDef, new Matrix4().makeTranslation(0, gwY, 0))
  const ga = layCourse(GAUNTLET, new Matrix4().makeTranslation(0, gaY, 0))
  const courses = [gw, mer, ga]
  const placed: Placed[] = [], offset: Record<string, number> = {}
  for (const c of courses) {
    offset[c.def.id] = placed.length
    for (const pl of c.placed) placed.push(shiftPlaced(pl, offset[c.def.id]))
  }
  const out: Stack = { courses, placed, offset, minY: Math.min(...courses.map((c) => c.minY)), maxY: Math.max(...courses.map((c) => c.maxY)) }
  if (insideBraid) stackIn = out
  else stack = out
  return out
}

/** The clear air between THE TIDEWAY and WRACKLINE over it, gibsons: CLEAR_G and a hovercraft's jump and fall on top. */
export const HOVER_CLEAR_G = CLEAR_G + 64

/** WRACKLINE, the track builder's ready-made hard course (lib/track/builder/share.ts READY_MADE), as a course of its own: `wrackline`. */
export function wracklineDef(): CourseDef {
  const r = importTrack(READY_MADE.find((q) => q.name === 'WRACKLINE')!.text)
  if (!r.ok) throw new Error(`WRACKLINE: ${r.error}`)
  return { ...buildCourseDef(r.build).def, id: 'wrackline', name: 'WRACKLINE' }
}

/**
 * UNDERTOW's stack (owner, 2027-01-01: "put it above the current hover course"): WRACKLINE's start gate straight over
 * THE TIDEWAY's, the same way, its lowest point (the fallaway's foot, every wall) at least HOVER_CLEAR_G over THE
 * TIDEWAY's highest (the corkscrew's top, the gate's arch), on a whole 32 g. Each keeps its own gate, laps and best.
 * `&course=wrackline` starts you on it; otherwise THE TIDEWAY, and WRACKLINE's gate is straight over your head.
 */
export function hoverStack(): Stack {
  const tw = layCourse(TIDEWAY)
  const wDef = wracklineDef()
  const tb = courseBox(tw), wb = courseBox(layCourse(wDef))
  const wY = up32(Math.max(tb.hi[1], GATE_ARCH_G) + HOVER_CLEAR_G - wb.lo[1])
  const wr = layCourse(wDef, new Matrix4().makeTranslation(0, wY, 0))
  const courses = [wr, tw]
  const placed: Placed[] = [], offset: Record<string, number> = {}
  for (const c of courses) {
    offset[c.def.id] = placed.length
    for (const pl of c.placed) placed.push(shiftPlaced(pl, offset[c.def.id]))
  }
  return { courses, placed, offset, minY: Math.min(...courses.map((c) => c.minY)), maxY: Math.max(...courses.map((c) => c.maxY)) }
}

/** The course a piece of the stack is on. */
export function courseOf(s: Stack, piece: number): Course {
  const id = s.placed[piece]?.course
  return s.courses.find((c) => c.def.id === id) ?? s.courses[0]
}

/** A course's start gate, checkpoints, as indices in the stack's one list. */
export function stackGate(s: Stack, c: Course): number { return c.gate + s.offset[c.def.id] }
export function stackChecks(s: Stack, c: Course): number[] { return c.checks.map((k) => k + s.offset[c.def.id]) }
