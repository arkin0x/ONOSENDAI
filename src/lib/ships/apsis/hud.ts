/**
 * hud.ts - APSIS's display on the screen from the seat, THE ORBIT (new-entrants-r2 NOTES.md): the speed as a number,
 * low in the middle, and under it one shallow arc of Gibsonite magenta that fills from both ends toward the middle as
 * the speed climbs, a bead riding each end of the fill, meeting at the middle at 256. No pips, no marks: one smooth
 * fill. Crisp lines, a trace of glow (owner, 2026-12-22). One SVG picture (terrain/ShipScreenHud.tsx), pure.
 */

import { speedDigits } from '../speedDigits'

export interface SpeedInput { w: number; h: number; speed: number; top: number; clearBottom?: number }

/** Gibsonite magenta, APSIS's own line color. */
export const APSIS_ACCENT = '#e23bff'

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)

/** THE ORBIT, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function apsisSvg(o: SpeedInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const top = Number.isFinite(o.top) && o.top > 0 ? o.top : 256
  const x = Math.min(1, speed / top)
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const size = (phone ? 38 : 46) * s
  const cx = w / 2
  // On a phone over the thumbs' controls (LOOK stands from about 62% down, as UNDERTOW's number sits), on a wide screen low in the middle.
  const y = phone ? Math.min(h * 0.55, bottom - size * 1.6) : Math.min(h * 0.83, bottom - size * 1.3)
  // The arc: a shallow bow under the number, its ends higher than its middle, as an orbit seen nearly edge on.
  const half = (phone ? 0.36 : 0.13) * w
  const ay = y + size * 0.55, sag = size * 0.32
  const pt = (t: number): [number, number] => {
    // t from -1 (left end) to 1 (right end)
    return [cx + half * t, ay + sag * (1 - t * t)]
  }
  const path = (a: number, b: number): string => {
    const n = 24
    let d = ''
    for (let i = 0; i <= n; i++) {
      const [px, py] = pt(a + ((b - a) * i) / n)
      d += `${i ? 'L' : 'M'}${f1(px)} ${f1(py)}`
    }
    return d
  }
  const reach = 1 - x
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500"`
  const lw = Math.max(1, 1.4 * s)
  let out = `<defs><filter id="ap-sh" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  out += `<g filter="url(#ap-sh)">`
  out += `<path d="${path(-1, 1)}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="${f1(lw)}" stroke-linecap="round"/>`
  if (x > 0.002) {
    out += `<path d="${path(-1, -reach)}" fill="none" stroke="${APSIS_ACCENT}" stroke-width="${f1(lw * 1.6)}" stroke-linecap="round"/>`
    out += `<path d="${path(reach, 1)}" fill="none" stroke="${APSIS_ACCENT}" stroke-width="${f1(lw * 1.6)}" stroke-linecap="round"/>`
  }
  const r = Math.max(2, 3 * s)
  for (const t of [-reach, reach]) {
    const [bx, by] = pt(t)
    out += `<circle cx="${f1(bx)}" cy="${f1(by)}" r="${f1(r)}" fill="#fff" stroke="${APSIS_ACCENT}" stroke-width="${f1(lw)}"/>`
  }
  out += `<text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font} fill="#fff"><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font} fill="#fff">G/S</text></g>`
  return out
}
