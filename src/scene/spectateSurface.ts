/**
 * spectateSurface.ts - the Mossweave wall or ceiling the avatar you spectate stands on, read off the blocks round it,
 * for when live state has nothing to say of them (owner, 2027-01-01: a spectator far away saw him upright with his head
 * in the Mossweave ceiling he stood on upside down).
 *
 * A walk's down is never published (store/mossCaught.ts), and a player alone in a room sends no live messages (the
 * DECK "Live state" §5), so their chain position is all a spectator has. Cyberspace TV reads the same thing off the
 * same kind of blocks (lib/tv/tapeFacing.ts tapeUp): this is that rule, over the blocks drawn round a far focus
 * (scene/FarTerrain.tsx, store/useTvTerrain.ts tvTerrainVoxels), else your own field where it holds them.
 */

import { tapeUp, tvBlocksNear } from '../lib/tv/tapeFacing'
import type { BlockNear } from '../lib/materials/mossWalls'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import type { AxisDirection, Position } from '../lib/space'
import { tvTerrainVoxels } from '../store/useTvTerrain'
import { terrainSession } from '../store/useTerrain'

/** The block in the cell `p` of plane `plane` from your own field: its id, or -1 where the field does not hold it. */
function ownBlock(p: Position, plane: number): number {
  const s = terrainSession
  if (!s || s.plane !== plane) return -1
  const slot = s.world.slotByKey(chunkKey(chunkOf(p.x, p.y, p.z, plane)))
  if (!slot?.blocks) return -1
  const o = s.world.origin
  return s.world.blockCs(Number(p.x - o.x), Number(p.y - o.y), Number(p.z - o.z))
}

/** The blocks round `cell` in plane `plane`: the far focus's where they are read, else your own field's, else -1. */
export function blocksNear(cell: Position, plane: number): BlockNear {
  const far = tvBlocksNear(tvTerrainVoxels, cell, plane)
  return (dx, dy, dz) => {
    const id = far(dx, dy, dz)
    return id >= 0 ? id : ownBlock({ x: cell.x + BigInt(dx), y: cell.y + BigInt(dy), z: cell.z + BigInt(dz) }, plane)
  }
}

/**
 * The up of a spectated avatar after the move `move` (where it was, where it is), in plane `plane`: the way out of the
 * Mossweave wall or ceiling it ends on, or null on the ground, off Mossweave or where no blocks are read there.
 * `read` is where the blocks come from (blocksNear in the app).
 */
export function spectatedUp(move: readonly [Position, Position] | null, plane: number, read: (cell: Position, plane: number) => BlockNear = blocksNear): AxisDirection | null {
  if (!move) return null
  return tapeUp([move[0], move[1]], { to: read(move[1], plane), from: read(move[0], plane) })
}
