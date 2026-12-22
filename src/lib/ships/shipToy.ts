/**
 * shipToy.ts - a ship as its blueprint's prize, until LOOK's own model is
 * wired in: the kind's recipe drawn as it is built, one small cube a block,
 * each in its block's colour (lib/terrain/blocks.ts). Used for the card's
 * pictures (lib/blueprint/prizeViews.ts geometryImages) and the toy that
 * waits where the build was smashed (scene/PrizeToys.tsx).
 */

import { blockKind } from '../terrain/blocks'
import type { ToyGeometry } from '../blueprint/toyModel'
import type { ShipKind } from './shipDef'

const srgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** A cube's 12 triangles, corners by bit (x, y, z), wound outward. */
const CUBE: ReadonlyArray<readonly [number, number, number]> = [
  [0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5],
]

/**
 * The kind's recipe as a prize geometry, in render axes (world with Z negated, as lib/swarm/missileModel.ts): centred
 * on its box, one unit a block, the nose (+Z in the world) toward render -Z.
 */
export function shipToyGeometry(kind: ShipKind): ToyGeometry {
  const positions: number[] = []
  const colors: number[] = []
  // A kind whose recipe is not held here has no cubes: its toy is its own model (lib/ships/looks.ts).
  const recipe = kind.recipe
  if (!recipe) return { positions: new Float32Array(0), colors: new Float32Array(0), index: [] }
  const [sx, sy, sz] = recipe.size
  recipe.cells.forEach((id, i) => {
    if (!id) return
    const x = i % sx, z = Math.floor(i / sx) % sz, y = Math.floor(i / (sx * sz))
    const c = srgb(blockKind(id)?.color ?? '#888888')
    for (const tri of CUBE) for (const corner of tri) {
      const wx = x + (corner & 1) - sx / 2, wy = y + ((corner >> 1) & 1) - sy / 2, wz = z + ((corner >> 2) & 1) - sz / 2
      positions.push(wx, wy, -wz)
      colors.push(c[0], c[1], c[2])
    }
  })
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), index: Array.from({ length: positions.length / 3 }, (_, i) => i) }
}
