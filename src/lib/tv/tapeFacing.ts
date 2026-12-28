/**
 * tapeFacing.ts - which way an avatar on Cyberspace TV faces after a move on tape (scene/TvLayer.tsx).
 *
 * As every avatar does after a move (lib/facing.ts; arkinox, 2026-10-18: "when my avatar moves, it always faces the
 * same direction"): facing the way it went, from where it was to where it is. UPRIGHT (DECK-0003 §1.18) keeps its
 * heading on a move straight up or down the view: the last tape move that went across the view's up.
 *
 * On a Mossweave wall or ceiling (lib/materials/mossWalls.ts) the walker's up is the face's way out, not the view's,
 * and its own game draws it standing on the face (lib/facing.ts standingTurn). Nothing of that is published, so TV
 * reads it off the blocks round the move's two ends, where TERRAIN's blocks are drawn (store/useTvTerrain.ts
 * tvTerrainVoxels), and draws it the same way (the owner, 2026-12-28: "avatars walking on Mossweave must face the
 * correct direction on TV").
 */

import type { Quaternion } from 'three'
import { crossesUp, facingTurn, standingTurn, type FaceMode } from '../facing'
import { mossFaceOfMove, type BlockNear } from '../materials/mossWalls'
import type { AxisDirection, Position, ViewAxes } from '../space'
import { cellAt, newVoxelFrame, setVoxelFrame, type TvVoxels } from './terrainCamera'

/** What one avatar's facing keeps between its moves: UPRIGHT's last move across the view's up. */
export interface TapeFacing {
  level: [Position, Position] | null
}

/** The blocks round a move's two ends, when TV has them (TERRAIN's, at a block's zoom). */
export interface MoveBlocks {
  to: BlockNear
  from: BlockNear | null
}

/**
 * The turn an avatar's group carries after `move` (null: none yet) in the view `view` (its axes `axes`), for its facing
 * mode `face`; `blocks` round the move's ends where TV has them, else null. Writes UPRIGHT's kept move into `keep`.
 */
export function tapeTurn(keep: TapeFacing, view: Quaternion, axes: ViewAxes, move: [Position, Position] | null, face: FaceMode, blocks: MoveBlocks | null): Quaternion {
  // A Mossweave face has it: standing on it, whatever it wears.
  const up = tapeUp(move, blocks)
  if (up && move) return standingTurn(view, up, move)
  if (face !== 'upright') return facingTurn(axes, move, face)
  if (move && crossesUp(move[0], move[1], axes)) keep.level = move
  // A kept move counts only while it still goes across the view's up: a compass turn can make it a climb.
  const kept = keep.level && crossesUp(keep.level[0], keep.level[1], axes) ? keep.level : null
  return facingTurn(axes, kept ?? move, face)
}

/**
 * The up an avatar stands with after `move` (cyberspace, by the way the face looks), where it is not cyberspace +Y: the
 * Mossweave wall or ceiling the move ends on, read off `blocks` round its two ends; null on the ground, off Mossweave,
 * before any move or where TV has no blocks. Its feet stand on that face (scene/OtherAvatar.tsx `up`) as its turn
 * stands it there (tapeTurn).
 */
export function tapeUp(move: [Position, Position] | null, blocks: MoveBlocks | null): AxisDirection | null {
  return move && blocks ? mossFaceOfMove(blocks.to, blocks.from) : null
}

/** Cyberspace's own axes, so a voxel frame reads cells along cyberspace x, y, z. */
const CYBERSPACE: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const ZERO: readonly [number, number, number] = [0, 0, 0]

/** The blocks round `cell` in plane `plane`, from TV's voxels `v`, as a BlockNear (-1 where not read). */
export function tvBlocksNear(v: TvVoxels, cell: Position, plane: number): BlockNear {
  const f = setVoxelFrame(newVoxelFrame(), v, cell, plane, ZERO, CYBERSPACE)
  return (dx, dy, dz) => (f.ok ? cellAt(f, v, dx, dy, dz) : -1)
}
