/**
 * mossCourse.ts - PREVIEW ONLY: the Mossweave test course. `?mosscourse=1` on a preview build or localhost lays one
 * lane for every case of the Mossweave rule sheet the owner approved (2026-12-26), side by side, so every case can be
 * walked without placing a block. Never on production, whatever is asked.
 *
 * You start at the first lane's start, facing down it (+z). The other lanes lie round it on one rock floor, in three
 * rows of five (LANE_GAP apart along x, ROW_GAP along z), so you can walk from one to the next. `&mossrow=<lane>` (a
 * lane's name below, such as 4b) starts you at that lane instead, with the others round it. All of it lies within 32
 * blocks of where you stand: the blocks this page holds reach no further for certain (lib/terrain/world.ts RING).
 *
 * LOCAL ONLY, as the vines demo was: the blocks are written straight into the world this page holds (world.ts setCs):
 * no placement, no log, no row, nothing in the bag, no event. A device that opens the course publishes nothing of its
 * own from then on (lib/swarm/swarmGrant.ts markSwarmHeld). It is not remembered: only a page opened with the switch
 * has it.
 */

import { previewHost } from '../blueprint/devGrant'
import { markSwarmHeld } from '../swarm/swarmGrant'

const MOSS = 71, ROCK = 1

export type CourseCell = readonly [x: number, y: number, z: number, id: number]
/** One lane: its name (the sheet's row it is for), the sheet's rows it shows, what to do in it, and its blocks from its own start (y 0 is the cell your feet are in). */
export interface Lane { name: string; rows: readonly number[]; walk: string; blocks: () => CourseCell[] }

/** A box of one block, both ends included. */
function box(out: CourseCell[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, id: number): void {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) out.push([x, y, z, id])
}
const lane = (name: string, rows: readonly number[], walk: string, build: (out: CourseCell[]) => void): Lane => ({ name, rows, walk, blocks: () => { const out: CourseCell[] = []; build(out); return out } })

/** How far apart the lanes' starts are, along x; and the rows of lanes, along z. */
export const LANE_GAP = 11
export const ROW_GAP = 17
/** The ground each lane stands on and the air it clears, from its own start: x, z, and how high. */
export const LANE_BOX = { x0: -5, x1: 5, z0: -3, z1: 13, top: 9 } as const

export const LANES: readonly Lane[] = [
  lane('1', [12, 1, 14], 'Walk into the block: the wall takes you. Up it, over the top edge, across, over the far edge, down, and out onto the ground.', (o) => box(o, -2, 2, 0, 3, 4, 7, MOSS)),
  lane('2', [2], 'A wall one block thick, nothing behind: up it, over onto its top, and over again down the far face.', (o) => box(o, -2, 2, 0, 3, 4, 4, MOSS)),
  lane('3', [3], 'The same wall with taller rock right behind it: up it and over onto its one-wide top, still caught.', (o) => { box(o, -2, 2, 0, 3, 4, 4, MOSS); box(o, -2, 2, 0, 5, 5, 5, ROCK) }),
  lane('4a', [10, 4], 'A slab one block high: a step up onto it, across, and over its far edge with the ground one lower; then out onto the ground.', (o) => box(o, -2, 2, 0, 0, 3, 6, MOSS)),
  lane('4b', [11, 4], 'A block two high: the wall takes you. Over the top, across, and over the far edge with the ground two lower.', (o) => box(o, -2, 2, 0, 1, 4, 7, MOSS)),
  lane('5', [10, 5], 'Mossweave stairs: up a step, up another, then down a step with Mossweave one lower: no turn, still caught.', (o) => { box(o, -2, 2, 0, 0, 3, 9, MOSS); box(o, -2, 2, 1, 1, 5, 7, MOSS) }),
  lane('6', [13, 6], 'From a Mossweave floor into a face two high: it takes you. Over the top, and over the far edge with Mossweave two lower: down the side onto it.', (o) => { box(o, -2, 2, 0, 0, 3, 10, MOSS); box(o, -2, 2, 1, 2, 5, 7, MOSS) }),
  lane('7', [7, 19], 'A wall that carries on in rock: it stops you where the Mossweave ends, still caught. Tap CAUGHT to let go.', (o) => { box(o, -2, 2, 0, 2, 4, 4, MOSS); box(o, -2, 2, 3, 6, 4, 4, ROCK) }),
  lane('8', [8], 'A Mossweave floor that carries on flat in rock: you walk on, and it lets go.', (o) => { box(o, -2, 2, 0, 0, 3, 5, MOSS); box(o, -2, 2, 0, 0, 6, 8, ROCK) }),
  lane('15', [15], 'A wall on your right: strafe sideways into it. It takes you as if walked into face first.', (o) => box(o, 3, 3, 0, 3, -2, 6, MOSS)),
  lane('16', [16], 'A wide slab: walk over its far edge at a slant. More toward the edge than along it takes you over; mostly along it holds you.', (o) => box(o, -4, 4, 0, 0, 3, 9, MOSS)),
  lane('17', [17], 'A Mossweave ceiling: stand under it and jump. It takes you, and you walk upside down.', (o) => box(o, -2, 2, 3, 3, 1, 6, MOSS)),
  // Two blocks, side by side: one Mossweave with none of its own beside it is a low pad, not a block (craft/cells.ts mossAlone).
  lane('21', [21, 17], 'A lone piece floating over the ground, one block deep: jump up into it from under, then walk all the way round it, every edge.', (o) => box(o, 0, 1, 3, 3, 2, 2, MOSS)),
]

/** The places lanes stand at, as [column, row] from where you start: yours first, then the rest of your row, the row ahead, the row behind. */
const PLACES: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0], [0, 1], [1, 1], [-1, 1], [2, 1], [-2, 1], [0, -1], [1, -1], [-1, -1], [2, -1], [-2, -1]]
/** Where lane `i` starts, from where you start, when you start at lane `start`: that lane is where you stand, the others follow round it in the sheet's order. */
export function laneStart(i: number, start = 0): readonly [number, number, number] {
  const [col, row] = PLACES[(i - start + LANES.length) % LANES.length]
  return [col * LANE_GAP, 0, row * ROW_GAP]
}
/** The ground the whole course stands on, from where you start: x and z, both ends included. */
export const COURSE_BOX = { x0: -2 * LANE_GAP + LANE_BOX.x0, x1: 2 * LANE_GAP + LANE_BOX.x1, z0: -ROW_GAP + LANE_BOX.z0, z1: ROW_GAP + LANE_BOX.z1 } as const

/** Every block of the course, from where you start at lane `start`: the lanes' own, and nothing of the ground. */
export function courseCells(start = 0): CourseCell[] {
  return LANES.flatMap((l, i) => { const [ox, , oz] = laneStart(i, start); return l.blocks().map(([x, y, z, id]): CourseCell => [x + ox, y, z + oz, id]) })
}

/** Whether this page was opened with the course's switch on a preview. Never production. */
export function mossCourseOn(): boolean {
  try { return previewHost() && typeof location !== 'undefined' && new URLSearchParams(location.search).get('mosscourse') === '1' } catch { return false }
}
/** The lane the page asked to start at (`mossrow`), as its place in LANES; the first when none or unknown. */
export function mossCourseLane(search: string = typeof location !== 'undefined' ? location.search : ''): number {
  try { return Math.max(0, LANES.findIndex((l) => l.name === new URLSearchParams(search).get('mossrow'))) } catch { return 0 }
}

/** The part of a world the course writes to. */
export interface CourseWorld {
  setCs: (dx: number, dy: number, dz: number, id: number) => unknown
  blockCs: (dx: number, dy: number, dz: number) => number
}

/** Lay the course with lane `start` beginning at `at` (cs offsets): its ground, the air over it, and its blocks. How many cells it changed. */
export function layMossCourse(world: CourseWorld, at: readonly [number, number, number], start = 0): number {
  const [hx, hy, hz] = at
  const blocks = new Map(courseCells(start).map((c) => [`${c[0]},${c[1]},${c[2]}`, c[3]]))
  let n = 0
  for (let z = COURSE_BOX.z0; z <= COURSE_BOX.z1; z++) for (let x = COURSE_BOX.x0; x <= COURSE_BOX.x1; x++) {
    if (world.setCs(hx + x, hy - 1, hz + z, ROCK)) n++
    for (let y = 0; y <= LANE_BOX.top; y++) if (world.setCs(hx + x, hy + y, hz + z, blocks.get(`${x},${y},${z}`) ?? 0)) n++
  }
  return n
}
/** Whether the course still stands with lane `start` at `at`: one block of every lane. */
export function courseStands(world: CourseWorld, at: readonly [number, number, number], start = 0): boolean {
  return LANES.every((l, i) => { const [ox, , oz] = laneStart(i, start), [x, y, z, id] = l.blocks()[0]; return world.blockCs(at[0] + ox + x, at[1] + y, at[2] + oz + z) === id })
}

let started = false
/**
 * On a page opened with the switch: go into the blocks, wait for them, lay the course where you stand with GRAVITY on,
 * and lay it again whenever the world is drawn over it (what others shared there coming in). Nothing on any other page.
 */
export async function startMossCourse(): Promise<void> {
  if (started || !mossCourseOn()) return
  started = true
  // From here this device publishes nothing of its own (TERRAIN layers, the inventory record, the MINING record).
  markSwarmHeld()
  const start = mossCourseLane()
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const [pad, t, w, look] = await Promise.all([import('../../store/padMode'), import('../../store/useTerrain'), import('../../store/useWalk'), import('../walkLook')])
  let at: [number, number, number] | null = null
  let ready = false
  for (let i = 0; i < 600; i++) {
    await wait(i < 4 ? 2500 : 1000)
    const s = t.terrainSession
    if (!s) { if (i % 4 === 0) { try { pad.enterTerrainMode({ noFall: true }) } catch { /* asked again */ } } continue }
    at ??= t.offsetOf(s, t.headNow())
    // A chunk the course reaches that holds no blocks yet is open air here, for this page alone.
    const cx = (v: number): number => Math.floor(v / 32)
    for (let x = cx(at[0] + COURSE_BOX.x0); x <= cx(at[0] + COURSE_BOX.x1); x++) for (let y = cx(at[1] - 1); y <= cx(at[1] + LANE_BOX.top); y++) for (let z = cx(at[2] + COURSE_BOX.z0); z <= cx(at[2] + COURSE_BOX.z1); z++) {
      const slot = s.world.slotAt(x, y, z)
      if (slot && !slot.blocks) { const air = new Uint8Array(32768); s.world.setBlocks(slot.key, air, air.slice()) }
    }
    if (!courseStands(s.world, at, start) && layMossCourse(s.world, at, start) > 0) s.version++
    // Ready to play: GRAVITY on and facing down the lane, once, when the course first stands.
    if (!ready && courseStands(s.world, at, start)) { ready = true; try { w.useWalk.getState().setGravity(true); look.faceWalkToward({ x: 0, y: 0, z: 1 }) } catch { /* the owner's button and thumb do it */ } }
  }
}
