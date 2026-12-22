/**
 * Glyph.tsx: GlyphByte glyphs as the spec draws them (owner, 2026-12-19:
 * cairns put a place into 6 glyphs; the GlyphByte glyph set stays exactly as
 * it is). Every glyph on screen, a cairn's row and the lookup's picker alike,
 * is drawn here, from the spec's own shapes (lib/glyphbyte/shapes.ts) and
 * geometry: a square frame, the icon of the byte's high nibble at 0.48 of
 * the frame, and a dot of 0.08 in each corner, 0.32 out, whose bit is set in
 * the low nibble. A row is the glyphs left to right at a pitch of 1.35 frames
 * with the underline under them and its fat start dot at the left, as the
 * reference renderer draws it (glyphbyte napplet/src/render.js drawRow), so
 * what is shown is what to copy by hand.
 *
 * Lines are 0.045 of a frame, round at the ends and corners, as the
 * reference renderer's; never thinner than MIN_LINE_PX on screen, so a small
 * glyph stays legible. Drawn in currentColor, the colour of the text around
 * it in the HUD, where the spec's sheet is ink on white.
 */

import { DOT_CORNERS, DOT_OFFSET, DOT_RADIUS, GLYPH_ICONS, ICON_SCALE } from '../../lib/glyphbyte/shapes'
import { glyphWords } from '../../lib/glyphbyte/words'

/** The reference renderer's line, as a share of the frame. */
const LINE = 0.045
/** The thinnest line drawn, in CSS pixels. */
const MIN_LINE_PX = 1.25
const lineFor = (sizePx: number): number => Math.max(LINE, MIN_LINE_PX / sizePx)

function points(pts: ReadonlyArray<readonly [number, number]>): string {
  return pts.map(([x, y]) => `${(x * ICON_SCALE).toFixed(4)},${(y * ICON_SCALE).toFixed(4)}`).join(' ')
}

/** The glyph's lines and dots in a unit box centred on 0 (no <svg> around them). */
function GlyphMarks({ byte, frame, line, icon = true, dots = true }: { byte: number; frame: boolean; line: number; icon?: boolean; dots?: boolean }): JSX.Element {
  const ic = GLYPH_ICONS[(byte >> 4) & 15]
  return (
    <g fill="none" stroke="currentColor" strokeWidth={line} strokeLinejoin="round" strokeLinecap="round">
      {frame && <rect x={-0.5} y={-0.5} width={1} height={1} />}
      {icon && ic.strokes.map((s, i) => (s.closed ? <polygon key={i} points={points(s.points)} /> : <polyline key={i} points={points(s.points)} />))}
      {dots && DOT_CORNERS.map((c) => (byte & c.bit ? <circle key={c.bit} cx={c.dx * DOT_OFFSET} cy={c.dy * DOT_OFFSET} r={DOT_RADIUS} fill="currentColor" stroke="none" /> : null))}
    </g>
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
      <GlyphMarks byte={byte} frame={frame} line={lineFor(size)} icon={!dotsOnly} />
    </svg>
  )
}

/** An empty frame, the size of a glyph: a place in a row not filled yet. */
export function GlyphBlank({ size = 20, className }: { size?: number; className?: string }): JSX.Element {
  return (
    <svg className={className ? `glyph glyph--blank ${className}` : 'glyph glyph--blank'} width={size} height={size} viewBox="-0.56 -0.56 1.12 1.12" aria-hidden="true">
      <rect x={-0.5} y={-0.5} width={1} height={1} fill="none" stroke="currentColor" strokeWidth={lineFor(size)} strokeDasharray="0.12 0.12" />
    </svg>
  )
}

/** A GlyphRow's pitch, in frames. */
export const GLYPH_PITCH = 1.35

/** Where glyph `i`'s middle is in a GlyphRow of `size`, in pixels from the row's left edge: for words set under each glyph. */
export function glyphRowCentre(i: number, size: number): number {
  return (0.5 + i * GLYPH_PITCH + 0.4 + 0.13 + lineFor(size)) * size
}

/**
 * A row of glyphs as the reference renderer draws it (drawRow): left to
 * right at a pitch of 1.35 frames, the underline 0.22 of a frame under them,
 * from 0.4 before the first frame to 0.55 past the last, and the fat start
 * dot, 0.13 across its radius, at its left end. `size` is one frame's width.
 */
export function GlyphRow({ bytes, size = 20, className }: { bytes: readonly number[]; size?: number; className?: string }): JSX.Element {
  const pitch = GLYPH_PITCH
  const n = bytes.length
  const line = lineFor(size)
  const underY = 1.22
  const x0 = -0.4
  const x1 = Math.max(0, n - 1) * pitch + 1 + 0.55
  const left = x0 - 0.13 - line
  const width = x1 + line - left
  const height = underY + 0.13 + line + 0.05
  return (
    <svg
      className={className ? `glyphrow ${className}` : 'glyphrow'}
      width={size * width}
      height={size * height}
      viewBox={`${left} -0.05 ${width} ${height}`}
      role="img"
      aria-label={bytes.map((b) => glyphWords(b)).join('; ')}
    >
      {bytes.map((b, i) => (
        <g key={i} transform={`translate(${0.5 + i * pitch} 0.5)`}>
          <GlyphMarks byte={b} frame line={line} />
        </g>
      ))}
      {n > 0 && (
        <>
          <line x1={x0} y1={underY} x2={x1} y2={underY} stroke="currentColor" strokeWidth={line} strokeLinecap="round" />
          <circle cx={x0} cy={underY} r={0.13} fill="currentColor" />
        </>
      )}
    </svg>
  )
}
