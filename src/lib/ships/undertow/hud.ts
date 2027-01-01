/**
 * hud.ts - UNDERTOW's display on the screen from the seat: the speed as a number and nothing else (owner, 2026-12-31:
 * "the numbers should still show on the hud, just not the pips that filled up with the 32g increments"). THE KEEL's
 * bars, blades and stage pips are gone: the nose's light along the hood is the speed's picture (model.ts), this the
 * one figure on the screen (the dash in the seat shows none). From behind the speed plate shows it (hud/ShipSpeed.tsx).
 * One SVG picture for the screen (terrain/ShipScreenHud.tsx), pure: a string from numbers.
 */

import { speedDigits } from '../speedDigits'

export interface SpeedInput { w: number; h: number; speed: number; top: number; clearBottom?: number }

const f1 = (v: number): string => (Number.isFinite(v) ? v : 0).toFixed(1)

/** The number and G/S, an SVG document's inside (no <svg> element), for a picture `w` by `h`: low in the middle, over the controls. */
export function speedSvg(o: SpeedInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const s = phone ? Math.min(w / 390, h / 844) : Math.min(w / 1440, h / 900)
  const bottom = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0)))
  const size = (phone ? 40 : 48) * s
  const cx = w / 2
  // On a phone over the thumbs' controls (LOOK stands from about 62% down), on a wide screen low in the middle.
  const y = phone ? Math.min(h * 0.58, bottom - size * 1.2) : Math.min(h * 0.84, bottom - size * 0.9)
  const d = speedDigits(speed)
  const font = `font-family="'Monaspace Krypton', 'Monaspace Argon', ui-monospace, monospace" font-weight="500" fill="#fff"`
  let out = `<defs><filter id="uw-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  out += `<g filter="url(#uw-sh)"><text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font}>G/S</text></g>`
  return out
}
