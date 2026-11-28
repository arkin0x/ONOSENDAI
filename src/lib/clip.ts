/**
 * clip.ts - where a cyberspace region lands in a shard's own frame.
 *
 * The clipping itself is the format's, and lives in sno-core/clip: a shard
 * hidden at height h is sealed to one aligned cube of side 2^h, and the part
 * of the shape outside that cube is simply not drawn, because the region is
 * the thing the key opens and what the key opens ends at the region's walls.
 * That is plane clipping against six faces and it knows nothing about
 * cyberspace.
 *
 * What is left here is the one thing that does: turning an aligned cube of
 * cyberspace coordinates into the box the clipper wants, which needs a
 * position, a zoom and a view frame. Re-exported alongside it so a caller
 * still reaches the clipper and the box through one module.
 */

export { boxContains, clipMesh, clipPoints, type Box, type Mesh } from 'sno-core/clip'

import type { Box } from 'sno-core/clip'
import type { Position, ViewAxes } from './space'

/**
 * The region cube of side 2^height that contains `at`, in the frame of a
 * shard placed at `at` with model units of 2^unit gibsons.
 *
 * The shard's group sits where shardOrigin draws it, at its gibson's low
 * corner in its own frame, (x, y, z + 1), at every zoom, so that world point
 * is the frame's origin and the zoom does not enter into it. Which part of a shard lies inside its
 * bag's region is a fact about the data, and now it is drawn as one: the same
 * box, the same cut, the same shape at every zoom. It used to be measured from
 * the frame of the zoom's cell, where the shard was snapped, and once a cell
 * was larger than the region the snap carried the shard out of its own region
 * and the clipper cut it away. A 16-gibson shard hidden off centre in a 2^4
 * region drew 7, 7, 10, 14, 6, 10, 0 and 0 triangles from 2^0 to 2^7, and
 * nothing from 2^6 while it was still about 8 px across (arkinox,
 * 2026-10-01).
 *
 * `from` is where the frame's origin sits from the coordinate `at`, in
 * gibsons along each world axis: SHARD_FRAME for a shard or a look, drawn
 * from its gibson's low corner in its own frame (space.ts shardOriginPoint,
 * DECK-0003 §1.12, 2026-11-28), and FRAME_CENTRE for a frame that starts at
 * the gibson's centre (a key's model, drawn about its item's point, and
 * WALK's walls, measured from the walker's point).
 *
 * Each render axis is one world axis with a direction, as shardOrigin maps
 * them, so a box edge on a world axis lands on its render axis at (edge minus
 * origin) over 2^unit, flipped when the axis points the other way. In render
 * space the walls fall where the region cages draw them: the item's place
 * plus (edge minus at minus from) is the edge's own place.
 *
 * The box is cut `margin` gibsons outside the walls, half a gibson unless a
 * caller asks for the walls themselves (0): the region cut (DECK-0003 §1.12).
 * It was ruled when an object's origin was drawn at its gibson's centre, so a
 * shape built on whole units (a 64 tile, a 16 room) ended on a half gibson,
 * never on a wall, and cut at the wall such a shape left a strip half a
 * gibson wide where a region met the next: arkinox's 2^12 bridge, cut where
 * its region began, stood half a gibson off a Landscape Kit meadow whose edge
 * stopped half a gibson short of the same wall (2026-11-15). Drawn from the
 * corner (2026-11-28), such a shape ends on a wall, and two of them meet there
 * whichever region holds the one that crosses; the cut is still half a gibson
 * out, as the spec has it, so a shape that crosses its wall is drawn half a
 * gibson into the next region. It is the same on all six walls, so a shape
 * centred in its region is cut evenly, and every gibson's centre stays one
 * whole gibson inside the cut. Neighbours' cuts overlap by one gibson, which
 * only shows where two regions' shapes both reach into that slab.
 */
export const REGION_CUT_MARGIN = 0.5

/**
 * Where WALK's walls are cut: a hair short of the drawn cut. A walker is a
 * point at the centre of its gibson (DECK-0003 §1.12), and the drawn cut runs
 * through the centres of the next region's first gibsons, so cut there a wall
 * from this region would hold a walker standing in the next one, by an edge
 * it barely touches. A walker is still held only where a wall is drawn. A
 * power of two, so the cut is exact in a float at every unit.
 */
export const WALK_CUT_MARGIN = 0.5 - 1 / 256

/** Where a frame's origin sits from its coordinate, in gibsons along each world axis (regionBox `from`). */
export interface FrameFrom { x: number; y: number; z: number }

/** A shard's frame (regionBox `from`): its origin at (x, y, z + 1), its gibson's low corner in its own frame (space.ts shardOriginPoint). */
export const SHARD_FRAME: FrameFrom = { x: 0, y: 0, z: 1 }

/** A frame whose origin is its gibson's centre (regionBox `from`): a key's model, and WALK's walls. */
export const FRAME_CENTRE: FrameFrom = { x: 0.5, y: 0.5, z: 0.5 }

export function regionBox(at: Position, height: number, unit: number, axes: ViewAxes, margin: number = REGION_CUT_MARGIN, from: FrameFrom = SHARD_FRAME): Box {
  const h = BigInt(height)
  const perUnit = 2 ** unit
  const min: [number, number, number] = [0, 0, 0]
  const max: [number, number, number] = [0, 0, 0]
  ;[axes.right, axes.up, axes.out].forEach((a, i) => {
    const v = at[a.axis]
    const base = (v >> h) << h
    const f = from[a.axis]
    const lo = (Number(base - v) - f - margin) / perUnit
    const hi = (Number(base + (1n << h) - v) - f + margin) / perUnit
    // Adding zero folds the -0 a flipped axis makes of a wall on the frame's origin.
    if (a.dir >= 0) { min[i] = lo; max[i] = hi } else { min[i] = -hi + 0; max[i] = -lo + 0 }
  })
  return { min, max }
}
