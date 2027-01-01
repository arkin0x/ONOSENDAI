/**
 * blockLab.ts - PREVIEW ONLY: the blocks lab (placed materials read as blocks, owner's ruling 2026-12-31). `?blocklab=1`
 * on a preview build or localhost lays, round where you stand, one station for every material (one alone, a 3 by 3
 * wall and a row of four; the Lens also lit on glowing blocks) and the Brawler built of them, whole and its widest layer
 * alone, so every case can be seen and walked round without placing a block. Never on production, whatever is asked.
 *
 * You stand at your station's start facing it, toward -z, so you see each block's cut-corner side (+x +y +z: a Darkglass
 * block's cut). The lab below is written from your side (y 0 the cell your feet are in, z away from you, x to your right)
 * and laid turned round. `&blockrow=<station>` (a name below, such as lens or brawler) starts you at that one, the
 * others round it in two rows; `&blockback=6` stands you that many blocks further back, and `&blockshift=5` that many
 * to the left (the lab laid to your right). All of it lies within 32 blocks of where you stand (lib/terrain/world.ts
 * RING).
 *
 * LOCAL ONLY, as the Mossweave course is (mossCourse.ts): the blocks are written straight into the world this page holds
 * (world.ts setCs): no placement, no log, no row, nothing in the bag, no event. A device that opens the lab publishes
 * nothing of its own from then on (lib/swarm/swarmGrant.ts markSwarmHeld). It is not remembered.
 */

import { previewHost } from '../blueprint/devGrant'
import { markSwarmHeld } from '../swarm/swarmGrant'
import { BRAWLER_BUILD } from '../ships/brawlerRecipe'

const ROCK = 1, GLOW = 42
export type LabCell = readonly [x: number, y: number, z: number, id: number]
export interface Station { name: string; cells: () => LabCell[] }

function box(out: LabCell[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, id: number): void {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) out.push([x, y, z, id])
}
/** One material's station: one alone, a 3 by 3 wall, a row of four, from the station's start (y 0 is the cell your feet are in). */
function material(name: string, id: number, more?: (out: LabCell[]) => void): Station {
  return { name, cells: () => { const o: LabCell[] = []; box(o, -5, -5, 0, 0, 5, 5, id); box(o, -2, 0, 0, 2, 6, 6, id); box(o, 2, 5, 0, 0, 5, 5, id); more?.(o); return o } }
}
/** The Brawler's cells from its recipe, nose toward you, `layers` of its five (ground up). */
function brawler(name: string, layers: readonly number[]): Station {
  const a = BRAWLER_BUILD, [sx, sy, sz] = a.size
  return { name, cells: () => {
    const o: LabCell[] = []
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
      const id = a.cells[x + sx * (z + sz * y)]
      if (id && layers.includes(y)) o.push([x - (sx >> 1), y - layers[0], z + 2, id])
    }
    return o
  } }
}

export const STATIONS: readonly Station[] = [
  material('hullplate', 64), material('chromeblade', 65), material('darkglass', 66), material('strut', 67), material('coil', 68),
  material('thruster', 69),
  // The Lens: dark alone and as a wall; lit as a row on glowing blocks, and one lit behind the dark one.
  material('lens', 70, (o) => { box(o, 2, 5, 0, 0, 5, 5, GLOW); box(o, 2, 5, 1, 1, 5, 5, 70); box(o, -5, -5, 0, 0, 8, 8, GLOW); box(o, -5, -5, 1, 1, 8, 8, 70) }),
  material('mossweave', 71),
  brawler('brawler', [0, 1, 2, 3, 4]), brawler('brawler-layer2', [1]),
]

/** How far apart the stations' starts are, along x; and the rows, along z. */
export const STATION_GAP = 13
export const ROW_GAP = 18
/** The ground each station stands on and the air it clears, from its own start. */
export const STATION_BOX = { x0: -6, x1: 6, z0: -3, z1: 14, top: 7 } as const
/** Where the stations stand, as [column, row] from where you start: yours first, then the rest of your row, then the row behind you (so nothing stands behind the one you face). */
const PLACES: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0], [0, -1], [1, -1], [-1, -1], [2, -1], [-2, -1]]
export function stationStart(i: number, start = 0): readonly [number, number, number] {
  const [col, row] = PLACES[(i - start + STATIONS.length) % STATIONS.length]
  return [col * STATION_GAP, 0, row * ROW_GAP]
}
export const LAB_BOX = { x0: -2 * STATION_GAP + STATION_BOX.x0, x1: 2 * STATION_GAP + STATION_BOX.x1, z0: STATION_BOX.z0 - ROW_GAP, z1: STATION_BOX.z1 } as const

/** Every block of the lab, from where you start at station `start`; a station's later block in a cell over its earlier one. */
export function labCells(start = 0): LabCell[] {
  const m = new Map<string, LabCell>()
  STATIONS.forEach((s, i) => { const [ox, , oz] = stationStart(i, start); for (const [x, y, z, id] of s.cells()) m.set(`${x + ox},${y},${z + oz}`, [x + ox, y, z + oz, id]) })
  return [...m.values()]
}

/** Whether this page was opened with the lab's switch on a preview. Never production. */
export function blockLabOn(): boolean {
  try { return previewHost() && typeof location !== 'undefined' && new URLSearchParams(location.search).get('blocklab') === '1' } catch { return false }
}
/** The station the page asked to start at (`blockrow`), as its place in STATIONS; the first when none or unknown. */
export function blockLabStation(search: string = typeof location !== 'undefined' ? location.search : ''): number {
  try { return Math.max(0, STATIONS.findIndex((s) => s.name === new URLSearchParams(search).get('blockrow'))) } catch { return 0 }
}

const askedInt = (search: string, name: string, lo: number, hi: number): number => {
  try { return Math.min(hi, Math.max(lo, Math.round(Number(new URLSearchParams(search).get(name) ?? 0) || 0))) } catch { return 0 }
}
/** How many blocks further ahead the lab is laid (`blockback`, -3 to 8): more of a station in view, or (below 0) a phone closer in. */
export function blockLabBack(search: string = typeof location !== 'undefined' ? location.search : ''): number { return askedInt(search, 'blockback', -3, 8) }
/** How many blocks to the right the lab is laid (`blockshift`, -6 to 6): a narrow phone faces the lone block (5), the wall (1) or the row (-3). */
export function blockLabShift(search: string = typeof location !== 'undefined' ? location.search : ''): number { return askedInt(search, 'blockshift', -6, 6) }

export interface LabWorld {
  setCs: (dx: number, dy: number, dz: number, id: number) => unknown
  blockCs: (dx: number, dy: number, dz: number) => number
}

/** Lay the lab with station `start` beginning at `at` (cs offsets): its ground (running `behind` blocks further back), the air over it, and its blocks. How many cells it changed. */
export function layBlockLab(world: LabWorld, at: readonly [number, number, number], start = 0, behind = 0): number {
  const [hx, hy, hz] = at
  const blocks = new Map(labCells(start).map((c) => [`${c[0]},${c[1]},${c[2]}`, c[3]]))
  let n = 0
  for (let z = LAB_BOX.z0 - behind; z <= LAB_BOX.z1; z++) for (let x = LAB_BOX.x0; x <= LAB_BOX.x1; x++) for (let y = -1; y <= STATION_BOX.top; y++) {
    if (world.setCs(hx + x, hy + y, hz + z, blocks.get(`${x},${y},${z}`) ?? (y < 0 ? ROCK : 0))) n++
  }
  return n
}
/** Whether your station (`start`) still stands at `at`: every block of it. The far ones may lie past the blocks a page holds. */
export function labStands(world: LabWorld, at: readonly [number, number, number], start = 0): boolean {
  const own = new Map(STATIONS[start].cells().map((c) => [`${c[0]},${c[1]},${c[2]}`, c]))
  return [...own.values()].every(([x, y, z, id]) => world.blockCs(at[0] + x, at[1] + y, at[2] + z) === id)
}

let started = false
/** On a page opened with the switch: go into the blocks, lay the lab where you stand, face your station, and lay it again whenever the world is drawn over it. Nothing on any other page. */
export async function startBlockLab(): Promise<void> {
  if (started || !blockLabOn()) return
  started = true
  markSwarmHeld()
  const start = blockLabStation(), back = blockLabBack(), shift = blockLabShift()
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const [pad, t, look] = await Promise.all([import('../../store/padMode'), import('../../store/useTerrain'), import('../walkLook')])
  let at: [number, number, number] | null = null
  let ready = false
  for (let i = 0; i < 600; i++) {
    await wait(i < 4 ? 2500 : 1000)
    const s = t.terrainSession
    if (!s) { if (i % 4 === 0) { try { pad.enterTerrainMode({ noFall: true }) } catch { /* asked again */ } } continue }
    if (!at) { const h = t.offsetOf(s, t.headNow()); at = [h[0] - shift, h[1], h[2] - back] }
    const cx = (v: number): number => Math.floor(v / 32)
    for (let x = cx(at[0] - LAB_BOX.x1); x <= cx(at[0] - LAB_BOX.x0); x++) for (let y = cx(at[1] - 1); y <= cx(at[1] + STATION_BOX.top); y++) for (let z = cx(at[2] - LAB_BOX.z1); z <= cx(at[2] - LAB_BOX.z0 + back); z++) {
      const slot = s.world.slotAt(x, y, z)
      if (slot && !slot.blocks) { const air = new Uint8Array(32768); s.world.setBlocks(slot.key, air, air.slice()) }
    }
    // Turned round about where it is laid: x and z both the other way.
    const o = at, w = s.world, turned: LabWorld = { setCs: (x, y, z, id) => w.setCs(2 * o[0] - x, y, 2 * o[2] - z, id), blockCs: (x, y, z) => w.blockCs(2 * o[0] - x, y, 2 * o[2] - z) }
    if (!labStands(turned, at, start) && layBlockLab(turned, at, start, back) > 0) s.version++
    if (!ready && labStands(turned, at, start)) { ready = true; try { look.faceWalkToward({ x: 0, y: 0, z: -1 }) } catch { /* the owner turns */ } }
  }
}
