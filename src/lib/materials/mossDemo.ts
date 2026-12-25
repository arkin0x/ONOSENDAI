/**
 * mossDemo.ts - PREVIEW ONLY (the owner, on the vines preview: "i dont have time to build that. the demo needs to
 * include it"): `?mossdemo=1` on a preview build or localhost lays a ready-made Mossweave build beside where you
 * stand as the page opens, so the vines can be felt without placing a block. Never on production, whatever is asked.
 *
 * What it lays, from where you stand, looking along +z:
 * - a small wall to stand against, straight ahead;
 * - a big wall of 500 blocks behind it, to walk along;
 * - a dark nook to the right, roofed and closed on three sides, to see the vines take the block light.
 *
 * LOCAL ONLY. The blocks are written straight into the world this page holds (world.ts setCs): no placement, no log,
 * no row, nothing in the bag, no event. So they are solid, they catch you as Mossweave does, and a reload without the
 * switch has none of them. And a device that opens the demo publishes nothing of its own from then on, as one given
 * the materials grant does (lib/swarm/swarmGrant.ts markSwarmHeld), so nothing done among them reaches a relay.
 * It is not remembered: only a page opened with the switch has it.
 */

import { previewHost } from '../blueprint/devGrant'
import { markSwarmHeld } from '../swarm/swarmGrant'

const MOSS = 71, ROCK = 1

/** Whether this page was opened with the demo's switch on a preview. Never production. */
export function mossDemoOn(): boolean {
  try { return previewHost() && typeof location !== 'undefined' && new URLSearchParams(location.search).get('mossdemo') === '1' } catch { return false }
}

export type DemoCell = readonly [x: number, y: number, z: number, id: number]
/** The ground the demo stands on and the air it clears, from where you stand: x, z, and how high. */
export const DEMO_BOX = { x0: -14, x1: 14, z0: -3, z1: 12, top: 21 } as const

/** Every Mossweave block of the demo, from where you stand (y 0 is the cell your feet are in). */
export function demoMoss(): DemoCell[] {
  const out: DemoCell[] = []
  // The small wall, five wide and three high, three blocks ahead.
  for (let y = 0; y <= 2; y++) for (let x = -2; x <= 2; x++) out.push([x, y, 4, MOSS])
  // The big wall behind it, twenty-five wide and twenty high: 500 blocks.
  for (let y = 0; y <= 19; y++) for (let x = -12; x <= 12; x++) out.push([x, y, 10, MOSS])
  // The dark nook to the right: open only toward you, five deep, three wide and three high inside, roofed.
  for (let x = 6; x <= 11; x++) for (let z = -1; z <= 3; z++) for (let y = 0; y <= 3; y++) {
    const inside = x <= 10 && z >= 0 && z <= 2 && y <= 2
    if (!inside) out.push([x, y, z, MOSS])
  }
  return out
}
/** One block of each part: while all three stand, the demo is as it was laid. */
const MARKS: readonly DemoCell[] = [[0, 1, 4, MOSS], [0, 5, 10, MOSS], [11, 1, 1, MOSS]]

/** The part of a world the demo writes to. */
export interface DemoWorld {
  setCs: (dx: number, dy: number, dz: number, id: number) => unknown
  blockCs: (dx: number, dy: number, dz: number) => number
}

/** Lay the demo round `at` (cs offsets): its ground, the air over it, and its Mossweave. How many cells it changed. */
export function layMossDemo(world: DemoWorld, at: readonly [number, number, number]): number {
  const [hx, hy, hz] = at, moss = new Map(demoMoss().map((c) => [`${c[0]},${c[1]},${c[2]}`, c[3]]))
  let n = 0
  for (let z = DEMO_BOX.z0; z <= DEMO_BOX.z1; z++) for (let x = DEMO_BOX.x0; x <= DEMO_BOX.x1; x++) {
    if (world.setCs(hx + x, hy - 1, hz + z, ROCK)) n++
    for (let y = 0; y <= DEMO_BOX.top; y++) if (world.setCs(hx + x, hy + y, hz + z, moss.get(`${x},${y},${z}`) ?? 0)) n++
  }
  return n
}
/** Whether the demo still stands round `at`. */
export const demoStands = (world: DemoWorld, at: readonly [number, number, number]): boolean => MARKS.every(([x, y, z, id]) => world.blockCs(at[0] + x, at[1] + y, at[2] + z) === id)

let started = false
/**
 * On a page opened with the switch: go into the blocks, wait for them, lay the demo where you stand, and lay it again
 * whenever the world is drawn over it (what others shared there coming in). Nothing on any other page.
 */
export async function startMossDemo(): Promise<void> {
  if (started || !mossDemoOn()) return
  started = true
  // From here this device publishes nothing of its own (TERRAIN layers, the inventory record, the MINING record).
  markSwarmHeld()
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const [pad, t] = await Promise.all([import('../../store/padMode'), import('../../store/useTerrain')])
  let at: [number, number, number] | null = null
  for (let i = 0; i < 600; i++) {
    await wait(i < 4 ? 2500 : 1000)
    const s = t.terrainSession
    if (!s) { if (i % 4 === 0) { try { pad.enterTerrainMode({ noFall: true }) } catch { /* asked again */ } } continue }
    at ??= t.offsetOf(s, t.headNow())
    // A chunk the demo reaches that holds no blocks yet is open air here, for this page alone.
    const cx = (v: number): number => Math.floor(v / 32)
    for (let x = cx(at[0] + DEMO_BOX.x0); x <= cx(at[0] + DEMO_BOX.x1); x++) for (let y = cx(at[1] - 1); y <= cx(at[1] + DEMO_BOX.top); y++) for (let z = cx(at[2] + DEMO_BOX.z0); z <= cx(at[2] + DEMO_BOX.z1); z++) {
      const slot = s.world.slotAt(x, y, z)
      if (slot && !slot.blocks) { const air = new Uint8Array(32768); s.world.setBlocks(slot.key, air, air.slice()) }
    }
    if (!demoStands(s.world, at) && layMossDemo(s.world, at) > 0) s.version++
  }
}
