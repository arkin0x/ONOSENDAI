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
 * The shard's group sits where itemCentre draws it, at `at` plus half a
 * gibson, at every zoom, so that world point is the frame's origin and the
 * zoom does not enter into it. Which part of a shard lies inside its bag's
 * region is a fact about the data, and now it is drawn as one: the same box,
 * the same cut, the same shape at every zoom. It used to be measured from the
 * frame of the zoom's cell, where the shard was snapped, and once a cell was
 * larger than the region the snap carried the shard out of its own region
 * and the clipper cut it away. A 16-gibson shard hidden off centre in a 2^4
 * region drew 7, 7, 10, 14, 6, 10, 0 and 0 triangles from 2^0 to 2^7, and
 * nothing from 2^6 while it was still about 8 px across (arkinox,
 * 2026-10-01).
 *
 * Each render axis is one world axis with a direction, as itemCentre maps
 * them, so a box edge on a world axis lands on its render axis at (edge minus
 * origin) over 2^unit, flipped when the axis points the other way. In render
 * space the walls fall where the region cages draw them: the item's place
 * plus (edge minus at minus half a gibson) is the edge's own place.
 *
 * The box is cut `margin` gibsons outside the walls, half a gibson unless a
 * caller asks for the walls themselves (0). An object stands on the centre of
 * its gibson, so a shape built on whole units (a 64 tile, a 16 room) ends on a
 * half gibson, never on a wall, which falls between two gibsons. Cut at the
 * wall itself, such a shape always left a strip half a gibson wide where a
 * region met the next: arkinox's 2^12 bridge, cut where its region began,
 * stood half a gibson off a Landscape Kit meadow whose edge stopped half a
 * gibson short of the same wall (2026-11-15). Half a gibson out on every side
 * moves each cut onto the plane where such shapes end, on both sides of a
 * wall, so a run of tiles crossing it meets with no strip whichever region
 * holds the tile that crosses, and a face lying on that plane is drawn (the
 * clipper keeps a point on a wall). It is the same on all six walls, so a
 * shape centred in its region is cut evenly, and every gibson's centre stays
 * one whole gibson inside the cut. Neighbours' cuts overlap by one gibson,
 * which only shows where two regions' shapes both reach into that slab.
 *
 * All of that is for a shard drawn from its gibson's centre, which is every
 * shard without the origin field. A shard whose payload says
 * `"origin": "corner"` (DECK-0003 §1.21) is drawn from its gibson's low
 * corner (space.ts shardOrigin), so a shape built on whole units ends on
 * whole gibsons, and it is cut at the walls themselves (shardCut).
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

/** A frame whose origin is its gibson's centre (regionBox `from`): a shard without the origin field, a key's model, and WALK's walls. */
export const FRAME_CENTRE: FrameFrom = { x: 0.5, y: 0.5, z: 0.5 }

/**
 * The frame of a shard whose payload says `"origin": "corner"` (regionBox
 * `from`; DECK-0003 §1.21): its origin at (x, y, z), its gibson's low
 * corner in Cyberspace's axes (space.ts shardOriginPoint).
 */
export const FRAME_CORNER: FrameFrom = { x: 0, y: 0, z: 0 }

/**
 * `from` is where the frame's origin sits from the coordinate `at`, in
 * gibsons along each world axis: FRAME_CENTRE (the default) for a frame that
 * starts at the gibson's centre, FRAME_CORNER for a shard or a look that
 * says `"origin": "corner"` (shardCut).
 */
export function regionBox(at: Position, height: number, unit: number, axes: ViewAxes, margin: number = REGION_CUT_MARGIN, from: FrameFrom = FRAME_CENTRE): Box {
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

/**
 * The region cut of a hidden shard or a look, chosen by its own `origin`
 * field (DECK-0003 §1.21; owner, 2026-11-30, the additive design):
 *
 * - absent, or any word but "corner": drawn from its gibson's centre and cut
 *   half a gibson outside the walls (REGION_CUT_MARGIN), exactly as every
 *   object was before the field, so nothing already hidden moves;
 * - "corner": drawn from its gibson's low corner and cut at the walls
 *   themselves. A shape built on whole units from that corner ends on whole
 *   gibsons, where every wall is, so no margin is needed for two such shapes
 *   to meet at a wall.
 */
export function shardCut(corner: boolean): { margin: number; from: FrameFrom } {
  return corner ? { margin: 0, from: FRAME_CORNER } : { margin: REGION_CUT_MARGIN, from: FRAME_CENTRE }
}

/** regionBox for a hidden shard or a look, in its own frame, cut as its origin field says (shardCut). */
export function shardRegionBox(at: Position, height: number, unit: number, axes: ViewAxes, corner: boolean): Box {
  const c = shardCut(corner)
  return regionBox(at, height, unit, axes, c.margin, c.from)
}

/**
 * Where WALK cuts a shard's walls, measured from the walker's point, the
 * centre of the shard's gibson (FRAME_CENTRE). A shard drawn from its centre
 * keeps WALK_CUT_MARGIN, a hair inside its drawn cut. A "corner" shard is cut
 * at the walls themselves: every walker is half a gibson from every wall, so
 * no face cut there can touch a walker in the next region.
 */
export function walkCutMargin(corner: boolean): number {
  return corner ? 0 : WALK_CUT_MARGIN
}
