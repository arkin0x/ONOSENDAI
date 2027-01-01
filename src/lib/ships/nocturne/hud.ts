/**
 * hud.ts - NOCTURNE's display on the screen from the seat, THE STAVE (new-entrants-r2 NOTES.md): five fine chrome lines
 * low on the right like a music staff, the speed's number standing on them, and one note that climbs the staff as the
 * speed does, from the lowest line at rest to the highest at 256, smoothly (no pips, no marks). Chrome, no line color,
 * as the craft. Crisp lines, a trace of glow (owner, 2026-12-22). One SVG picture (terrain/ShipScreenHud.tsx), pure.
 */

import { speedDigits } from '../speedDigits'

export interface SpeedInput { w: number; h: number; speed: number; top: number; clearBottom?: number }

/** Singularity chrome, NOCTURNE's one color. */
export const NOCTURNE_ACCENT = '#c9d0da'

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)

/** THE STAVE, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function nocturneSvg(o: SpeedInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const top = Number.isFinite(o.top) && o.top > 0 ? o.top : 256
  const x = Math.min(1, speed / top)
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const size = (phone ? 36 : 44) * s
  const gap = size * 0.2
  // The staff: on a phone low in the middle over the pads, on a wide screen low and right of the middle.
  const x0 = phone ? w * 0.2 : w * 0.58
  const x1 = phone ? w * 0.8 : w * 0.78
  // On a phone over the thumbs' controls (LOOK stands from about 62% down), on a wide screen low and right.
  const low = phone ? Math.min(h * 0.6, bottom - size * 0.9) : Math.min(h * 0.86, bottom - size * 0.6)
  const lw = Math.max(0.8, 1.1 * s)
  let out = `<defs><filter id="nc-sh" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  out += `<g filter="url(#nc-sh)">`
  for (let i = 0; i < 5; i++) {
    const ly = low - i * gap
    out += `<line x1="${f1(x0)}" y1="${f1(ly)}" x2="${f1(x1)}" y2="${f1(ly)}" stroke="${NOCTURNE_ACCENT}" stroke-opacity="${i === 0 ? 0.9 : 0.6}" stroke-width="${f1(lw)}"/>`
  }
  // The note: an open oval, slanted as a written note is, from the lowest line to the highest and left to right.
  const nx = x0 + (x1 - x0) * (0.18 + 0.72 * x)
  const ny = low - 4 * gap * x
  out += `<ellipse cx="${f1(nx)}" cy="${f1(ny)}" rx="${f1(gap * 0.78)}" ry="${f1(gap * 0.52)}" transform="rotate(-22 ${f1(nx)} ${f1(ny)})" fill="#fff" stroke="${NOCTURNE_ACCENT}" stroke-width="${f1(lw)}"/>`
  out += `<line x1="${f1(nx + gap * 0.72)}" y1="${f1(ny)}" x2="${f1(nx + gap * 0.72)}" y2="${f1(ny - gap * 3.2)}" stroke="#fff" stroke-width="${f1(lw)}"/>`
  // The number stands on the staff at its start.
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500"`
  const ty = low - 4 * gap - size * 0.25
  out += `<text x="${f1(x0)}" y="${f1(ty)}" font-size="${f1(size)}" ${font} fill="#fff"><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(x0 + size * 1.9)}" y="${f1(ty)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font} fill="#fff">G/S</text></g>`
  return out
}
