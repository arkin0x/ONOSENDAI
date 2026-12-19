/**
 * words.ts: a GlyphByte glyph said in words, as the spec's test vectors say
 * it ("star, dots top-left, top-right"), for screen readers and tooltips.
 */

import { DOT_CORNERS, GLYPH_ICONS } from './shapes'

/** The icon's name for a byte's high nibble. */
export function glyphIconName(byte: number): string {
  return GLYPH_ICONS[(byte >> 4) & 15].name
}

/** The spec's own words (test-vectors.json `text`): "star, dots top-left, top-right"; "arrow, no dots". */
export function glyphWords(byte: number): string {
  const dots = DOT_CORNERS.filter((c) => byte & c.bit).map((c) => c.name)
  const said = dots.length === 0 ? 'no dots' : dots.length === 1 ? `dot ${dots[0]}` : `dots ${dots.join(', ')}`
  return `${glyphIconName(byte)}, ${said}`
}
