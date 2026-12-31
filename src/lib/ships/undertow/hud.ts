/**
 * hud.ts - UNDERTOW's own display, THE KEEL (hovercraft-2026-12-31/IDEATION.md section 4): a wide, shallow V under the
 * way ahead, the craft's own cross-section seen from behind. Nothing of any other ship's.
 *
 * | Part | What |
 * |---|---|
 * | the arms | 8 bars each, one per 32 g/s, lit from the point outward, each lit bar a little thicker than the last; at 256 the whole V is lit tip to tip |
 * | the blades | one at each tip, that side's airbrake: folded flat when in, standing up and filled when out |
 * | the point | drops a little when the cushion is squeezed, rises when it is light |
 * | the digits | under the point, leading zeros dimmed, G/S beside them; four pips under them for the throttle's stages |
 *
 * Amber, a little see-through, a trace of glow, no words but G/S, nothing in the center of vision. One SVG picture for
 * the screen (terrain/ShipScreenHud.tsx), pure: a string from numbers and undertowLive.
 */

import { speedDigits } from '../speedDigits'
import { undertowLive } from './state'

export interface KeelInput { w: number; h: number; speed: number; top: number; clearBottom?: number; brakeL?: number; brakeR?: number; squeeze?: number }

const AMBER = '#ffb000', HOT = '#fff0c8', VIOLET = '#b48cff'
const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)
const P = (pts: ReadonlyArray<readonly [number, number]>): string => pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ')
const clamp01 = (x: number | undefined): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x as number)) : 0)

/** The whole display, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function keelSvg(o: KeelInput): string {
  const { w, h } = o
  const phone = w < h
  const top = o.top > 0 ? o.top : 256
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const k = Math.min(1, speed / top)
  const bl = clamp01(o.brakeL ?? undertowLive.brakeL), br = clamp01(o.brakeR ?? undertowLive.brakeR)
  const sq = Math.max(-1, Math.min(1, Number.isFinite(o.squeeze ?? undertowLive.squeeze) ? (o.squeeze ?? undertowLive.squeeze) : 0))
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const cx = w / 2
  // The V: its arms' tips level, the point under them; on a phone low over the controls, on a wide screen low in the middle.
  // On a phone narrow enough to sit between the throttle and LOOK, clear of both thumbs.
  const half = (phone ? 80 : 300) * s, depth = (phone ? 16 : 52) * s
  const size = (phone ? 40 : 48) * s
  const tipY = phone ? Math.min(h * 0.64, bottom - size * 1.9 - depth) : Math.min(h * 0.78, bottom - size * 1.7 - depth)
  const pointY = tipY + depth + sq * 4 * s
  let out = `<defs><filter id="kl-glow" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="${f1(3 * s)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  out += `<filter id="kl-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  // The bars: 8 an arm from the point outward, along the arm; lit ones grow a little thicker each.
  const N = 8, gap = 0.012
  const lit = Math.round(k * N * 2) / 2
  out += '<g filter="url(#kl-glow)">'
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      const a = i / N + gap, b = (i + 1) / N - gap
      const x0 = cx + side * half * a, x1 = cx + side * half * b
      const y0 = pointY - depth * a, y1 = pointY - depth * b
      const on = i < lit
      const th = (on ? 3 + i * 0.9 : 2) * s
      const fill = on ? (k >= 0.999 ? HOT : AMBER) : 'rgba(255,255,255,0.22)'
      // A dark edge round each bar, so it reads over the hood's own amber lamps in the seat.
      out += `<polygon points="${P([[x0, y0], [x1, y1], [x1, y1 + th], [x0, y0 + th]])}" fill="${fill}" fill-opacity="${on ? 0.95 : 1}" stroke="rgba(0,0,0,0.75)" stroke-width="${f1(1.4 * s)}"/>`
    }
    // The blade at the tip: that side's airbrake, folded flat (in) to standing up (out).
    const open = side < 0 ? bl : br
    const tx = cx + side * half * (1 + 0.03), ty = tipY
    const len = 22 * s, ang = (open * 80 * Math.PI) / 180
    const ex = tx + side * len * Math.cos(ang), ey = ty - len * Math.sin(ang)
    const nx = -Math.sin(ang) * side * 2.5 * s, ny = -Math.cos(ang) * 2.5 * s
    out += `<polygon points="${P([[tx, ty], [ex, ey], [ex + nx, ey - ny], [tx + nx, ty - ny]])}" fill="${open > 0.05 ? VIOLET : 'rgba(255,255,255,0.35)'}" fill-opacity="${(0.4 + 0.6 * open).toFixed(2)}"/>`
  }
  out += '</g>'
  // The digits under the point, G/S beside them, the four stages under them.
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500" fill="#fff"`
  const y = pointY + size * 1.05
  out += `<g filter="url(#kl-sh)"><text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font}>G/S</text>`
  const pw = size * 0.3, ph = size * 0.07, gx = size * 0.12, x0 = cx - (4 * pw + 3 * gx) / 2, py = y + size * 0.22
  for (let i = 0; i < 4; i++) {
    const on = speed >= ((i + 1) * top) / 4 - 0.5
    out += `<rect x="${f1(x0 + i * (pw + gx))}" y="${f1(py)}" width="${f1(pw)}" height="${f1(ph)}" fill="${on ? AMBER : 'rgba(255,255,255,0.22)'}"/>`
  }
  return out + '</g>'
}
