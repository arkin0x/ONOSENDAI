/**
 * shardFaces.ts - how a shard's faces, lines and points are blended, opaque or
 * see-through (DECK-0003 §1.11 opacity).
 *
 * Kept apart from ShardMesh so the choice is plain data a test can read: the
 * material props are spread onto the JSX materials there.
 *
 * Opaque faces in the world write their colour with alpha 0, a tag the bloom
 * is blind to (worldBloom.tsx WorldBloom), and mark the stencil so overlays can
 * keep that tag (CoveringBox, ClipWalls OVER_FACES). TERRAIN's rock does both
 * too (terrainMaterial.ts), so "a face" below means a shard's face or rock.
 * Nothing about them changes here.
 *
 * A see-through face (its object's opacity under 100) is blended over what is
 * behind it, and four things make that safe:
 *
 *  - The alpha under it is left as it was (blendSrcAlpha Zero, blendDstAlpha
 *    One: ClipWalls' OVER_FACES blend without the stencil split). Whatever is
 *    behind keeps its own tag: an opaque face behind the water stays a face
 *    to the bloom, a line behind it still glows, and over the empty
 *    background the texel stays alpha 0 with a colour, which the bloom reads
 *    as a face. Ordinary blending would write the water's opacity into alpha
 *    and the bloom would blow it out into a glowing sheet.
 *  - It marks the stencil like an opaque face, so CoveringBox's overlay over
 *    it also leaves its alpha alone.
 *  - It writes no depth, so what lies behind it and is drawn after it is not
 *    hidden by a surface you can see through.
 *  - It draws after every opaque face (TRANSLUCENT_ORDER). Every shard face is
 *    in three's transparent list (opaque ones are transparent at opacity 1),
 *    sorted per object by distance, and a water level placed at its room's
 *    own origin sorts level with the room: without the order it would be a
 *    coin toss whether the room painted over the water.
 *
 * The draw order, low to high (each a renderOrder; three draws a lower order
 * first, and sorts by distance within one):
 *
 *   0     opaque shard faces and lines (depth decides, as always); ghosts
 *   0.5   TERRAIN's far chunk boxes (scene/ChunkFarCubes.tsx CUBE_ORDER),
 *         writing no depth: they darken the solid faces behind them and
 *         never hide or cover anything drawn after them
 *   0.75  the terrain K field's dots (scene/ShaderPointField.tsx
 *         FIELD_DOTS_ORDER): after the far boxes, so the boxes never dim them
 *   1     see-through faces and BUILD's ghosts (TRANSLUCENT_ORDER); on the bench, the inside
 *         of a see-through lit face
 *   1.5   on the bench, the front of a see-through lit face, over its inside
 *   1.75  every shard's vertex dots (DOTS_ORDER)
 *   2     translucent overlays drawn over shards (OVERLAY_ORDER): CoveringBox's
 *         fill, ClipWalls, the bench's face highlight, halos, pick loop and
 *         ADD ghost
 *   4+    the world's other marks (paths, cursor, walls, cages), as before
 *   9     marks that write no depth and must never be painted over by a face
 *         behind them (MARK_ORDER): the tour's green box, an item's blue box,
 *         a sound's level lines, rims and pulse
 *
 * And it keeps one pass for both sides (forceSinglePass). three draws a
 * transparent DoubleSide material in two passes by flipping `side` with
 * `needsUpdate` twice per object per frame, which was the 10 GB Windows tab
 * leak (#339). Faces of one colour blend the same in either order, so one
 * pass draws the same water.
 */

import {
  AddEquation,
  AdditiveBlending,
  CustomBlending,
  EqualStencilFunc,
  NotEqualStencilFunc,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ReplaceStencilOp,
  SrcAlphaFactor,
  ZeroFactor,
} from 'three'
import { drawnOpacity, type ShardModel } from 'sno-core/shards'

/**
 * The stencil value a tagged face leaves under every texel it draws.
 *
 * The tag lives in alpha, and anything translucent drawn over a face with
 * ordinary blending adds its own alpha and so erases it: the face then reads
 * to the bloom as bright light and blows out. The covering box did exactly
 * that to a white avatar inside it. Alpha alone cannot tell a tagged face
 * from the empty background (both are 0), so the face also marks the stencil,
 * and an overlay can draw over the mark without touching alpha (CoveringBox)
 * (arkinox, 2026-10-12).
 */
export const FACE_TAG_STENCIL = 1

/** The stencil mark, written wherever a face draws. TERRAIN's rock leaves it too (terrain/terrainMaterial.ts). */
export const STENCIL_MARK = { stencilWrite: true, stencilRef: FACE_TAG_STENCIL, stencilZPass: ReplaceStencilOp } as const

/**
 * Colour written opaque, alpha written as 0: the tag. (Blending needs the
 * material transparent, which the face already is for its opacity.) The
 * stencil mark is the tag's second copy, for overlays (arkinox, 2026-10-12).
 */
export const TAG_BLEND = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: ZeroFactor,
  ...STENCIL_MARK,
} as const

/**
 * Colour blended over what is behind, the alpha under it kept, and no stencil
 * mark: SEE_THROUGH_BLEND for a line or a dot. Drawn this way a mark never
 * blooms. Over a tagged face the face keeps its tag; over the empty
 * background the texel stays alpha 0 with a colour, which the bloom reads as
 * a face and the canvas shows as that colour (worldBloom.tsx OpaqueTagged);
 * over a glowing line that line keeps its own glow. The placing ghost's lines
 * and dots, and the deploy region box's grid and ZOOM OUT walls, are drawn so;
 * the box's outline, the build cursor and the STEP cell stay ordinary glowing
 * lines, thin enough to read at a phone's pixel size (owner, 2026-11-16: "can we reduce the
 * glowiness in build mode? its hard to line up what we are placing").
 */
export const NO_BLOOM_BLEND = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
} as const

/**
 * A line that never blooms whatever lies under it: its colour blended over
 * what is behind, as NO_BLOOM_BLEND, and the alpha there written as 0, the
 * tag, so the bloom passes it by and the last effect shows it at its colour
 * (worldBloom.tsx). NO_BLOOM_BLEND keeps the alpha under it, and a room's
 * outline often lies exactly on a glowing line: the lattice boxes of the
 * heights just above the zoom (Rooms.tsx) are drawn as ordinary lines, which
 * write alpha, and a room of one of those heights is one of those boxes. A
 * visitor's room outline (RoomOutline.tsx) drawn with NO_BLOOM_BLEND there
 * bloomed as a soft red halo all along it; drawn so it is crisp (probe of
 * 2026-12-02, the same frame both ways). The lattice line under it gives up
 * its own glow along the red line while the red shows, which is the point.
 * Over a shard's face the face keeps its tag. Multisampling can leave a
 * sample at the line's edge with the lattice's alpha; it showed no halo.
 */
export const CRISP_LINE_BLEND = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: ZeroFactor,
} as const

/**
 * An additive glow (a halo sprite) split by the face stencil, as ClipWalls'
 * OFF_FACES and OVER_FACES split a wall: drawn twice, once each.
 *
 * Off the faces it is three's AdditiveBlending, exactly as it always was. Over
 * a tagged face (a shard's, or TERRAIN's rock) it adds its colour and keeps
 * the alpha under it, so the face keeps its tag. Plain additive blending adds
 * a little alpha there, which erases the tag: the rock behind a prize's halo
 * or a starred place's glow then bloomed, and on a compositor that clamps
 * colour to alpha it showed nearly black, a blotchy black ring with holes
 * where the halo's alpha rounded to nothing (owner, 2026-12-01).
 */
export const ADDITIVE_OFF_FACES = {
  blending: AdditiveBlending, stencilWrite: true, stencilRef: FACE_TAG_STENCIL, stencilFunc: NotEqualStencilFunc,
} as const
export const ADDITIVE_OVER_FACES = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  stencilWrite: true, stencilRef: FACE_TAG_STENCIL, stencilFunc: EqualStencilFunc,
} as const

/** A see-through face in the world: blended colour, the alpha under it kept, the stencil marked. */
export const SEE_THROUGH_BLEND = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  ...STENCIL_MARK,
} as const

/**
 * Where a see-through shard draws: after every opaque shard face (0), before
 * its vertex dots (DOTS_ORDER) and before the translucent overlays drawn over
 * shards (OVERLAY_ORDER).
 */
export const TRANSLUCENT_ORDER = 1

/**
 * Where every shard's vertex dots draw: after see-through faces. The dots
 * write no depth, so drawn first a dot in front of water would be painted
 * over by it. Drawn after, a dot in front shows as it should, and a dot behind
 * water shows untinted rather than through the tint: the lesser error, since
 * the water is see-through anyway. Against opaque faces nothing changes:
 * those write depth, so a dot behind one fails the depth test in either
 * order. Above the bench's see-through front (TRANSLUCENT_ORDER + 0.5).
 */
export const DOTS_ORDER = 1.75

/**
 * Where a translucent overlay drawn over shards (CoveringBox's fill,
 * ClipWalls) draws: after see-through faces and their dots. Drawn before a
 * see-through face over the empty background, the overlay raises the alpha
 * there, the face keeps it (its blend keeps the alpha under it), the texel
 * loses its tag and the bloom blows it out, with the overlay's tint under the
 * water rather than on it. Drawn after, the texel stays tagged and the tint
 * lands on top (review of #452, measured: alpha 38 against 0).
 */
export const OVERLAY_ORDER = 2

/**
 * Where a mark that writes no depth draws when it must show over the faces
 * behind it: after every face, dot and overlay above, with the world's other
 * outlines (RoomOutline, the region boxes at 9), before the cursor (10).
 *
 * Drawn at a face's own order (0) such a mark is sorted with the faces by
 * each object's middle, and whenever a face behind it on screen comes after
 * it, the face writes its colour over it: the mark wrote no depth to stop it.
 * Which came first hung on where the camera stood, so a mark could vanish
 * over the tutorial's course from one angle and not another (owner's iPad,
 * 2026-12-02: "the course platform hides the target box and other overlays").
 * Drawn here, the depth the faces wrote decides: a mark hides only behind what
 * is really in front of it. Spread MARK_DEPTH onto its material with it.
 */
export const MARK_ORDER = 9

/** A MARK_ORDER mark's depth: tested against what the faces wrote, never written, so nothing behind or inside it is hidden by it. */
export const MARK_DEPTH = { depthTest: true, depthWrite: false } as const

/**
 * How see-through a ghost (a preview that is not yet real) is drawn, before
 * its own opacity.
 *
 * BUILD's placing ghost is the thing as it will land: its own colours and
 * the headlamp's shading, at this share, with crisp edges (ShardMesh
 * GHOST_EDGES) and no bloom (ShardMesh `noBloom`). Its faces blend as a
 * see-through face does (SEE_THROUGH_BLEND), and its lines and dots as
 * NO_BLOOM_BLEND. A shard being moved, drawn as a ghost where it stood, takes
 * the same blend. Other ghosts (the chest and door ceremonies, a held item)
 * keep their ordinary blending and their glow. The placing ghost used to
 * blend ordinarily, writing its own alpha: the bloom then read every texel of
 * it, and of the world behind it, as light, and a placed castle courtyard
 * washed the whole area white-green (owner, 2026-11-16: "originally the glow
 * was to make what we placed distinct from the rest but i think that was a
 * mistake with all the other glowing stuff").
 */
export const GHOST_OPACITY = 0.45

/**
 * What a shard is drawn at: its own opacity (sno-core drawnOpacity, 0 to 1
 * with no floor), times a ghost's. An avatar ignores its own (DECK-0003 §3.3:
 * proof of work prices an avatar's size, not its visibility). A placed
 * object passes its own model here, never its parent's (§1.10).
 */
export function shardOpacity(shard: Pick<ShardModel, 'opacity'>, opts: { ghost?: boolean; ignoreOpacity?: boolean } = {}): number {
  return (opts.ghost ? GHOST_OPACITY : 1) * (opts.ignoreOpacity ? 1 : drawnOpacity(shard))
}

/** Whether a shard drawn at `opacity` is see-through by its own choice rather than a ghost's. */
export function seeThrough(opacity: number, ghost: boolean): boolean {
  return !ghost && opacity < 1
}

/**
 * The props of an unlit face material (meshBasicMaterial) for a shard drawn
 * at `opacity`. Opaque faces are exactly as they always were; a ghost keeps
 * its two passes for cleaner self-overlap (there are few) and writes depth;
 * a see-through face takes the four rules above. `noBloom` (the placing ghost
 * and a shard being moved, in BUILD) blends as a see-through face does, so it
 * never blooms (GHOST_OPACITY).
 */
export function basicFaceProps(opacity: number, { ghost, world, noBloom = false }: { ghost: boolean; world: boolean; noBloom?: boolean }): Record<string, unknown> {
  const see = seeThrough(opacity, ghost)
  return {
    transparent: true,
    opacity,
    forceSinglePass: !ghost,
    ...(see ? { depthWrite: false } : {}),
    ...(noBloom ? SEE_THROUGH_BLEND : world && !ghost ? (see ? SEE_THROUGH_BLEND : TAG_BLEND) : {}),
  }
}

/** The props of a lit face material (the bench's meshLambertMaterial, front and inside) at `opacity`. */
export function litFaceProps(opacity: number, ghost: boolean): Record<string, unknown> {
  return { transparent: true, opacity, ...(seeThrough(opacity, ghost) ? { depthWrite: false } : {}) }
}

/**
 * The props of a line material at `opacity`: no depth written when
 * see-through, so the lines behind still show. `noBloom` (BUILD's ghosts)
 * never blooms (NO_BLOOM_BLEND), so the edges stay crisp to line up with.
 */
export function lineProps(opacity: number, ghost: boolean, noBloom = false): Record<string, unknown> {
  return { transparent: true, opacity, ...(seeThrough(opacity, ghost) ? { depthWrite: false } : {}), ...(noBloom ? NO_BLOOM_BLEND : {}) }
}

/**
 * The render order of a mesh or line drawn at `opacity`: after the opaque ones
 * when see-through, and a `noBloom` ghost too (it blends as see-through), so
 * whatever stands behind it is drawn first and shows through it.
 */
export function shardOrder(opacity: number, ghost: boolean, noBloom = false): number {
  return seeThrough(opacity, ghost) || noBloom ? TRANSLUCENT_ORDER : 0
}

/**
 * The bench's two lit meshes, front and inside, which share every position:
 * see-through, the inside draws first and the front over it, so the face
 * reads as its front and not inside out. Opaque, both stay at 0 and depth
 * decides, as before.
 */
export function benchOrders(opacity: number, ghost: boolean): { front: number; inside: number } {
  return seeThrough(opacity, ghost) ? { front: TRANSLUCENT_ORDER + 0.5, inside: TRANSLUCENT_ORDER } : { front: 0, inside: 0 }
}
