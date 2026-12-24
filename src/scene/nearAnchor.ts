/**
 * nearAnchor.ts - small numbers on the GPU. TERRAIN's field origin can be up
 * to 2^30 gibsons from where you are (store/useTerrain.ts FAR), and a float32
 * that far keeps a tenth of a gibson or worse, so an effect written in the
 * field's frame is drawn torn or saw-toothed (the owner's clip of
 * 2026-12-15, onosendai/glitches-2026-12-17.md). An effect that draws near
 * one place stands its object at an anchor near it (a lattice point, a
 * double in the object's matrix, composed on the CPU in doubles) and writes
 * what the shader reads from there.
 *
 * The anchor is a lattice point toward 0, so within ANCHOR_STEP - 1
 * gibsons of the origin on every axis, either side, it is 0 and nothing
 * changes. The same lattice as the quarry drops' (scene/quarryDrops.ts
 * ANCHOR_STEP in PR #1307, which rounds down instead): once both are merged,
 * this folds into one helper.
 */

/** The anchor's lattice, in gibsons. */
export const ANCHOR_STEP = 1024

/** The anchor for a place (gibsons in some frame): its lattice point toward 0, a whole number, exact as a double and a float32 (never -0). */
export const anchorOf = (v: number): number => Math.trunc(v / ANCHOR_STEP) * ANCHOR_STEP || 0
