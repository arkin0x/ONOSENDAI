/**
 * hud.ts - the Brawler's own display, THE DASH: one amber plate laid along the cockpit's lower dash, under the clear
 * window round the flight point (owner, 2026-12-28: "the ship HUD is too faint when floating above ... bring it down to
 * the bottom where it can fill some of the empty space of the cockpit"), on a dark chamfered backing so it reads bright
 * over anything. Thin Monaspace Krypton.
 *   a short compass tape across its top, ticks hanging from it, a caret at its middle; the heading's number over the
 *     caret, on an upright phone under the speed (dashParts)
 *   the speed in large thin digits in the middle
 *   left of the speed, the throttle: a chevron for each step, lit to the step chosen, a double chevron over them for the
 *     afterburner; under the first, a thin wedge that fills as the analog band eases up (shipDef.ts ShipKind analog);
 *     beside them a rail that fills with the speed the ship has actually reached
 *   right of the speed, the weapons as one locked honeycomb (owner, 2026-12-28): the two launchers' hexagons side by
 *     side, filled while a swarm pod is docked and flaring as a missile leaves that side, the missiles over them; the
 *     gatling's hexagon nested under them, six small circles inside like barrel mouths that brighten while it fires,
 *     its rounds under it
 *   along its foot, a line with its ends turned up: the end on the side you slide toward lights
 *   the way to the target: a small diamond on the tape at the target's bearing, a stem up or down from it as it stands
 *     above or below the nose; further round than the tape shows, a chevron at that end, pointing out
 *
 * And THE RETICLE (owner, 2026-12-28: "an awesome futuristic reticle hud ... like the ship hud"): while FIRE is held, at
 * the flight point, the same lines and colours: a tight centre mark, six ticks round it that close in as the barrels come
 * up to speed and lock there, a thin arc filling over the two second spin-up, a flash as a round strikes, the range to
 * the block under the aim in small numbers, and a red cast when that block is someone else's and resists. It fades out
 * once let go.
 *
 * Plumbing as the Sailfin's (sailfin/hud.ts): hung in the cockpit's own space riding its motion; the lines drawn in the
 * shader, so they keep a pixel's width on any screen; the numbers on a canvas drawn again when one changes, each read from
 * its own box (no box hides another's). A second pass tags the light for the bloom, a trace only (look/hudGlow.ts
 * HUD_GLOW). Every colour leaves through sound().
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DoubleSide, Float32BufferAttribute, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Vector3, ZeroFactor, type IUniform,
} from 'three'
import { hudFont, speedText, type HudPanel, type HudValues } from '../skiff/hud'
import { SOUND } from '../skiff/sound'
import { HUD_TAG, HUD_TAG_BLEND } from '../look/hudGlow'
import { BRAWLER_EYE, SEAT_UPRIGHT, SEAT_WIDE } from './model'
import { coilHalfAngle } from '../gatling'

/** The launchers as the display shows them, and the gatling's rounds. */
export interface BrowPod {
  /** A swarm pod of yours is docked in the launchers. */
  docked: boolean
  /** Missiles you have. */
  missiles: number
  /** Launches so far from each side: a new one flares that side's hexagon. */
  left: number
  right: number
  /** The gatling's rounds, or null for a ship without one. */
  rounds?: number | null
}

/** The gatling as the display shows it (lib/ships/seatWeapon.ts seatGun and gunFx). */
export interface BrowGun {
  /** FIRE held. */
  held: boolean
  /** The barrels' speed, 0 to 1 (1: firing). */
  speed: number
  /** Gibsons to the block under the aim, or null with none in range. */
  aim: number | null
  /** That block resists (someone else's). */
  resists: boolean
  /** When a round last struck a block, and last left, ms (performance.now). */
  hitAt: number
  firedAt: number
}

/** The plate's width over its height, wide and upright. */
export const DASH_RATIO = { wide: 3.4, upright: 4.6 } as const
/**
 * Where the plate's parts sit, in its heights from its middle: the tape's line and half length, the throttle's and the
 * weapons' middles, the foot line and its half length; the heading's number and the speed's (each its middle and its
 * row's height); and how dark the plate is behind them.
 *
 * On an upright phone (owner, 2026-12-28: "on narrow phone, the degrees world rotation is too small to read and in front
 * of a glaring dash. maybe need to move it below the speed, but keep the compass line where it is") the heading sits
 * under the speed, twice its height on the wide screen, the speed a little smaller over it, the tape and its caret where
 * they were; and the plate is darker, so no bright patch of the dash shows through the numbers.
 */
export interface DashParts { tapeY: number; tapeHalf: number; side: number; browY: number; browHalf: number; headY: number; headH: number; speedY: number; speedH: number; back: number }
export function dashParts(upright: boolean): DashParts {
  return upright
    ? { tapeY: 0.3, tapeHalf: 0.55, side: 1.35, browY: -0.44, browHalf: 2.05, headY: -0.27, headH: 0.26, speedY: 0.06, speedH: 0.32, back: 0.78 }
    : { tapeY: 0.3, tapeHalf: 0.6, side: 1.05, browY: -0.44, browHalf: 1.5, headY: 0.41, headH: 0.13, speedY: -0.11, speedH: 0.44, back: 0.42 }
}
/** Degrees of heading the tape shows each side of its middle. */
export const BROW_SPAN = 40

/**
 * The top edge of the dark dash as the seat sees it: the sill's front edge in the middle (the model's own, ship units),
 * and how far up the screen it stands from the eye looking down `dip` (radians, model.ts SEAT_UPRIGHT/SEAT_WIDE dip),
 * as a tangent: over the view's own half height's tangent, its place on the screen.
 */
export const DASH_EDGE: readonly [number, number, number] = [0, 0.87, -1.88]
export function dashEdgeTan(dip: number): number {
  const y0 = DASH_EDGE[1] - BRAWLER_EYE[1], z0 = DASH_EDGE[2] - BRAWLER_EYE[2]
  const c = Math.cos(dip), s = Math.sin(dip)
  const y = y0 * c - z0 * s, z = y0 * s + z0 * c
  return y / Math.max(1e-3, -z)
}

/**
 * Where the plate lies for a screen `aspect` wide for one tall, in half heights from the middle (x in half widths), the
 * view's half height's tangent `tan` (the camera's) and the screen `width` (CSS px), when known.
 *
 * On the dash (owner, 2026-12-29, round 9, on his tablet: "you're going to position the hud in that dead black space
 * above the hotbar on the correctly sized screen right? Seems like it belongs there. make sure to check at every
 * screen size"): its foot a small gap over what stands at the screen's foot (the hotbar; on a phone held upright,
 * where the plate reaches over the seat's buttons, their tops: SEAT_CONTROLS_PX), its top under the dash's edge as the
 * seat sees it at this view (dashEdgeTan over `tan`), a little shorter where the dark is too short for it. Across: in
 * the middle whenever it clears the touch throttle (THROTTLE_PX wide at the left; "the ship HUD is not centred"), else
 * as little right of the middle as clears it.
 */
export function brawlerHudLayout(aspect: number, width?: number, tan?: number): HudPanel {
  const upright = aspect < 1
  const w = width !== undefined && Number.isFinite(width) && width > 0 ? width : upright ? 390 : 1440
  const tall = w / aspect
  const tanV = tan !== undefined && Number.isFinite(tan) && tan > 0 ? tan : Math.tan(((upright ? 120 : 55) * Math.PI) / 360)
  const h0 = upright ? 0.2 : 0.3
  const high0 = (h0 * tall) / 2
  let ratio: number = DASH_RATIO.wide, mid = w / 2
  if (upright) {
    const left = Math.min(w * 0.33, THROTTLE_PX), right = w - 8
    ratio = Math.max(3, Math.min(DASH_RATIO.upright, (right - left) / high0))
    const plate = ratio * high0
    mid = Math.min((left + right) / 2, Math.max(w / 2, left + HUD_GAP_PX + plate / 2))
  }
  // Its foot: over the hotbar, or over the seat's buttons where the plate reaches the column they stand in.
  const plateW = ratio * high0
  const overButtons = upright && mid + plateW / 2 > w - SEAT_COLUMN_PX
  const floorPx = overButtons ? SEAT_CONTROLS_PX : HOTBAR_PX + HUD_GAP_PX
  const floor = -(1 - (2 * floorPx) / tall)
  // Its top: under the dash's edge, with a gap.
  const edge = dashEdgeTan(upright ? (SEAT_UPRIGHT.dip ?? 0) : (SEAT_WIDE.dip ?? 0)) / tanV
  const top = edge - (2 * HUD_GAP_PX) / tall
  const h = Math.max(h0 * 0.7, Math.min(h0, top - floor))
  // The ratio is the plate's width over its height: kept to the width worked out at its full height.
  if (h < h0) ratio = Math.min(upright ? DASH_RATIO.upright * 1.3 : DASH_RATIO.wide * 1.3, (ratio * h0) / h)
  return { x: (2 * mid - w) / w, y: floor + h / 2, h, depth: 2.4, ratio, turn: 0 }
}

/** The least room between the dash HUD and what is round it (the touch throttle, the hotbar, the dash's edge), CSS px. */
export const HUD_GAP_PX = 8
/** How tall the hotbar and the row under it stand from the screen's bottom, CSS px (terrain/Hotbar.tsx, styles.css). */
export const HOTBAR_PX = 110
/** How wide the column of the seat's buttons (JUMP, DOWN, HARDPOINT) is at the screen's right on a touch screen, CSS px. */
export const SEAT_COLUMN_PX = 220

/**
 * How far over the screen's bottom, CSS px, the dash HUD's foot stays on a phone held upright: the tops of JUMP and
 * WEAPON in a seat (styles.css --seat-drop: about 202px, more over a phone's own bottom inset) and a gap.
 */
export const SEAT_CONTROLS_PX = 228

/** The missiles' and the rounds' rows, in the plate's half heights: on a phone held upright near twice as tall, the heading's size. */
export const COUNT_H = { wide: 0.12, upright: 0.22 } as const

/** The touch throttle's width from the screen's left edge, CSS px, and a little room (hud/ShipThrottle.tsx). */
export const THROTTLE_PX = 128

/** The reticle's size, in half heights, wide and upright. */
export const RETICLE_H = { wide: 0.24, upright: 0.2 } as const

/** The numbers' canvas: one row each, top to bottom. */
const NUM_W = 512, HEAD_H = 64, SPEED_H = 128, ROW_H = 64
const ROWS = { head: 0, speed: HEAD_H, missiles: HEAD_H + SPEED_H, rounds: HEAD_H + SPEED_H + ROW_H, range: HEAD_H + SPEED_H + 2 * ROW_H } as const
const NUM_H = HEAD_H + SPEED_H + 3 * ROW_H
const AMBER = '#ffc259', HOT = '#fff0d2', ORANGE = '#ff8a24', RED = '#ff4a3a'
const lin = (hex: string): string => `vec3(${[1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2).toFixed(4)).join(', ')})`
/** Thin: the lightest of the HUD's own cuts (skiff/hud.ts HUD_FONT_WEIGHTS). */
const WEIGHT = 200
/**
 * The missiles and the rounds: the HUD's heaviest cut (owner, 2026-12-28, on a phone: "i also cant read the ammo counts
 * in the hud on my phone, its too small and light"; light meant the weight), and drawn larger (COUNT_H).
 */
const COUNT_WEIGHT = 400
const fontOf = (px: number, weight: number = WEIGHT): string => `${weight} ${Math.round(px)}px 'Skiff HUD', 'Monaspace Krypton', ui-monospace, monospace`

type Ctx = CanvasRenderingContext2D
function number(c: Ctx, s: string, x: number, y: number, px: number, color: string, weight: number = WEIGHT): void {
  c.font = fontOf(px, weight); c.textAlign = 'center'; c.textBaseline = 'middle'
  c.save(); c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = Math.max(8, px * 0.16); c.globalAlpha = 0.3; c.fillStyle = '#000000'; c.fillText(s, x, y); c.fillText(s, x, y); c.restore()
  c.globalAlpha = 1; c.fillStyle = color; c.fillText(s, x, y)
}
/** What the canvas shows. */
interface Shown { heading: string; speed: string; hot: boolean; missiles: string | null; rounds: string | null; range: string | null }
const countText = (n: number, most: number): string => String(Math.max(0, Math.min(most, Math.floor(Number.isFinite(n) ? n : 0))))
/** The numbers, each in its own row: the heading, the speed, the missiles, the rounds, the reticle's range. */
export function drawDashNumbers(c: Ctx, v: Shown): void {
  c.clearRect(0, 0, NUM_W, NUM_H)
  number(c, v.heading, NUM_W / 2, ROWS.head + HEAD_H / 2 + 2, 50, AMBER)
  number(c, v.speed, NUM_W / 2, ROWS.speed + SPEED_H / 2 + 4, 124, v.hot ? HOT : AMBER)
  if (v.missiles !== null) number(c, v.missiles, NUM_W / 2, ROWS.missiles + ROW_H / 2 + 2, 52, AMBER, COUNT_WEIGHT)
  if (v.rounds !== null) number(c, v.rounds, NUM_W / 2, ROWS.rounds + ROW_H / 2 + 2, 52, AMBER, COUNT_WEIGHT)
  if (v.range !== null) number(c, v.range, NUM_W / 2, ROWS.range + ROW_H / 2 + 2, 50, AMBER)
}
const keyOf = (v: Shown): string => `${v.heading}|${v.speed}|${v.hot ? 1 : 0}|${v.missiles ?? '-'}|${v.rounds ?? '-'}|${v.range ?? '-'}`

/** The share of the canvas's height up to a row's bottom (texture v runs up), and a row's height. */
const rowV = (top: number, high: number): string => `vec2(${(1 - (top + high) / NUM_H).toFixed(5)}, ${(high / NUM_H).toFixed(5)})`

const VERT = /* glsl */ `uniform mat4 uMove; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * uMove * vec4(position, 1.0); }`
const COMMON = /* glsl */ `
uniform sampler2D face; uniform float uGain; uniform float uRatio;
varying vec2 vUv;
${SOUND}${HUD_TAG}
float ln(float d, float w, float px) { return 1.0 - smoothstep(w, w + px, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
// A chevron pointing up, its middle at c, half as wide as w, as tall as h.
float chev(vec2 p, vec2 c, float w, float h) { return min(seg(p, c + vec2(-w, -h * 0.5), c + vec2(0.0, h * 0.5)), seg(p, c + vec2(0.0, h * 0.5), c + vec2(w, -h * 0.5))); }
// Distance to a hexagon's edge (pointed at top and bottom), r across its flats' half; below zero inside.
float hexd(vec2 p, float r) { const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p.yx); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
// A number from its row of the canvas: the box centred at c, h tall (its width the row's), the row (bottom, height) in v.
vec4 row(vec2 p, vec2 c, float h, float aspect, vec2 v) {
  vec2 b = (p - c) / vec2(h * aspect, h) + 0.5;
  if (b.x <= 0.0 || b.x >= 1.0 || b.y <= 0.0 || b.y >= 1.0) return vec4(0.0);
  return texture2D(face, vec2(b.x, v.x + b.y * v.y));
}
vec3 lift(vec4 t) { return pow(max(t.rgb, vec3(1e-5)), vec3(2.2)) * t.a; }
`

const DASH_FRAG = /* glsl */ `
uniform float uHeading; uniform float uStep; uniform float uSteps; uniform float uShare; uniform float uBurn; uniform float uEase; uniform float uBand;
uniform float uTarget; uniform float uShow; uniform float uAbove; uniform float uStrafe; uniform float uPod; uniform float uFlareL; uniform float uFlareR; uniform float uCount;
uniform float uRounds; uniform float uGunLit;
uniform float uTapeY; uniform float uTapeHalf; uniform float uSide; uniform float uBrowY; uniform float uBrowHalf;
uniform float uCountH; uniform float uHeadY; uniform float uHeadH; uniform float uSpeedY; uniform float uSpeedH; uniform float uBack;
${COMMON}
void main() {
  vec2 p = vec2((vUv.x - 0.5) * uRatio, vUv.y - 0.5);
  float px = max(fwidth(p.y), 1e-5);
  vec3 amber = ${lin(AMBER)}, hot = ${lin(HOT)}, orange = ${lin(ORANGE)};
  vec3 col = vec3(0.0); float solid = 0.0;
  const float SPAN = ${BROW_SPAN.toFixed(1)};

  // The backing: a dark chamfered plate the whole display sits on, its rim a faint amber line.
  vec2 q = abs(p) - vec2(uRatio * 0.5 - 0.02, 0.48);
  float box = max(q.x, q.y), cut = (abs(p.x) + abs(p.y)) - (uRatio * 0.5 + 0.48 - 0.12);
  float plate = max(box, cut * 0.7071);
  float inPlate = 1.0 - smoothstep(-px, 0.0, plate);
  float rim = ln(plate, px * 0.5, px) * 0.35;
  col += amber * rim; solid = max(solid, rim);

  // The compass tape: a straight line, ticks hanging from it each ten degrees, longer each thirty, longest at the quarters. Its ends fade.
  float inTape = 1.0 - smoothstep(uTapeHalf - 0.12, uTapeHalf, abs(p.x));
  float tape = ln(p.y - uTapeY, px * 0.5, px) * inTape;
  col += amber * tape * 0.6; solid = max(solid, tape * 0.6);
  float per = uTapeHalf / SPAN;
  float deg = uHeading + p.x / per;
  float d10 = abs(fract(deg / 10.0 + 0.5) - 0.5) * 10.0 * per;
  float d30 = abs(fract(deg / 30.0 + 0.5) - 0.5) * 30.0 * per;
  float d90 = abs(fract(deg / 90.0 + 0.5) - 0.5) * 90.0 * per;
  float under = uTapeY - p.y;
  float hang = step(0.0, under);
  float t10 = ln(d10, px * 0.5, px) * hang * (1.0 - smoothstep(0.035, 0.035 + px, under));
  float t30 = ln(d30, px * 0.5, px) * hang * (1.0 - smoothstep(0.06, 0.06 + px, under));
  float t90 = ln(d90, px * 0.7, px) * hang * (1.0 - smoothstep(0.085, 0.085 + px, under));
  float ticks = max(max(t10 * 0.5, t30 * 0.8), t90) * inTape;
  col += amber * ticks; solid = max(solid, ticks);
  vec2 ct = vec2(0.0, uTapeY + 0.012);
  float caret = ln(min(seg(p, ct, ct + vec2(-0.03, 0.035)), seg(p, ct, ct + vec2(0.03, 0.035))), px * 0.5, px);
  col += amber * caret; solid = max(solid, caret);

  // The target on the tape.
  float far = step(SPAN, abs(uTarget));
  float tx = clamp(uTarget * per, -uTapeHalf + 0.04, uTapeHalf - 0.04);
  vec2 tc = vec2(tx, uTapeY - 0.045);
  vec2 dq = abs(p - tc);
  float dia = (dq.x + dq.y) / 0.026 - 1.0, dpx = px / 0.026;
  float diamond = max(ln(dia, dpx * 0.6, dpx), (1.0 - smoothstep(0.0, dpx, dia)) * (1.0 - smoothstep(2.0, 5.0, abs(uTarget)))) * (1.0 - far);
  vec2 ec = vec2(sign(uTarget) * (uTapeHalf + 0.05), uTapeY);
  vec2 eq = vec2((p.y - ec.y), (p.x - ec.x) * sign(uTarget));
  float end = ln(chev(eq, vec2(0.0, 0.0), 0.035, 0.05), px * 0.6, px) * far;
  float up = clamp(uAbove / 45.0, -1.0, 1.0);
  float stemLen = 0.02 + 0.06 * abs(up);
  float stemFrom = up > 0.0 ? tc.y + 0.03 : tc.y - 0.03;
  float stem = ln(p.x - tc.x, px * 0.5, px) * step(min(stemFrom, stemFrom + sign(up) * stemLen), p.y) * step(p.y, max(stemFrom, stemFrom + sign(up) * stemLen)) * step(3.0, abs(uAbove)) * (1.0 - far);
  float mark = max(max(diamond, end), stem) * uShow;
  col += amber * mark * 1.15; solid = max(solid, mark);

  // The throttle, left of the speed: a chevron a step, lit to the step chosen; a double one over them for the burn.
  float sx = -uSide;
  for (int i = 0; i < 4; i++) {
    float n = float(i + 1);
    float has = step(n, uSteps + 0.5);
    float on = smoothstep(n - 0.6, n - 0.4, uStep);
    float cv = ln(chev(p, vec2(sx, -0.26 + 0.115 * float(i)), 0.075, 0.05), px * mix(0.5, 0.95, on), px) * has;
    vec3 cc = mix(amber, hot, uBurn * 0.6);
    col += cc * cv * mix(0.4, 1.3, on); solid = max(solid, cv * mix(0.4, 1.0, on));
  }
  float bTop = -0.26 + 0.115 * uSteps + 0.01;
  float b1 = ln(chev(p, vec2(sx, bTop), 0.075, 0.05), px * 0.8, px), b2 = ln(chev(p, vec2(sx, bTop + 0.04), 0.075, 0.05), px * 0.8, px);
  float bur = max(b1, b2);
  col += mix(amber * 0.35, hot * 1.4, uBurn) * bur; solid = max(solid, bur * mix(0.35, 1.0, uBurn));
  // An analog band under the first chevron: a thin wedge, its point at zero, filling in the throttle's orange as the lever eases up.
  float wy0 = -0.4, wy1 = -0.31;
  float wt = clamp((p.y - wy0) / (wy1 - wy0), 0.0, 1.0);
  float wHalf = 0.008 + 0.06 * wt;
  float inW = step(wy0, p.y) * step(p.y, wy1) * step(abs(p.x - sx), wHalf);
  float lever = max(clamp(uEase, 0.0, 1.0), step(0.5, uStep));
  float wFill = inW * step(p.y, wy0 + (wy1 - wy0) * lever) * step(0.004, lever);
  float wEdge = ln(abs(p.x - sx) - wHalf, px * 0.4, px) * step(wy0, p.y) * step(p.y, wy1);
  col += orange * (wFill * 1.3 + wEdge * 0.55) * uBand; solid = max(solid, max(wFill, wEdge * 0.55) * uBand);
  // The rail beside it: the speed reached, as a share of the top step, filling upward.
  float rx = sx - 0.14, r0 = -0.4, r1 = bTop;
  float inRail = step(r0, p.y) * step(p.y, r1);
  float rail = ln(p.x - rx, px * 0.4, px) * inRail;
  float fillTo = r0 + (r1 - r0) * clamp(uShare, 0.0, 1.0);
  float fill = ln(p.x - rx, px * 1.2, px) * step(r0, p.y) * step(p.y, fillTo) * step(0.004, uShare);
  col += amber * (rail * 0.4 + fill * 1.2); solid = max(solid, max(rail * 0.4, fill));

  // The weapons, right of the speed: one honeycomb. The launchers side by side, the gatling nested under them.
  const float R = 0.09;
  const float RP = 0.10392;
  vec2 wc = vec2(uSide, 0.07);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    float flare = i == 0 ? uFlareL : uFlareR;
    float hd = hexd(p - (wc + vec2(s * R, 0.0)), R - 0.004);
    float edge = ln(hd, px * 0.55, px);
    float inside = (1.0 - smoothstep(-px, 0.0, hd + 0.016)) * uPod;
    vec3 hcol = mix(amber, hot, flare);
    col += hcol * (edge * mix(0.5, 1.1, uPod) + inside * (0.6 + 0.9 * flare)); solid = max(solid, max(edge * mix(0.5, 1.0, uPod), inside));
  }
  vec2 gc = wc + vec2(0.0, -1.5 * RP);
  float gd = hexd(p - gc, R - 0.004);
  float gEdge = ln(gd, px * 0.55, px) * step(0.1, uRounds);
  float gOn = step(0.5, uRounds);
  col += mix(amber, hot, uGunLit * 0.5) * gEdge * mix(0.5, 1.1, gOn); solid = max(solid, gEdge * mix(0.5, 1.0, gOn));
  // Six barrel mouths in a ring inside it, brightening while it fires.
  float mouths = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = 6.2831853 * float(i) / 6.0 + 0.5235988;
    vec2 mc = gc + 0.043 * vec2(cos(a), sin(a));
    mouths = max(mouths, ln(length(p - mc) - 0.0145, px * 0.5, px));
  }
  mouths *= step(0.1, uRounds);
  col += mix(amber * 0.8, hot * 1.6, uGunLit) * mouths * mix(0.5, 1.0, gOn); solid = max(solid, mouths * mix(0.5, 1.0, gOn));

  // The foot line, its ends turned up: the end on the side you slide toward lights.
  vec2 bl = vec2(-uBrowHalf, uBrowY), br = vec2(uBrowHalf, uBrowY);
  float line = min(seg(p, bl, vec2(-0.05, uBrowY)), seg(p, vec2(0.05, uBrowY), br));
  float brow = ln(line, px * 0.5, px);
  col += amber * brow * 0.45; solid = max(solid, brow * 0.45);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    float lit = clamp(uStrafe * s, 0.0, 1.0);
    vec2 a = vec2(s * uBrowHalf, uBrowY), b = vec2(s * (uBrowHalf + 0.07), uBrowY + 0.07 + 0.04 * lit);
    float tip = ln(seg(p, a, b), px * mix(0.5, 1.1, lit), px);
    col += amber * tip * mix(0.5, 1.3, lit); solid = max(solid, tip * mix(0.5, 1.0, lit));
  }

  // The numbers, each from its own row: the heading over the caret, the speed, the missiles over the launchers, the rounds under the gatling.
  vec4 t = row(p, vec2(0.0, uHeadY), uHeadH, ${(NUM_W / HEAD_H).toFixed(4)}, ${rowV(ROWS.head, HEAD_H)});
  vec4 sp = row(p, vec2(0.0, uSpeedY), uSpeedH, ${(NUM_W / SPEED_H).toFixed(4)}, ${rowV(ROWS.speed, SPEED_H)});
  // The counts, uCountH tall (twice as tall on a phone held upright, the heading's size), clear of the hexes.
  vec4 mi = row(p, wc + vec2(0.0, RP + 0.065 + 0.5 * (uCountH - 0.12)), uCountH, ${(NUM_W / ROW_H).toFixed(4)}, ${rowV(ROWS.missiles, ROW_H)}) * uCount;
  vec4 ro = row(p, gc + vec2(0.0, -RP - 0.065 - 0.5 * (uCountH - 0.12)), uCountH, ${(NUM_W / ROW_H).toFixed(4)}, ${rowV(ROWS.rounds, ROW_H)}) * step(0.1, uRounds);
  vec3 ink = lift(t) + lift(sp) + lift(mi) + lift(ro);
  float inkA = clamp(t.a + sp.a + mi.a + ro.a, 0.0, 1.0);

  vec3 light = (col + ink * 1.3) * uGain;
  float alpha = clamp(max(max(solid * 0.95, inPlate * uBack), inkA), 0.0, 1.0) * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));
#else
  gl_FragColor = vec4(sound(clamp(light, vec3(0.0), vec3(8.0))), sound(alpha));
#endif
}`

const RETICLE_FRAG = /* glsl */ `
uniform float uSpin; uniform float uFlash; uniform float uRange; uniform float uResist; uniform float uHex;
${COMMON}
void main() {
  vec2 p = vec2((vUv.x - 0.5) * uRatio, vUv.y - 0.5);
  float px = max(fwidth(p.y), 1e-5);
  vec3 amber = ${lin(AMBER)}, hot = ${lin(HOT)}, red = ${lin(RED)};
  vec3 tone = mix(amber, red, clamp(uResist, 0.0, 1.0));
  float r = length(p);
  vec3 col = vec3(0.0); float solid = 0.0;
  float spin = clamp(uSpin, 0.0, 1.0);
  // The centre: a dot, and four short ticks off it, as tight as the spread.
  float dot0 = 1.0 - smoothstep(0.006, 0.006 + px, r);
  float cx = min(min(seg(p, vec2(0.022, 0.0), vec2(0.05, 0.0)), seg(p, vec2(-0.022, 0.0), vec2(-0.05, 0.0))), min(seg(p, vec2(0.0, 0.022), vec2(0.0, 0.05)), seg(p, vec2(0.0, -0.022), vec2(0.0, -0.05))));
  float crs = ln(cx, px * 0.5, px);
  col += mix(tone, hot, clamp(uFlash, 0.0, 1.0)) * (dot0 * 1.3 + crs); solid = max(solid, max(dot0, crs));
  // Six ticks round it, closing in with the barrels and locked once they are up to speed, their inner ends on the
  // corners of the hexagon the rounds strike (lib/ships/gatling.ts GATLING_COIL, uHex its corners' radius here).
  float rr = mix(0.33, clamp(uHex, 0.065, 0.3), spin * spin);
  float lock = smoothstep(0.97, 1.0, spin);
  float ang = atan(p.y, p.x + 1e-6);
  float sector = 6.2831853 / 6.0;
  float a6 = mod(ang + sector * 0.5, sector) - sector * 0.5;
  vec2 rp = vec2(cos(a6), sin(a6)) * r;
  float tick = seg(rp, vec2(rr, 0.0), vec2(rr + 0.045 + 0.015 * lock, 0.0));
  float ticks = ln(tick, px * mix(0.5, 0.9, lock), px);
  col += mix(tone, hot, clamp(uFlash * 0.7 + lock * 0.25, 0.0, 1.0)) * ticks * mix(0.7, 1.2, lock); solid = max(solid, ticks);
  // The spin-up: a thin arc round the outside, filling clockwise from the top over the two seconds.
  float arcR = 0.42;
  float round0 = mod(1.5707963 - ang, 6.2831853) / 6.2831853;
  float arc = ln(r - arcR, px * 0.45, px) * step(round0, spin) * (1.0 - lock * 0.6);
  float arcBed = ln(r - arcR, px * 0.35, px) * 0.18;
  col += tone * (arc + arcBed); solid = max(solid, max(arc, arcBed));
  // The range, small, by the lower right.
  vec4 t = row(p, vec2(0.25, -0.31), 0.15, ${(NUM_W / ROW_H).toFixed(4)}, ${rowV(ROWS.range, ROW_H)}) * step(0.5, uRange);
  vec3 ink = lift(t);
  vec3 light = (col * mix(1.0, 1.6, clamp(uFlash, 0.0, 1.0)) + ink * 1.2) * uGain;
  float alpha = clamp(max(solid * 0.95, t.a), 0.0, 1.0) * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));
#else
  gl_FragColor = vec4(sound(clamp(light, vec3(0.0), vec3(8.0))), sound(alpha));
#endif
}`

export interface BrawlerHud {
  meshes: Mesh[]
  /** The cockpit's motion, which the display rides. */
  move: Matrix4
  layout(aspect: number, tanHalfFov: number, width?: number): void
  /**
   * A frame. `strafe` -1 to 1; `pod` the launchers and rounds; `gun` the gatling (null for none); `band` the analog
   * band's lever, 0 to 1, or null for a throttle without one. `now` ms. `still` for less motion: nothing glides.
   */
  update(v: HudValues, dt: number, still: boolean, strafe: number, pod: BrowPod, gun?: BrowGun | null, band?: number | null, now?: number): void
  bytes: number
  dispose(): void
}

/** The display, or null where there is no canvas to draw on. */
export function buildBrawlerHud(): BrawlerHud | null {
  if (typeof document === 'undefined') return null
  let c2: Ctx, face: CanvasTexture
  try {
    const cv = document.createElement('canvas'); cv.width = NUM_W; cv.height = NUM_H
    const ctx = cv.getContext('2d')
    if (!ctx) return null
    c2 = ctx; face = new CanvasTexture(cv); face.minFilter = LinearFilter; face.magFilter = LinearFilter; face.generateMipmaps = false
  } catch { return null }
  let fontIn = false
  void Promise.all([hudFont(WEIGHT), hudFont(COUNT_WEIGHT)]).then(([a, b]) => { fontIn = a && b })
  const move = new Matrix4()
  const blend = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const uniforms: Record<string, IUniform> = {
    uMove: { value: move }, face: { value: face }, uGain: { value: 0 }, uRatio: { value: DASH_RATIO.wide }, uHeading: { value: 0 }, uStep: { value: 0 }, uSteps: { value: 3 }, uShare: { value: 0 }, uBurn: { value: 0 },
    uEase: { value: 0 }, uBand: { value: 0 },
    uTarget: { value: 0 }, uShow: { value: 0 }, uAbove: { value: 0 }, uStrafe: { value: 0 }, uPod: { value: 0 }, uFlareL: { value: 0 }, uFlareR: { value: 0 }, uCount: { value: 0 },
    uRounds: { value: 0 }, uGunLit: { value: 0 },
    uTapeY: { value: 0.3 }, uTapeHalf: { value: 0.6 }, uSide: { value: 1.05 }, uBrowY: { value: -0.44 }, uBrowHalf: { value: 1.5 },
    uCountH: { value: COUNT_H.wide }, uHeadY: { value: 0.41 }, uHeadH: { value: 0.13 }, uSpeedY: { value: -0.11 }, uSpeedH: { value: 0.44 }, uBack: { value: 0.42 },
  }
  const ret: Record<string, IUniform> = { uMove: { value: move }, face: { value: face }, uGain: { value: 0 }, uRatio: { value: 1 }, uSpin: { value: 0 }, uFlash: { value: 0 }, uRange: { value: 0 }, uResist: { value: 0 }, uHex: { value: 0.17 } }
  const quad = (): BufferGeometry => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3))
    g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    g.setIndex([0, 1, 2, 0, 2, 3])
    return g
  }
  const geo = quad(), retGeo = quad()
  const ext = { derivatives: true } as never
  const mat = (frag: string, u: Record<string, IUniform>, tag: boolean): ShaderMaterial => new ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: u, extensions: ext, ...blend, ...(tag ? { ...HUD_TAG_BLEND, defines: { TAG: 1 } } : {}) })
  const shown = new Mesh(geo, mat(DASH_FRAG, uniforms, false))
  const tag = new Mesh(geo, mat(DASH_FRAG, uniforms, true))
  const reticle = new Mesh(retGeo, mat(RETICLE_FRAG, ret, false))
  const reticleTag = new Mesh(retGeo, mat(RETICLE_FRAG, ret, true))
  tag.renderOrder = 1; reticleTag.renderOrder = 1
  reticle.name = 'brawler-reticle'
  const meshes = [shown, tag, reticle, reticleTag]
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }
  const corner = new Vector3(), place = new Matrix4()
  const lay = (g: BufferGeometry, p: HudPanel, tan: number, aspect: number): void => {
    const hh = p.h * p.depth * tan, ww = hh * p.ratio
    place.makeTranslation(p.x * p.depth * tan * aspect, p.y * p.depth * tan, -p.depth)
    const pos = g.getAttribute('position')
    ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], i) => { corner.set(x * ww, y * hh, 0).applyMatrix4(place); pos.setXYZ(i, corner.x, corner.y, corner.z) })
    pos.needsUpdate = true
  }
  let laid = '', key = '', wait = 0, first = true, hadFont = false
  let heading = 0, step = 0, share = 0, burn = 0, ease = 0, target = 0, above = 0, show = 0, gain = 0, strafe = 0, pod = 0, flareL = 0, flareR = 0, seenL = -1, seenR = -1
  let retScale = 1, retGain = 0, flash = 0, seenHit = -Infinity, resist = 0, gunLit = 0
  return {
    meshes, move, bytes: NUM_W * NUM_H * 4,
    layout(aspect, tanHalfFov, width) {
      const tan = tanHalfFov > 0 ? tanHalfFov : Math.tan(((aspect < 1 ? 120 : 55) * Math.PI) / 360)
      const now = `${aspect.toFixed(3)}|${tan.toFixed(4)}|${width ?? 0}`
      if (now === laid) return
      laid = now
      const upright = aspect < 1
      const p = brawlerHudLayout(aspect, width, tan), parts = dashParts(upright)
      uniforms.uTapeY.value = parts.tapeY; uniforms.uTapeHalf.value = parts.tapeHalf
      uniforms.uSide.value = Math.min(parts.side, p.ratio / 2 - 0.3)
      uniforms.uCountH.value = upright ? COUNT_H.upright : COUNT_H.wide
      uniforms.uBrowY.value = parts.browY; uniforms.uBrowHalf.value = Math.min(parts.browHalf, p.ratio / 2 - 0.16)
      uniforms.uHeadY.value = parts.headY; uniforms.uHeadH.value = parts.headH; uniforms.uSpeedY.value = parts.speedY; uniforms.uSpeedH.value = parts.speedH; uniforms.uBack.value = parts.back
      uniforms.uRatio.value = p.ratio
      lay(geo, p, tan, aspect)
      lay(retGeo, { x: 0, y: 0, h: upright ? RETICLE_H.upright : RETICLE_H.wide, depth: 2.4, ratio: 1, turn: 0 }, tan, aspect)
      // A turn of `a` off the flight point is tan(a) / (2 h tan) of the reticle's height out from its middle.
      retScale = 1 / (2 * (upright ? RETICLE_H.upright : RETICLE_H.wide) * tan)
    },
    update(v, dt, still, slide, launchers, gun = null, band = null, now = typeof performance !== 'undefined' ? performance.now() : 0) {
      const dts = Math.min(0.1, Math.max(0, dt))
      const glide = (at: number, to: number, rate: number): number => (first || still ? to : at + (to - at) * (1 - Math.exp(-dts * rate)))
      gain = first ? (v.seated ? 1 : 0) : gain + ((v.seated ? 1 : 0) - gain) * (1 - Math.exp(-dts * 4))
      const d = ((v.heading - heading + 540) % 360) - 180
      heading = first || still ? v.heading : (heading + d * (1 - Math.exp(-dts * 24)) + 360) % 360
      const cruise = v.steps.length ? Math.max(...v.steps) : 0
      const steps = Math.max(1, Math.min(4, v.steps.length))
      step = glide(step, Math.max(0, Math.min(steps, v.step)), 18)
      share = glide(share, cruise > 0 ? Math.min(1, Math.max(0, v.speed) / cruise) : 0, 14)
      burn = glide(burn, Math.min(1, Math.max(0, v.burn)), 12)
      ease = glide(ease, band !== null && Number.isFinite(band) ? Math.max(0, Math.min(1, band)) : 0, 20)
      if (v.target !== null && Number.isFinite(v.target)) { const t = Math.max(-180, Math.min(180, v.target)); target = show < 0.05 ? t : glide(target, t, 18) }
      { const up = v.target !== null && v.above !== null && v.above !== undefined && Number.isFinite(v.above) ? Math.max(-90, Math.min(90, v.above)) : 0; above = show < 0.05 ? up : glide(above, up, 18) }
      show = glide(show, v.target === null ? 0 : 1, 8)
      strafe = glide(strafe, Number.isFinite(slide) ? Math.max(-1, Math.min(1, slide)) : 0, 18)
      pod = glide(pod, launchers.docked ? 1 : 0, 8)
      if (seenL >= 0 && launchers.left !== seenL) flareL = 1
      if (seenR >= 0 && launchers.right !== seenR) flareR = 1
      seenL = launchers.left; seenR = launchers.right
      flareL = Math.max(0, flareL - dts * 3); flareR = Math.max(0, flareR - dts * 3)
      // The gatling: lit while rounds leave; the reticle in while FIRE is held and a moment after.
      const firing = !!gun && now - gun.firedAt < 120
      gunLit = glide(gunLit, firing ? 1 : 0, firing ? 30 : 6)
      retGain = still ? (gun?.held ? 1 : 0) : Math.max(0, Math.min(1, retGain + (gun?.held ? dts / 0.15 : -dts / 0.45)))
      if (gun && gun.hitAt !== seenHit && now - gun.hitAt < 200) { flash = 1; seenHit = gun.hitAt }
      flash = Math.max(0, flash - dts * 7)
      resist = glide(resist, gun?.resists && gun.aim !== null ? 1 : 0, 10)
      const u = uniforms
      u.uGain.value = gain; u.uHeading.value = heading; u.uStep.value = step; u.uSteps.value = steps; u.uShare.value = share; u.uBurn.value = burn
      u.uEase.value = ease; u.uBand.value = band === null ? 0 : 1
      u.uTarget.value = target; u.uShow.value = show; u.uAbove.value = above; u.uStrafe.value = strafe; u.uPod.value = pod
      u.uFlareL.value = flareL; u.uFlareR.value = flareR
      const rounds = launchers.rounds === undefined || launchers.rounds === null ? null : launchers.rounds
      u.uRounds.value = rounds === null ? 0 : rounds > 0 ? 1 : 0.4
      u.uGunLit.value = still ? 0 : gunLit
      const missiles = launchers.docked ? launchers.missiles : null
      u.uCount.value = missiles === null ? 0 : 1
      ret.uGain.value = retGain * gain; ret.uSpin.value = gun ? Math.max(0, Math.min(1, gun.speed)) : 0; ret.uFlash.value = still ? 0 : flash; ret.uResist.value = resist
      ret.uHex.value = Math.tan(coilHalfAngle(gun ? gun.aim : null)) * retScale
      const range = gun && gun.aim !== null && retGain > 0 ? Math.round(gun.aim) : null
      ret.uRange.value = range === null ? 0 : 1
      for (const m of meshes.slice(2)) m.visible = retGain > 0.001
      wait -= dt
      const s: Shown = {
        heading: String(Math.round(v.heading) % 360).padStart(3, '0'), speed: speedText(v.speed), hot: v.burn > 0.5,
        missiles: missiles === null ? null : countText(missiles, 9999), rounds: rounds === null ? null : countText(rounds, 99999), range: range === null ? null : String(range),
      }
      const k = keyOf(s)
      if ((k !== key || fontIn !== hadFont) && (wait <= 0 || first)) { key = k; hadFont = fontIn; wait = 1 / 12; drawDashNumbers(c2, s); face.needsUpdate = true }
      first = false
    },
    dispose() { geo.dispose(); retGeo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose() },
  }
}
