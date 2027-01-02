/**
 * hud.ts - TRIARCH's own display (the design's: onosendai/ships/cruiser-design-2027-01-02/round-3, gen/hud.mjs and
 * lasers/07-hud-reticle.png): thin sapphire and white lines over the scene, white gold for the gauges, Singularity
 * violet for the overboost and the cores. Plain words only: THROTTLE, CORES, CHAIN GUN, LASER, GIBSONS PER SECOND,
 * OVERBOOST. Nothing of any other ship's.
 *
 * | Part | What |
 * |---|---|
 * | the speed | a thin arc that fills with the speed to 128 and on, in violet, to 192; large thin numerals under it; GIBSONS PER SECOND, or OVERBOOST while it burns. At the top of the screen, between the page's own corners (the hotbar has the bottom) |
 * | THROTTLE | four chamfered cells, 32, 64, 96 and 128, lit up to the step asked, and a violet band over them for the overboost: always drawn, so nothing moves when it lights |
 * | CORES | two violet diamonds, the two Singularity cores: steady, brighter on the overboost |
 * | CHAIN GUN | its rounds, and a short bar that fills as the barrels come up to speed |
 * | LASER | a bar that fills over the three seconds of focus |
 * | the reticle | where the aim falls: the chain gun's broken ring while it turns; the PRISM's ten coloured ticks closing on a ring as the hold focuses, a solid diamond and a bright ring at full focus, its hold bar under it (the design's, number for number) |
 *
 * One SVG picture for the whole screen, from the seat and from behind (lib/ships/flight.ts ShipLook screenHudWhole).
 * Every part keeps its place and size whatever it shows. triarchHudSvg is pure: a string from numbers.
 */

import { shipFlight } from '../flight'
import { gunFx, seatAimScreen, seatGun, seatPod } from '../seatWeapon'
import { PRISM_FOCUS_S, PRISM_SPECTRUM_HEX, prismAt, prismFx, prismGlow } from './prism'

/** The display's colours: sapphire (the accent), white, white gold (the gauges' lines), Singularity violet. */
export const SAPPHIRE = '#59c2ff', WHITE = '#ffffff', GOLD = '#ffe9b8', VIOLET = '#cf95ff'
const FONT = "'Monaspace Krypton', ui-monospace, 'SF Mono', Menlo, Consolas, monospace"

export interface TriarchHudInput {
  /** The picture's size, CSS pixels. */
  w: number
  h: number
  /** How fast, gibsons a second. */
  speed: number
  /** The throttle's step, 0 to 4, and the overboost, 0 to 1. */
  step: number
  burn: number
  /** The chain gun: its rounds (null: none shown), whether it is held, and its barrels' speed, 0 to 1. */
  rounds: number | null
  gunHeld: boolean
  gunSpeed: number
  /** The laser: whether it is held (or just let go: `laserGlow` 0 to 1), and how far into its focus, s. */
  laserHeld: boolean
  laserGlow: number
  laserT: number
  /** Where the aim falls on the screen, CSS pixels; left out, the middle. */
  aim?: { x: number; y: number }
}

const f1 = (v: number): string => (Math.round(v * 10) / 10).toString()
const hex2 = (v: number): string => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
/** A colour `t` of the way to white. */
export function toWhite(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16), k = Math.min(1, Math.max(0, t))
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return `#${hex2(r + (255 - r) * k)}${hex2(g + (255 - g) * k)}${hex2(b + (255 - b) * k)}`
}
/** A chamfered cell: its top left and bottom right corners cut by `c`. */
const cell = (x: number, y: number, bw: number, bh: number, c: number): string => `M${f1(x + c)},${f1(y)} H${f1(x + bw)} V${f1(y + bh - c)} L${f1(x + bw - c)},${f1(y + bh)} H${f1(x)} V${f1(y + c)} Z`
/** A point on a circle round (cx, cy): `deg` clockwise from straight up. */
const on = (cx: number, cy: number, r: number, deg: number): [number, number] => { const a = (deg * Math.PI) / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)] }
const arc = (cx: number, cy: number, r: number, a0: number, a1: number): string => {
  const [x0, y0] = on(cx, cy, r, a0), [x1, y1] = on(cx, cy, r, a1)
  return `M${f1(x0)},${f1(y0)} A${f1(r)},${f1(r)} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${f1(x1)},${f1(y1)}`
}
const text = (x: number, y: number, s: string, size: number, fill: string, o: { anchor?: string; weight?: number; spacing?: number; opacity?: number } = {}): string =>
  `<text x="${f1(x)}" y="${f1(y)}" font-family="${FONT}" font-size="${f1(size)}" font-weight="${o.weight ?? 400}" letter-spacing="${o.spacing ?? 0.14}em" text-anchor="${o.anchor ?? 'middle'}" fill="${fill}"${o.opacity !== undefined ? ` fill-opacity="${o.opacity}"` : ''}>${s}</text>`

/** The speed's arc: its sweep either side of straight up, degrees, and where 128 stands on it as a share. */
const SWEEP = 62, FULL_AT = 128 / 192

/**
 * The PRISM's reticle at `t` seconds into the hold, about (cx, cy), at `k` of the design's size (its box is 300 wide):
 * ten ticks, five a side in the spectrum, red outermost, closing on the ring; brackets outside them; at full focus a
 * solid diamond and a bright ring; the hold bar under it.
 */
export function prismReticle(cx: number, cy: number, t: number, k = 1, opacity = 1): string {
  const p = prismAt(t)
  let s = `<g opacity="${f1(opacity)}">`
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(p.ring * k)}" fill="none" stroke="${WHITE}" stroke-opacity="${p.focused ? 1 : 0.55}" stroke-width="${p.focused ? 2.4 : 1.2}"/>`
  for (const side of [1, -1]) {
    for (let i = 0; i < 5; i++) {
      // Violet innermost, red outermost (prism.ts PRISM_SPECTRUM), each a fifth of the spread farther out.
      const x = cx + side * (p.spread * k * (i + 1)) / 5
      s += `<line x1="${f1(x)}" y1="${f1(cy - 9 * k)}" x2="${f1(x)}" y2="${f1(cy + 9 * k)}" stroke="${toWhite(PRISM_SPECTRUM_HEX[i], p.white)}" stroke-width="2.4" stroke-linecap="square"/>`
    }
    const bx = cx + side * (p.spread + 16) * k
    s += `<path d="M${f1(bx - side * 8 * k)},${f1(cy - 16 * k)} H${f1(bx)} V${f1(cy + 16 * k)} H${f1(bx - side * 8 * k)}" fill="none" stroke="${WHITE}" stroke-opacity="0.8" stroke-width="1.2"/>`
  }
  if (p.focused) s += `<path d="M${f1(cx)},${f1(cy - 6 * k)} L${f1(cx + 6 * k)},${f1(cy)} L${f1(cx)},${f1(cy + 6 * k)} L${f1(cx - 6 * k)},${f1(cy)} Z" fill="${WHITE}"/>`
  else s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="1.4" fill="${WHITE}"/>`
  // The hold bar: 180 wide in the design, filled by the share of the focus held.
  const bw = 180 * k, by = cy + 84 * k
  s += `<rect x="${f1(cx - bw / 2)}" y="${f1(by)}" width="${f1(bw)}" height="3" fill="${WHITE}" fill-opacity="0.25"/>`
  s += `<rect x="${f1(cx - bw / 2)}" y="${f1(by)}" width="${f1((bw * p.t) / PRISM_FOCUS_S)}" height="3" fill="${WHITE}"/>`
  return `${s}</g>`
}

/** The chain gun's reticle: a broken sapphire ring that closes as the barrels come up to speed, four ticks and a dot. */
function gunReticle(cx: number, cy: number, speed: number, resists: boolean): string {
  const r = 15, c = 2 * Math.PI * r, dash = (c / 4) * (0.55 + 0.35 * Math.min(1, Math.max(0, speed)))
  let s = `<g opacity="${resists ? 0.5 : 1}"><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="none" stroke="${SAPPHIRE}" stroke-width="1.5" stroke-dasharray="${f1(dash)} ${f1(c / 4 - dash)}" transform="rotate(${f1(-((dash / r) * 90) / Math.PI)} ${f1(cx)} ${f1(cy)})"/>`
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="1.6" fill="${WHITE}"/>`
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) s += `<line x1="${f1(cx + dx * 20)}" y1="${f1(cy + dy * 20)}" x2="${f1(cx + dx * 26)}" y2="${f1(cy + dy * 26)}" stroke="${WHITE}" stroke-width="1.5"/>`
  return `${s}</g>`
}

/** The whole display, an SVG document's inside (no <svg> element), for a picture `w` by `h`. */
export function triarchHudSvg(o: TriarchHudInput): string {
  const { w, h } = o
  const phone = w < h
  const speed = Math.max(0, Number.isFinite(o.speed) ? o.speed : 0)
  const burn = Math.min(1, Math.max(0, o.burn)), burning = burn > 0.5
  const step = Math.min(4, Math.max(0, Math.round(o.step)))
  let s = `<g filter="drop-shadow(0 0 3px rgba(2,8,20,0.9))">`

  // ---- the speed: an arc, the numerals, its words, and THROTTLE under them --------------------------------------
  // At the top of the screen in both views, between the page's own corners; on a phone held upright under its top rows.
  const R = phone ? Math.min(112, w * 0.27) : 150
  const top = phone ? 182 : 30
  const cx = w / 2, cy = top + R
  const share = Math.min(1, speed / 192)
  const a0 = -SWEEP, aFull = -SWEEP + 2 * SWEEP * FULL_AT, a1 = SWEEP
  // A soft shade behind it, fading to nothing: the words read over the bridge's bright canopy frame as over open space.
  s += `<defs><radialGradient id="triarch-hud-shade"><stop offset="0" stop-color="#030812" stop-opacity="0.62"/><stop offset="0.6" stop-color="#030812" stop-opacity="0.45"/><stop offset="1" stop-color="#030812" stop-opacity="0"/></radialGradient></defs>`
  s += `<ellipse cx="${f1(cx)}" cy="${f1(top + R * 0.62)}" rx="${f1(R * 1.45)}" ry="${f1(R * 0.95)}" fill="url(#triarch-hud-shade)"/>`
  s += `<path d="${arc(cx, cy, R, a0, aFull)}" fill="none" stroke="${GOLD}" stroke-opacity="0.4" stroke-width="2"/>`
  s += `<path d="${arc(cx, cy, R, aFull, a1)}" fill="none" stroke="${VIOLET}" stroke-opacity="0.45" stroke-width="2"/>`
  // Ticks at each step, and at the overboost's end.
  for (const v of [0, 32, 64, 96, 128, 192]) {
    const a = a0 + 2 * SWEEP * (v / 192), [x0, y0] = on(cx, cy, R + 4, a), [x1, y1] = on(cx, cy, R + (v === 128 || v === 192 || v === 0 ? 11 : 8), a)
    s += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="${v > 128 ? VIOLET : GOLD}" stroke-opacity="0.85" stroke-width="1.2"/>`
  }
  if (share > 0.002) {
    const aNow = a0 + 2 * SWEEP * share
    s += `<path d="${arc(cx, cy, R, a0, Math.min(aNow, aFull))}" fill="none" stroke="${WHITE}" stroke-width="3"/>`
    if (aNow > aFull) s += `<path d="${arc(cx, cy, R, aFull, aNow)}" fill="none" stroke="${VIOLET}" stroke-width="3.4"/>`
    const [mx, my] = on(cx, cy, R + 3, aNow), [nx, ny] = on(cx, cy, R - 9, aNow)
    s += `<line x1="${f1(mx)}" y1="${f1(my)}" x2="${f1(nx)}" y2="${f1(ny)}" stroke="${aNow > aFull ? VIOLET : SAPPHIRE}" stroke-width="2"/>`
  }
  const numSize = phone ? 50 : 62
  const numY = top + (phone ? 70 : 84)
  s += text(cx, numY, String(Math.round(speed)), numSize, burning ? VIOLET : WHITE, { weight: 200, spacing: 0.02 })
  s += text(cx, numY + (phone ? 17 : 20), burning ? 'OVERBOOST' : 'GIBSONS PER SECOND', phone ? 9 : 10.5, burning ? VIOLET : GOLD, { spacing: 0.2 })
  // THROTTLE: four cells and the overboost's band over them, in a row under the words.
  const cw = phone ? 24 : 30, ch = 7, gap = 4, rowW = cw * 4 + gap * 3, rx = cx - rowW / 2, ry = numY + (phone ? 31 : 36)
  for (let i = 0; i < 4; i++) {
    const lit = i < step || burning
    s += `<path d="${cell(rx + i * (cw + gap), ry, cw, ch, 2.5)}" fill="${SAPPHIRE}" fill-opacity="${lit ? 0.95 : 0.08}" stroke="${SAPPHIRE}" stroke-opacity="${lit ? 1 : 0.6}" stroke-width="1"/>`
  }
  s += `<path d="${cell(rx, ry - 6, rowW, 3, 1.2)}" fill="${VIOLET}" fill-opacity="${burning ? 1 : 0.2}" stroke="none"/>`
  s += text(cx, ry + ch + 13, 'THROTTLE', phone ? 8.5 : 9.5, GOLD, { spacing: 0.24, opacity: 0.85 })

  // ---- CORES and the weapons: a short column either side of the numerals, outside the arc ---------------------------
  const sideY = numY - (phone ? 18 : 22)
  const lx = phone ? 14 : cx - R - 190, rxr = phone ? w - 14 : cx + R + 190
  const small = phone ? 8.5 : 9.5
  if (!phone) {
    s += `<ellipse cx="${f1(lx + 30)}" cy="${f1(sideY + 10)}" rx="80" ry="44" fill="url(#triarch-hud-shade)"/>`
    s += `<ellipse cx="${f1(rxr - 55)}" cy="${f1(sideY + 18)}" rx="120" ry="52" fill="url(#triarch-hud-shade)"/>`
  }
  // CORES: two violet diamonds, the two Singularity cores.
  s += text(lx, sideY, 'CORES', small, GOLD, { anchor: 'start', spacing: 0.22, opacity: 0.85 })
  for (let i = 0; i < 2; i++) {
    const dx = lx + 8 + i * 22, dy = sideY + 18, d = 7
    s += `<path d="M${f1(dx)},${f1(dy - d)} L${f1(dx + d)},${f1(dy)} L${f1(dx)},${f1(dy + d)} L${f1(dx - d)},${f1(dy)} Z" fill="${VIOLET}" fill-opacity="${f1(0.55 + 0.45 * burn)}" stroke="${VIOLET}" stroke-width="1"/>`
  }
  // CHAIN GUN: its rounds, and the barrels' spin. LASER: its focus.
  const bw = phone ? 40 : 84
  const row = (y: number, label: string, value: string, fill: number, live: boolean, bar: string): string => {
    const k = Math.min(1, Math.max(0, fill))
    let r = text(rxr, y, label, small, live ? WHITE : GOLD, { anchor: 'end', spacing: 0.22, opacity: live ? 1 : 0.85 })
    if (value) r += text(rxr - bw - 7, y + 13, value, small + 1, WHITE, { anchor: 'end', spacing: 0.04 })
    r += `<rect x="${f1(rxr - bw)}" y="${f1(y + 7)}" width="${f1(bw)}" height="3" fill="${WHITE}" fill-opacity="0.22"/>`
    r += `<rect x="${f1(rxr - bw)}" y="${f1(y + 7)}" width="${f1(bw * k)}" height="3" fill="${bar}"/>`
    return r
  }
  const focus = o.laserHeld ? Math.min(1, o.laserT / PRISM_FOCUS_S) : 0
  s += row(sideY, 'CHAIN GUN', o.rounds === null ? '' : String(Math.max(0, Math.floor(o.rounds))), o.gunSpeed, o.gunHeld, SAPPHIRE)
  s += row(sideY + (phone ? 30 : 32), 'LASER', '', focus, o.laserHeld, toWhite(VIOLET, focus))

  // ---- the reticle, where the aim falls ------------------------------------------------------------------------
  const ax = o.aim?.x ?? w / 2, ay = o.aim?.y ?? h / 2
  const k = phone ? Math.min(1, (w - 24) / 300) : 1
  if (o.laserHeld || o.laserGlow > 0) s += prismReticle(ax, ay, o.laserHeld ? o.laserT : 0, k, o.laserHeld ? 1 : o.laserGlow)
  else if (o.gunHeld || o.gunSpeed > 0.02) s += gunReticle(ax, ay, o.gunSpeed, false)
  else s += `<g opacity="0.7"><circle cx="${f1(ax)}" cy="${f1(ay)}" r="1.4" fill="${WHITE}"/><path d="M${f1(ax - 12)},${f1(ay)} h5 M${f1(ax + 7)},${f1(ay)} h5" stroke="${WHITE}" stroke-width="1.2"/></g>`
  return `${s}</g>`
}

/** Where the aim falls now: what the scene last said (scene/SeatMarks.tsx), if it is fresh. */
function aimNow(): { x: number; y: number } | undefined {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  return seatAimScreen.on && now - seatAimScreen.at < 400 ? { x: seatAimScreen.x, y: seatAimScreen.y } : undefined
}

/** The display as the ship flies now (lib/ships/flight.ts ShipLook screenHud). */
export function triarchHud(o: { w: number; h: number; speed: number }): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  return triarchHudSvg({
    w: o.w, h: o.h, speed: o.speed, step: shipFlight.step, burn: shipFlight.burn,
    rounds: seatPod.rounds, gunHeld: seatGun.held, gunSpeed: seatGun.speed,
    laserHeld: prismFx.held, laserGlow: prismGlow(now), laserT: prismFx.t, aim: aimNow(),
  })
}

/** What the display shows besides the speed, as a short text: it is drawn again when this changes (ShipLook screenHudKey). */
export function triarchHudKey(): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const aim = aimNow()
  return [
    shipFlight.step, Math.round(shipFlight.burn * 10), seatPod.rounds ?? '', seatGun.held ? 1 : 0, Math.round(seatGun.speed * 20),
    prismFx.held ? 1 : 0, Math.round(prismFx.t * 20), Math.round(prismGlow(now) * 8), aim ? `${Math.round(aim.x)},${Math.round(aim.y)}` : '', gunFx.aim.resists ? 1 : 0,
  ].join(':')
}

