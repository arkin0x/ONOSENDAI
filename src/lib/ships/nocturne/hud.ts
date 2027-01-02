/**
 * hud.ts - NOCTURNE's display on the screen from the seat, THE RAIL (owner, 2027-01-01: the music-staff readout was
 * "silly", replace it with "something more normal for a futuristic antigrav vehicle HUD"): the speed as a number with
 * G/S, low in the middle as UNDERTOW's and APSIS's; under it one straight, thin chrome rail, pointed at both ends, that
 * fills smoothly from the left toward 256 with a bright edge riding the fill; and at each end of the rail an airbrake
 * blade, splayed outward as the panels open, that lights chrome as its panel opens and amber when it is fully out.
 * No pips, no marks. Chrome, as the craft. Crisp lines, a trace of glow (owner, 2026-12-22). One SVG picture
 * (terrain/ShipScreenHud.tsx), pure: a string from numbers (the airbrakes read from undertowLive when not given).
 */

import { speedDigits } from '../speedDigits'
import { undertowLive } from '../undertow/state'

export interface SpeedInput {
  w: number
  h: number
  speed: number
  top: number
  clearBottom?: number
  keepAbove?: number
  /** Each airbrake panel, 0 folded to 1 fully out (not given: the ride's, undertow/state.ts undertowLive). */
  brakeL?: number
  brakeR?: number
  /** The same shares as the screen's display passes them (terrain/ShipScreenHud.tsx), when `brakeL`/`brakeR` are not given. */
  airL?: number
  airR?: number
}

/** Singularity chrome, NOCTURNE's color. */
export const NOCTURNE_ACCENT = '#c9d2ea'
/** The chrome's bright edge. */
const CHROME_HI = '#e6ebf2'
/** An airbrake fully out: the amber of the drive pad's brake marks (styles.css .hoverpad__brake.is-lit). */
const BRAKE_FULL = '#ffb000'

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)
const unit = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)

/** An airbrake blade's paint for a panel open `b` (0 to 1): folded is an outline only, fully out is amber. */
function bladePaint(b: number): string {
  if (b >= 0.98) return `fill="${BRAKE_FULL}" fill-opacity="0.9" stroke="${BRAKE_FULL}" stroke-opacity="1"`
  if (b > 0.02) return `fill="${CHROME_HI}" fill-opacity="${(0.2 + 0.7 * b).toFixed(2)}" stroke="${CHROME_HI}" stroke-opacity="${(0.55 + 0.45 * b).toFixed(2)}"`
  return `fill="${CHROME_HI}" fill-opacity="0" stroke="#fff" stroke-opacity="0.3"`
}

/** THE RAIL, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function nocturneSvg(o: SpeedInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const top = Number.isFinite(o.top) && o.top > 0 ? o.top : 256
  const x = Math.min(1, speed / top)
  const bl = unit(o.brakeL ?? o.airL ?? undertowLive.brakeL)
  const br = unit(o.brakeR ?? o.airR ?? undertowLive.brakeR)
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const size = (phone ? 38 : 46) * s
  const cx = w / 2
  // On a phone over the thumbs' controls (DRIVE and LOOK stand from about 62% down), on a wide screen low in the middle
  // over the hotbar; lifted over any control standing in the middle (`keepAbove`), never above the middle of the view.
  const keep = o.keepAbove !== undefined && Number.isFinite(o.keepAbove) ? o.keepAbove - size * 0.85 : Infinity
  const y = Math.max(h * (phone ? 0.52 : 0.62), Math.min(phone ? Math.min(h * 0.55, bottom - size * 1.6) : Math.min(h * 0.83, bottom - size * 1.3), keep))
  // The rail: straight, thin, pointed at both ends, under the number.
  const half = (phone ? 0.26 : 0.11) * w
  const xl = cx - half, xr = cx + half
  const ry = y + size * 0.5
  const th = Math.max(3, size * 0.11)
  const tip = th * 1.2
  const lw = Math.max(0.8, 1.1 * s)
  const rail = `${f1(xl)},${f1(ry)} ${f1(xl + tip)},${f1(ry - th / 2)} ${f1(xr - tip)},${f1(ry - th / 2)} ${f1(xr)},${f1(ry)} ${f1(xr - tip)},${f1(ry + th / 2)} ${f1(xl + tip)},${f1(ry + th / 2)}`
  const xf = xl + (xr - xl) * x
  let out = `<defs><filter id="nc-sh" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter>`
  out += `<clipPath id="nc-rail"><polygon points="${rail}"/></clipPath>`
  out += `<linearGradient id="nc-fill" gradientUnits="userSpaceOnUse" x1="${f1(xl)}" x2="${f1(Math.max(xf, xl + 1))}"><stop offset="0" stop-color="${NOCTURNE_ACCENT}" stop-opacity="0.45"/><stop offset="1" stop-color="${CHROME_HI}"/></linearGradient></defs>`
  out += `<g filter="url(#nc-sh)">`
  out += `<polygon points="${rail}" fill="${NOCTURNE_ACCENT}" fill-opacity="0.08" stroke="#fff" stroke-opacity="0.24" stroke-width="${f1(lw)}" stroke-linejoin="miter"/>`
  if (x > 0.002) out += `<rect x="${f1(xl)}" y="${f1(ry - th)}" width="${f1(xf - xl)}" height="${f1(th * 2)}" fill="url(#nc-fill)" clip-path="url(#nc-rail)"/>`
  // The bright edge riding the fill, standing a little proud of the rail.
  out += `<line x1="${f1(xf)}" y1="${f1(ry - th * 1.3)}" x2="${f1(xf)}" y2="${f1(ry + th * 1.3)}" stroke="#fff" stroke-width="${f1(lw * 1.5)}"/>`
  // The airbrake blades: a thin chamfered panel past each end, splayed outward at the top as the panels open.
  const bh = size * 0.56, bt = size * 0.13, lean = size * 0.2, gap = size * 0.2
  const yt = ry - bh * 0.62, yb = ry + bh * 0.38
  const blade = (side: -1 | 1): string => {
    const xi = side < 0 ? xl - gap : xr + gap
    const p = (dx: number, py: number): string => `${f1(xi + side * dx)},${f1(py)}`
    return `${p(0, yb)} ${p(bt, yb)} ${p(bt + lean, yt)} ${p(lean, yt)}`
  }
  out += `<polygon class="nc-brake-l" points="${blade(-1)}" ${bladePaint(bl)} stroke-width="${f1(lw)}" stroke-linejoin="miter"/>`
  out += `<polygon class="nc-brake-r" points="${blade(1)}" ${bladePaint(br)} stroke-width="${f1(lw)}" stroke-linejoin="miter"/>`
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500"`
  out += `<text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font} fill="#fff"><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font} fill="#fff">G/S</text></g>`
  return out
}
