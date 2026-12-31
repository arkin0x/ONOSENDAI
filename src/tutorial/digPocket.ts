/**
 * digPocket.ts: where in the dig chunk the hop lands, once its ground is known (first five minutes report, 2026-12-30:
 * the survey filled the screen with a dark gray wall, though the chunk is colorful seen from outside).
 *
 * The ground of a chunk is worked out from public facts, so it is known before the survey that reveals it. This picks an
 * open cell in it that daylight reaches, and the way to face, so that when the survey is done the player looks at lit,
 * colorful blocks, the nearest within a tap. Nothing about the ground changes, nor what a survey or a block costs.
 *
 * Pure: the same ground gives the same place on every device. Null when a chunk has no such cell; the landing is then
 * tutorial/layout.ts DigChunk `stand`, as before.
 */

import { CELLS, N, idx } from '../lib/terrain/coords'
import { EMPTY, blockKind, liquid } from '../lib/terrain/blocks'
import { aroundIndex, computeLight, lightAt, lightTables } from '../lib/terrain/light'
import { raycast } from '../lib/terrain/raycast'

export interface DigPocket {
  /** Cells from the chunk's base. */
  cell: [number, number, number]
  /** The way to face, along cyberspace axes: level. */
  face: { x: number; z: number }
  /** 0 to 1: how lit, how colorful and how roomy what is ahead is, for the tests. */
  score: number
}

/** The nearest block ahead is this far, in blocks: within a tap (world.ts CURSOR_REACH 5), and not against the eye. */
const NEAR_MIN = 3
const NEAR_MAX = 4.6
/** From this far on, a block ahead leaves room: nearer counts for less, down to ROOM_LEAST against the eye. */
const ROOM = 8
const ROOM_LEAST = 0.3
/** How far a glance reaches, in blocks. */
const SIGHT = 16
/** Cells kept clear of the chunk's sides, so a step or two is not out of it. */
const INSET = 2
/** Glances, in degrees across and up: about what an upright phone and a wide screen both show. */
const ACROSS = [-30, -15, 0, 15, 30]
const UP = [-30, -15, 0, 15, 30]
const FACES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]

/** How colorful a block is: its color's spread between its strongest and weakest channel, 0 for gray. */
function colorful(id: number): number {
  const hex = blockKind(id)?.color ?? '#888888'
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return Math.max(...c) - Math.min(...c)
}

export function digPocket(blocks: Uint8Array): DigPocket | null {
  if (blocks.length !== CELLS) return null
  const around: Array<Uint8Array | null> = new Array(27).fill(null)
  around[aroundIndex(0, 0, 0)] = blocks
  // Nothing round it is surveyed as far as this knows: open, and lit.
  const light = computeLight(around, null, lightTables())
  const lit = (x: number, y: number, z: number): number => Math.min(1, Math.max(...lightAt(light, x, y, z)))
  const holds = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N
  const solid = (x: number, y: number, z: number): boolean => holds(x, y, z) && blocks[idx(x, y, z)] !== EMPTY
  const colors = new Map<number, number>()
  const colorAt = (id: number): number => { let v = colors.get(id); if (v === undefined) colors.set(id, v = colorful(id)); return v }
  const fans = FACES.map(([fx, fz]) => {
    const yaw = Math.atan2(fx, fz)
    return { fx, fz, rays: UP.flatMap((u) => ACROSS.map((a) => {
      const p = (u * Math.PI) / 180, y = yaw + (a * Math.PI) / 180
      return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)] as const
    })) }
  })
  let best: DigPocket | null = null
  // One cell in twelve is looked from: plenty to choose from, and a few hundredths of a second.
  for (let y = INSET; y < N - INSET; y += 2) for (let z = INSET + (y / 2) % 2; z < N - INSET; z += 2) for (let x = INSET + (y + z) % 3; x < N - INSET; x += 3) {
    if (solid(x, y, z) || lit(x, y, z) < 0.4) continue
    // Room to stand and turn: the cells touching it are open.
    if (solid(x, y + 1, z) || solid(x + 1, y, z) || solid(x - 1, y, z) || solid(x, y, z + 1) || solid(x, y, z - 1)) continue
    for (const { fx, fz, rays } of fans) {
      const ahead = raycast([x, y, z], [fx, 0, fz], NEAR_MAX, solid)
      if (!ahead || ahead.distance < NEAR_MIN - 0.5 || liquid(blocks[idx(...ahead.cell)])) continue
      let sum = 0
      const kinds = new Set<number>()
      for (const r of rays) {
        const hit = raycast([x, y, z], r, SIGHT, solid)
        if (!hit) continue
        const [i, j, k] = hit.cell, n = hit.normal
        kinds.add(blocks[idx(i, j, k)])
        sum += (ROOM_LEAST + (1 - ROOM_LEAST) * Math.min(1, hit.distance / ROOM)) * lit(i + n[0], j + n[1], k + n[2]) * (0.25 + 0.75 * colorAt(blocks[idx(i, j, k)]))
      }
      // Several kinds of block beat a wall of one.
      const score = (sum / rays.length) * (0.55 + 0.15 * Math.min(3, kinds.size))
      if (!best || score > best.score) best = { cell: [x, y, z], face: { x: fx, z: fz }, score }
    }
  }
  return best
}
