/**
 * blockCube.ts: how big a hyperjump block's cube is drawn, and when it gives
 * way to the marker held on screen (owner, 2026-12-11).
 *
 * "it should always look like this at any scale when selected, and I want its
 * minimum size to be a 1 gibson cube. at larger scales or wider views the cube
 * may disappear and can be replaced with the square, but its fundamental shape
 * should be the cube at small scales where individual gibsons matter. at
 * cyberspace scale, you already have the blocks visualized appropriately."
 * And: "when not selected, it should be a more golden, non-glowing cube that
 * isnt rotating, but still the same size".
 *
 * At small scales a block is a cube one cell across, never under one gibson:
 * the selected block bright yellow, glowing and spinning, the others near it
 * gold, still and unlit by the bloom, the same size (scene/StopCubes.tsx).
 * Where that cube would be under BLOCK_CUBE_MIN_PX on screen (a wide view) it
 * is replaced by the marker held at that size, the selected block's marker
 * (lib/markerSize.ts DEST_CUBE_PX), the look it had with the HYPERSPACE chip
 * open. Coarser than BLOCK_CUBE_SCALE_MAX, where the view is no longer a grid
 * of cells, up to cyberspace scale, the blocks keep the look they had: the
 * selected block the yellow marker, the others the small orange fleet marker.
 */
import { OCCUPANCY_SCALE_MAX } from '../space'
import { DEST_CUBE_PX, pixelsForCells } from '../markerSize'

/**
 * The coarsest scale a block is drawn as its cell-sized cube: the last at
 * which the scene places things in cells (lib/space.ts OCCUPANCY_SCALE_MAX).
 * Coarser, markers stand at their exact points in a continuous space, a cell
 * says nothing about a block, and the blocks keep the look they have there.
 */
export const BLOCK_CUBE_SCALE_MAX = OCCUPANCY_SCALE_MAX

/**
 * Under this many CSS pixels on screen the cell-sized cube gives way to the
 * marker: the size the selected block's marker is held at (DEST_CUBE_PX), so
 * where the cube hands over, the selected block never gets smaller on screen.
 */
export const BLOCK_CUBE_MIN_PX = DEST_CUBE_PX

/** A block cube's edge in render units (cells) at 2^`scaleExp`: one cell, never under one gibson. */
export function blockCubeSide(scaleExp: number): number {
  return Math.max(1, 2 ** -scaleExp)
}

/**
 * Whether a block `depth` render units from the eye is drawn as its
 * cell-sized cube at 2^`scaleExp` through a camera of `projScale` pixels per
 * unit at unit depth: fine enough a scale, and the cube at least
 * BLOCK_CUBE_MIN_PX on screen. Otherwise it is drawn as the marker.
 */
export function blockCubeShown(scaleExp: number, depth: number, projScale: number): boolean {
  if (scaleExp > BLOCK_CUBE_SCALE_MAX) return false
  return pixelsForCells(blockCubeSide(scaleExp), depth, projScale) >= BLOCK_CUBE_MIN_PX
}
