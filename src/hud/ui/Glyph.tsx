/**
 * Glyph.tsx: THE one place a GlyphByte glyph is drawn (owner, 2026-12-19:
 * cairns put a place into 6 glyphs). Every glyph on screen, a cairn's row
 * and the lookup's picker alike, comes from here, so a restyle of the glyphs
 * is a change to this file and lib/glyphbyte/shapes.ts alone.
 *
 * For now it draws GlyphByte format 2 as the spec does (lib/glyphbyte):
 * a square frame, the icon of the byte's high nibble inside it, and a dot in
 * each corner whose bit is set in the low nibble. A row is the glyphs left to
 * right with the underline and its start dot under them, as a row is drawn by
 * hand, so what is shown is what to copy.
 *
 * Lines are drawn in currentColor at a fixed width whatever the size, so the
 * glyph takes the colour of the text around it.
 */

import { DOT_CORNERS, DOT_OFFSET, DOT_RADIUS, GLYPH_ICONS, ICON_SCALE } from '../../lib/glyphbyte/shapes'
import { glyphWords } from '../../lib/glyphbyte/words'

/** The stroke, in CSS pixels at any size. */
const LINE_PX = 1.25

function points(pts: ReadonlyArray<readonly [number, number]>): string {
  return pts.map(([x, y]) => `${(x * ICON_SCALE).toFixed(4)},${(y * ICON_SCALE).toFixed(4)}`).join(' ')
}

/** The glyph's lines and dots in a unit box centred on 0 (no <svg> around them). */
function GlyphMarks({ byte, frame, icon = true, dots = true }: { byte: number; frame: boolean; icon?: boolean; dots?: boolean }): JSX.Element {
  const ic = GLYPH_ICONS[(byte >> 4) & 15]
  return (
    <>
      {frame && <rect x={-0.5} y={-0.5} width={1} height={1} fill="none" stroke="currentColor" strokeWidth={LINE_PX} vectorEffect="non-scaling-stroke" />}
      {icon && ic.strokes.map((s, i) => s.closed
        ? <polygon key={i} points={points(s.points)} fill="none" stroke="currentColor" strokeWidth={LINE_PX} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        : <polyline key={i} points={points(s.points)} fill="none" stroke="currentColor" strokeWidth={LINE_PX} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
      {dots && DOT_CORNERS.map((c) => (byte & c.bit ? <circle key={c.bit} cx={c.dx * DOT_OFFSET} cy={c.dy * DOT_OFFSET} r={DOT_RADIUS} fill="currentColor" /> : null))}
    </>
  )
}

/**
 * One glyph, `size` pixels square. `frame` false draws the icon alone (the
 * picker's icon choices); `dotsOnly` the frame and dots alone (the picker's
 * corner choices).
 */
export function Glyph({ byte, size = 20, frame = true, dotsOnly = false, className, label }: { byte: number; size?: number; frame?: boolean; dotsOnly?: boolean; className?: string; label?: string }): JSX.Element {
  const words = label ?? glyphWords(byte)
  return (
    <svg className={className ? `glyph ${className}` : 'glyph'} width={size} height={size} viewBox="-0.56 -0.56 1.12 1.12" role="img" aria-label={words}>
      <GlyphMarks byte={byte} frame={frame} icon={!dotsOnly} />
    </svg>
  )
}

/** An empty frame, the size of a glyph: a place in a row not filled yet. */
export function GlyphBlank({ size = 20, className }: { size?: number; className?: string }): JSX.Element {
  return (
    <svg className={className ? `glyph glyph--blank ${className}` : 'glyph glyph--blank'} width={size} height={size} viewBox="-0.56 -0.56 1.12 1.12" aria-hidden="true">
      <rect x={-0.5} y={-0.5} width={1} height={1} fill="none" stroke="currentColor" strokeWidth={LINE_PX} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * A row of glyphs as it is drawn by hand: left to right, a gap of a third of
 * a glyph between them, and under them the underline with its start dot at
 * the left (GlyphByte, "Drawing a row"). `size` is one glyph's width.
 */
export function GlyphRow({ bytes, size = 20, className }: { bytes: readonly number[]; size?: number; className?: string }): JSX.Element {
  const pitch = 1.35
  const n = bytes.length
  const width = Math.max(1, n * pitch - (pitch - 1)) + 0.5
  const height = 1.5
  return (
    <svg
      className={className ? `glyphrow ${className}` : 'glyphrow'}
      width={size * width}
      height={size * height}
      viewBox={`-0.25 -0.08 ${width} ${height}`}
      role="img"
      aria-label={bytes.map((b) => glyphWords(b)).join('; ')}
    >
      {bytes.map((b, i) => (
        <g key={i} transform={`translate(${0.5 + i * pitch} 0.5)`}>
          <GlyphMarks byte={b} frame />
        </g>
      ))}
      {n > 0 && (
        <>
          <line x1={-0.1} y1={1.25} x2={width - 0.4} y2={1.25} stroke="currentColor" strokeWidth={LINE_PX} vectorEffect="non-scaling-stroke" />
          <circle cx={-0.1} cy={1.25} r={0.12} fill="currentColor" />
        </>
      )}
    </svg>
  )
}
