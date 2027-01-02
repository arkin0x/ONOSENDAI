/**
 * hud.ts - UNDERTOW's display on the screen from the seat: the speed as a number and nothing else (owner, 2026-12-31:
 * "the numbers should still show on the hud, just not the pips that filled up with the 32g increments"). THE KEEL's
 * bars, blades and stage pips are gone: the nose's light along the hood is the speed's picture (model.ts), this the
 * one figure on the screen (the dash in the seat shows none). From behind the speed plate shows it (hud/ShipSpeed.tsx).
 * One SVG picture for the screen (terrain/ShipScreenHud.tsx), pure: a string from numbers.
 */

import { speedDigits } from '../speedDigits'

export interface SpeedInput { w: number; h: number; speed: number; top: number; clearBottom?: number; keepAbove?: number }

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)

/**
 * The number and G/S, an SVG document's inside (no <svg> element), for a picture `w` by `h`: low in the middle, with the
 * dash (owner, 2027-01-01: "the 0g/s speed readout is way too high in first person"), just over the hotbar
 * (`clearBottom`, its share of the screen), and over any control standing in the middle (`keepAbove`, the highest top of
 * one there, px), never on it.
 */
/** How wide the number and G/S stand across a picture `w` by `h`: [left, right], px (three digits, then G/S on the right). */
export function speedSpan(w: number, h: number): [number, number] {
  const phone = w < h
  const size = (phone ? 40 : 48) * (phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900))
  return [w / 2 - size * 0.95, w / 2 + size * 1.5]
}

export function speedSvg(o: SpeedInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const size = (phone ? 40 : 48) * s
  const cx = w / 2
  // With the dash: its baseline a number and a half over the hotbar on a phone, nearer it on a wide screen; lifted
  // over a control in the middle (a narrow phone's LOOK), never under the middle of the screen.
  const keep = o.keepAbove !== undefined && Number.isFinite(o.keepAbove) ? o.keepAbove - size * 0.3 : Infinity
  const y = Math.max(h * 0.55, Math.min(phone ? bottom - size * 1.45 : Math.min(h * 0.84, bottom - size * 0.9), keep))
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500" fill="#fff"`
  let out = `<defs><filter id="uw-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  out += `<g filter="url(#uw-sh)"><text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font}>G/S</text></g>`
  return out
}
