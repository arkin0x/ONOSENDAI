/**
 * cyberspaceShape.ts - the canonical shape of all of cyberspace drawn small: the top and bottom lattices of the
 * whole cube (lib/lattice.ts, as the scene draws them at 2^85: eight divisions a side, the centre lines apart), in
 * the colours Cyberspace TV's minimap lifts them to so they read small, and the black sun past +Z. Shared by the
 * TV's minimap (scene/tvPainter.ts) and the CODEX's picture of a block with no place on Earth (hud/CodexArt.tsx), so
 * both draw the same shape.
 */

import { LATTICE_DIVISIONS } from './lattice'

/** The top lattice (y at the top of the cube): the logo's blue, lifted. */
export const SHAPE_TOP = '#2f7dff'
/** The floor lattice: the logo's purple, lifted. */
export const SHAPE_BOTTOM = '#c4207e'
/** The two centre lines of each lattice. */
export const SHAPE_CENTRE = '#8a5cff'
/** The black sun's rim. */
export const SHAPE_SUN = '#b45cff'
/** Divisions a side, as the scene's lattices. */
export const SHAPE_DIVISIONS = LATTICE_DIVISIONS

/** Where a coordinate's axis (85 bits) lies in the whole cube, -1 at its least to 1 at its most. */
export function axisUnit(v: bigint): number {
  return (Number(v >> 53n) / 2 ** 32) * 2 - 1
}
