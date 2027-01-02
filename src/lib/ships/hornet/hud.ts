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
import { speedDigits } from '../speedDigits'

export { speedDigits }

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
  /** The highest top of a control standing under the digits (a racer's JUMP over LOOK on a narrow phone), px: the
   * whole unit stays above it. */
  keepAbove?: number
}

/** The Chevron's stroke at a share k of the top speed, between `t0` and `t1`. */
export const chevronThick = (k: number, t0: number, t1: number): number => t0 + (t1 - t0) * Math.pow(Math.min(1, Math.max(0, k)), 1.35)

/** The fill: the bike's colour, the default's yellow a little brighter on the screen (the study's #ffc400). */
export const chevronFill = (c: HornetColour): string => (c === hornetColour(null) ? '#ffc400' : c.chrome ? '#e4e8ee' : c.main)

const f1 = (v: number): string => v.toFixed(1)
const P = (pts: ReadonlyArray<readonly [number, number]>): string => pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ')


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
  // On a phone one unit, low over the bike's cowl, between the throttle and JUMP (owner, 2026-12-31: "the bike HUD is
  // oddly high. It should be closer to the bike at the bottom of the screen" and "I didn't even notice the speed. Can
  // we put that near the HUD?"): the chevron with its arms' foot a little under the screen's middle, the digits under
  // it and the pips under them, all over the controls along the bottom.
  const floor = h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0))) - 40 * s
  const size = 46 * s
  const unit = 6 * s + size * 0.78 + size * 0.4
  const lowFoot = Math.min(h * 0.615, h * (1 - Math.min(0.6, Math.max(0, o.clearBottom ?? 0))) - 8 * s - unit,
    o.keepAbove !== undefined && Number.isFinite(o.keepAbove) ? o.keepAbove - 8 * s - unit : Infinity)
  const cx = w / 2, hw = (phone ? 68 : 190) * s, hh = (phone ? 44 : 96) * s, tmax = (phone ? 26 : 54) * s
  // Wide, the unit stands as the study had it, lifted whole just enough that the pips' foot clears a control under the
  // digits (keepAbove: a vehicle's EXIT at the bottom's middle, hud/VehicleHud.tsx).
  const wideY = Math.min(764 * sy, floor)
  const wideLift = !phone && o.keepAbove !== undefined && Number.isFinite(o.keepAbove) ? Math.max(0, wideY + size * 0.385 - (o.keepAbove - 8 * s)) : 0
  const ay = phone ? lowFoot - hh : 640 * sy - wideLift
  const t = chevronThick(k, 1.6 * s, tmax)
  const vee = (tt: number): string => P([[cx, ay], [cx + hw, ay + hh], [cx + hw - tt * 1.5, ay + hh], [cx, ay + tt * 1.05], [cx - hw + tt * 1.5, ay + hh], [cx - hw, ay + hh]])
  let out = `<defs><filter id="hc-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1((phone ? 5 : 7) * s)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  out += `<filter id="hc-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(2.2 * s)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  out += `<filter id="hc-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000" flood-opacity="0.85"/></filter></defs>`
  // One group round everything drawn, so the page can measure the unit (terrain/TrackLapHud.tsx keeps clear of it).
  out += '<g class="hud-readout">'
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
  // The digits and pips: on a phone under the chevron, one unit with it; wide, under it in the middle.
  const d = speedDigits(speed)
  // The throttle's four stages, a centred row of small chevrons pointing forward (up) right under the digits, sized to
  // them, so the speed and the stage read as one (coordinator, 2026-12-31: the pips had stood off to the side, across
  // the chevron's arm). Lit as far as the speed has reached; the last in the bike's rare colour.
  const pips = (yTop: number): string => {
    const pw = size * 0.34, ph = size * 0.15, th = size * 0.075, gapX = size * 0.1
    const x0 = cx - (4 * pw + 3 * gapX) / 2
    let p = ''
    for (let i = 0; i < 4; i++) {
      const on = speed >= ((i + 1) * top) / 4, px = x0 + i * (pw + gapX)
      p += `<polygon points="${P([[px, yTop + ph], [px + pw / 2, yTop], [px + pw, yTop + ph], [px + pw, yTop + ph + th], [px + pw / 2, yTop + th], [px, yTop + ph + th]])}" fill="${on ? (i === 3 ? rare : fill) : 'rgba(0,0,0,0.25)'}" stroke="${on ? '#fff' : 'rgba(255,255,255,0.5)'}" stroke-width="1" stroke-linejoin="miter"/>`
    }
    return p
  }
  const font = `font-family="'Monaspace Argon', 'Monaspace Krypton', ui-monospace, monospace" font-weight="700" fill="#fff"`
  // Under the chevron's feet, between its arms' ends: nothing of the cluster crosses a line of it.
  const y = phone ? ay + hh + 6 * s + size * 0.78 : wideY - wideLift
  out += `<g filter="url(#hc-sh)"><text x="${f1(cx)}" y="${f1(y)}" text-anchor="middle" font-size="${f1(size)}" ${font}><tspan fill="rgba(255,255,255,0.28)">${d.dim}</tspan><tspan>${d.lit}</tspan></text>`
  out += `<text x="${f1(cx + size * 0.95)}" y="${f1(y)}" font-size="${f1(Math.max(9, size * 0.23))}" letter-spacing="1.5" ${font}>G/S</text>`
  out += pips(y + size * 0.16) + '</g></g>'
  return out
}
