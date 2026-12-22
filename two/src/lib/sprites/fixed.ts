/**
 * fixed.ts - the integer arithmetic DECK-0011 positions are built from
 * (§5.1): fdiv rounded toward minus infinity, the fine sine of §5.2 from
 * DECK-0008's table, and the integer smoothstep of §5.5.
 *
 * Every value is an integer below 2^53, so plain numbers are exact. fdiv is
 * written so that it is exact for every such integer, not only for the small
 * ones: Math.floor(a / b) can round the wrong way when a / b lies within an
 * ulp of an integer, which only a quotient near 2^53 can do, but the spec
 * asks for exactness, so the remainder decides.
 */

import { isin } from 'sno-core/seeds'
import { SEASON } from './constants'

/** `a / b` rounded toward minus infinity, exact for integers below 2^53 (DECK-0008 §5.1). */
export function fdiv(a: number, b: number): number {
  const r = a % b
  const q = (a - r) / b
  return r !== 0 && (r < 0) !== (b < 0) ? q - 1 : q
}

/** The sine of q / 2016 of a turn, times 16,384: DECK-0008's table with a straight line between whole degrees (§5.2). */
export function fineSin(q: number): number {
  const num = q * 360
  const d = Math.floor(num / SEASON)
  const r = num - d * SEASON
  const a = isin(d)
  return a + fdiv((isin(d + 1) - a) * r, SEASON)
}

/** Integer smoothstep, 0..65535 to 0..65535 (§5.5): floor(f * f * (3 * 65536 - 2 * f) / 2^32). */
export function ease(f: number): number {
  // f * f * (3 * 65536 - 2 * f) is below 2^50; dividing by a power of two is exact.
  return Math.floor((f * f * (196608 - 2 * f)) / 4294967296)
}
