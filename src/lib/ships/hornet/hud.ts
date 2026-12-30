/**
 * hud.ts - the Cyber Hornet's own HUD, THE CHEVRON (owner, 2026-12-29, round 4; onosendai/cyber-hornet-2026-12-29/
 * round4/sandbox/hud.html): an arrowhead under the way ahead whose stroke swells with the speed until it is a solid
 * delta, the speed in three digits beside it and four pips for 32, 64, 96 and 128. No words to read but G/S; nothing
 * of any other ship's.
 *
 * | Part | What |
 * |---|---|
 * | the chevron | a hairline at rest, growing slowly, most of its growth in the last third (t0 + (t1 - t0) k^1.35, k = speed / top); filled in the bike's colour; over 93 percent of the top its edge takes the rare block's colour, white otherwise |
 * | its ticks | at 32, 64 and 96 across its middle: dark once passed |
 * | two echoes | thin lines ahead of it, brighter with the speed |
 * | the digits | three, leading zeros dimmed; G/S under them |
 * | the pips | one each for 32, 64, 96 and 128; the last in the rare colour |
 *
 * Drawn as one SVG picture for the screen (terrain/ShipOverlay.tsx), laid out for an upright phone or a wide screen
 * as the study was. Pure: a string from numbers.
 */

import { hornetColour, type HornetColour } from './palette'

export interface ChevronInput {
  /** The picture's size, CSS pixels. */
  w: number
  h: number
  /** How fast, and the top, gibsons a second. */
  speed: number
  top: number
  colour: HornetColour
  /** How much of the height the controls along the bottom take (0 to 1): the digits and pips stay above them. */
  clearBottom?: number
}

/** The Chevron's stroke at a share k of the top speed, between `t0` and `t1`. */
export const chevronThick = (k: number, t0: number, t1: number): number => t0 + (t1 - t0) * Math.pow(Math.min(1, Math.max(0, k)), 1.35)

/** The fill: the bike's colour, the default's yellow a little brighter on the screen (the study's #ffc400). */
export const chevronFill = (c: HornetColour): string => (c === hornetColour(null) ? '#ffc400' : c.chrome ? '#e4e8ee' : c.main)

const f1 = (v: number): string => v.toFixed(1)
const P = (pts: ReadonlyArray<readonly [number, number]>): string => pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ')

/** The three digits, leading zeros dimmed (at most two). */
export function speedDigits(speed: number): { dim: string; lit: string } {
  const n = String(Math.max(0, Math.min(999, Math.round(Number.isFinite(speed) ? speed : 0)))).padStart(3, '0')
  const lead = Math.min(2, (n.match(/^0*/) ?? [''])[0].length)
  return { dim: n.slice(0, lead), lit: n.slice(lead) }
}

/** The whole HUD, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function chevronSvg(o: ChevronInput): string {
  const { w, h } = o
  const phone = w < h
  const top = o.top > 0 ? o.top : 128
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const k = Math.min(1, speed / top)
  const fill = chevronFill(o.colour)
  const rare = o.colour.chrome ? '#ffffff' : o.colour.main
  const hot = k > 0.93
  const edge = hot ? rare : '#fff'
  // The study's layout at 390 by 844 and 1440 by 900, kept in proportion to the screen.
  const sx = phone ? w / 390 : w / 1440, sy = phone ? h / 844 : h / 900, s = Math.min(sx, sy)
  const cx = w / 2, ay = (phone ? 428 : 640) * sy, hw = (phone ? 96 : 190) * s, hh = (phone ? 58 : 96) * s, tmax = (phone ? 34 : 54) * s
  const t = chevronThick(k, 1.6 * s, tmax)
  const vee = (tt: number): string => P([[cx, ay], [cx + hw, ay + hh], [cx + hw - tt * 1.5, ay + hh], [cx, ay + tt * 1.05], [cx - hw + tt * 1.5, ay + hh], [cx - hw, ay + hh]])
  let out = `<defs><filter id="hc-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1((phone ? 5 : 7) * s)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  out += `<filter id="hc-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(2.2 * s)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  out += `<filter id="hc-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  out += `<polygon points="${vee(tmax + 3 * s)}" fill="rgba(0,0,0,0.22)" stroke="rgba(255,255,255,0.32)" stroke-width="1"/>`
  out += `<polygon points="${vee(t)}" fill="${fill}" stroke="${edge}" stroke-width="${hot ? 2.5 : 1.2}" stroke-linejoin="miter" filter="url(#${k > 0.4 ? 'hc-glow' : 'hc-soft'})"/>`
  for (const mk of [top / 4, top / 2, (top * 3) / 4]) {
    const tt = chevronThick(mk / top, 1.6 * s, tmax)
    out += `<line x1="${f1(cx - 5 * s)}" y1="${f1(ay + tt * 1.05)}" x2="${f1(cx + 5 * s)}" y2="${f1(ay + tt * 1.05)}" stroke="${speed >= mk ? '#111' : 'rgba(255,255,255,0.6)'}" stroke-width="1.2"/>`
  }
  const gap = (phone ? 26 : 40) * s
  for (let i = 1; i <= 2; i++) {
    const r = 1 - i * 0.22
    out += `<polyline points="${P([[cx - hw * r, ay + hh * r - i * gap], [cx, ay - i * gap], [cx + hw * r, ay + hh * r - i * gap]])}" fill="none" stroke="#fff" stroke-opacity="${((0.5 - i * 0.14) * (0.3 + 0.7 * k)).toFixed(3)}" stroke-width="1"/>`
  }
  // The digits and pips: on a phone at the right under the chevron, kept over the controls along the bottom; wide, under it in the middle.
  const floor = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0))) - 40 * s
  const d = speedDigits(speed)
  const pip = (x: number, y: number, pw: number): string => {
    let p = ''
    for (let i = 0; i < 4; i++) {
      const on = speed >= ((i + 1) * top) / 4, px = x + i * (pw + 4 * s)
      p += `<polygon points="${P([[px, y], [px + pw * 0.3, y - 4 * s], [px + pw, y - 4 * s], [px + pw * 0.7, y], [px + pw, y + 4 * s], [px + pw * 0.3, y + 4 * s]])}" fill="${on ? (i === 3 ? rare : fill) : 'none'}" stroke="${on ? '#fff' : 'rgba(255,255,255,0.45)'}" stroke-width="1"/>`
    }
    return p
  }
  const font = `font-family="'Monaspace Argon', 'Monaspace Krypton', ui-monospace, monospace" font-weight="700" fill="#fff"`
  if (phone) {
    const size = 54 * s, x = w - 14 * s, y = Math.min(548 * sy, floor - 30 * s)
    out += `<g filter="url(#hc-sh)"><text x="${f1(x)}" y="${f1(y)}" text-anchor="end" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
    out += `<text x="${f1(x + 4 * s)}" y="${f1(y + size * 0.3)}" text-anchor="end" font-size="${f1(Math.max(9, size * 0.22))}" letter-spacing="1.5" ${font}>G/S</text></g>`
    out += pip(x - 4 * 22 * s, y + 26 * s, 18 * s)
  } else {
    const size = 46 * s, y = Math.min(764 * sy, floor)
    out += `<g filter="url(#hc-sh)"><text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
    out += `<text x="${f1(cx + size * 0.98)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.22))}" letter-spacing="1.5" ${font}>G/S</text></g>`
    out += pip(cx - 240 * s, y - 14 * s, 22 * s)
  }
  return out
}
