/**
 * hud.ts - UNDERTOW's display on the screen from the seat: the speed as a number and nothing else (owner, 2026-12-31:
 * "the numbers should still show on the hud, just not the pips that filled up with the 32g increments"). THE KEEL's
 * bars, blades and stage pips are gone: the nose's light along the hood is the speed's picture (model.ts), this the
 * one figure on the screen (the dash in the seat shows none). From behind the speed plate shows it (hud/ShipSpeed.tsx).
 * One SVG picture for the screen (terrain/ShipScreenHud.tsx), pure: a string from numbers.
 */

import { speedDigits } from '../speedDigits'

/** `airL`, `airR`: each airbrake's share out, 0 to 1 (state.ts brakeL, brakeR). */
export interface SpeedInput { w: number; h: number; speed: number; top: number; clearBottom?: number; keepAbove?: number; airL?: number; airR?: number }

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)

/**
 * The number and G/S, an SVG document's inside (no <svg> element), for a picture `w` by `h`: low in the middle, with the
 * dash (owner, 2027-01-01: "the 0g/s speed readout is way too high in first person"), just over the hotbar
 * (`clearBottom`, its share of the screen), and over any control standing in the middle (`keepAbove`, the highest top of
 * one there, px), never on it.
 */
/** How wide the number and G/S stand across a picture `w` by `h`, the airbrakes' chevrons either side with them: [left, right], px. */
export function speedSpan(w: number, h: number): [number, number] {
  const phone = w < h
  const size = (phone ? 40 : 48) * (phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900))
  return [w / 2 - size * 1.15, w / 2 + size * 1.75]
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
  out += airbrakeChevrons(cx, y, size, o.airL, o.airR)
  return out
}

const AMBER = '255,176,0'
const share = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
/**
 * The airbrakes' tells (owner, 2027-01-01, of APSIS's HUD light: each racer its own airbrake indicator in its own style):
 * a small faceted chevron each side of the number, pointing out the way its airbrake turns you. In, a faint outline;
 * out, filled amber (the pods' tells' amber, model.ts) by how far it is out, with a soft glow once fully out.
 */
export function airbrakeChevrons(cx: number, y: number, size: number, airL?: number, airR?: number): string {
  const L = share(airL), R = share(airR)
  const h = size * 0.34, d = size * 0.2, t = size * 0.075
  const mid = y - size * 0.34
  let out = ''
  for (const [side, a] of [[-1, L], [1, R]] as const) {
    // the tip outboard: left of the number's left edge, right past G/S
    const tip = side < 0 ? cx - size * 1.12 : cx + size * 1.72
    const back = tip - side * d
    const pts = [[tip, mid], [back, mid - h / 2], [back + side * -t, mid - h / 2], [tip - side * t, mid], [back + side * -t, mid + h / 2], [back, mid + h / 2]]
    const p = pts.map(([x, yy]) => `${f1(x)},${f1(yy)}`).join(' ')
    const fill = a > 0.02 ? `rgba(${AMBER},${(0.35 + 0.65 * a).toFixed(2)})` : 'none'
    const stroke = a > 0.02 ? `rgb(${AMBER})` : 'rgba(255,255,255,0.3)'
    const glow = a > 0.95 ? ` style="filter:drop-shadow(0 0 ${f1(size * 0.08)}px rgba(${AMBER},0.9))"` : ''
    out += `<polygon points="${p}" fill="${fill}" stroke="${stroke}" stroke-width="${f1(Math.max(1, size * 0.025))}" stroke-linejoin="miter"${glow}/>`
  }
  return out
}

