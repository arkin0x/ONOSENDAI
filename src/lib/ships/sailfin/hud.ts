/**
 * hud.ts - the Sailfin's own display, THE WAKE: one thin arc low across the nose.
 *   the arc is the compass: a tick each ten degrees slides along it, the heading's number riding above its middle
 *   the speed spreads along it from the middle both ways, as a bow wave does, with a notch where each step ends
 *   the burn is a second, hotter arc outside it
 *   the way to the target is a small kite that sits on the arc at the target's own bearing, a thin leader running to it
 *     from the middle: turn until it comes to the middle. Further round than the arc shows, it lies on its side at that
 *     end, pointing out. Dead ahead, it fills.
 *   the fuel (the Glowcore's; this ship runs out) is a shorter arc under the speed, the keel of the figure: full, it
 *     reaches both its ends; it drains toward the middle, so its length says how much is left. Green with plenty, red
 *     in the last fifth, eased between, one soft swell as it turns.
 *
 * Plumbing as the Skiff's (skiff/hud.ts): hung in the cockpit's own space and riding its motion; the lines are drawn in
 * the shader, so they keep a pixel's width on any screen and glide; only the two numbers are a canvas, drawn again
 * when a number changes, in the one way every ship writes numbers (the light cut, filled, never an outline, soft smoke
 * under it). A second pass tags the light for the bloom. Every colour leaves through sound() (skiff/sound.ts).
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DoubleSide, Float32BufferAttribute, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Vector3, Vector4, ZeroFactor, type IUniform,
} from 'three'
import { hudFont, speedText, type HudPanel, type HudValues } from '../skiff/hud'
import { SOUND } from '../skiff/sound'

/** Which arrangement: 'low' the whole arc under the clear window, over the nose; 'open' the arc parted and swept round the window. */
export type WakeLayout = 'low' | 'open'
/** The one shipped. */
export const WAKE_LAYOUT: WakeLayout = 'low'

/**
 * The clear window round the flight direction, as a share of the screen's height: nothing of the display is drawn
 * inside it but the target's kite. 18% of the height on a wide screen, 34% of the width on an upright one.
 */
export const clearWindow = (aspect: number): number => (aspect < 1 ? 0.34 * aspect : 0.18)

/** Where the display hangs, for a screen `aspect` wide for one tall (skiff/hud.ts panelBox gives its box on the screen). */
/** The app's own controls on a phone, CSS pixels, the same on every phone: the throttle's right edge from the left; JUMP's left edge and its top, from the right and the bottom. */
export const PHONE_CONTROLS = { throttleRight: 122, jumpLeft: 136, jumpTop: 261, margin: 6 } as const

/** `width`: the screen's width in CSS pixels, when known: upright, the arc's tips are then held between the throttle and JUMP. */
export function sailfinHudLayout(aspect: number, layout: WakeLayout = WAKE_LAYOUT, width?: number): { wake: HudPanel; half: number; thin?: boolean; bare?: boolean; keel?: number } {
  if (layout === 'open') {
    // A square about the flight point, 1.8 clear windows each way: the arms stand just outside the window.
    const h = 2 * clearWindow(aspect) * 1.8 * 2
    return { wake: { x: 0, y: 0, h, depth: 2.4, ratio: 1, turn: 0 }, half: aspect < 1 ? 0.92 : 1.3 }
  }
  // Under the window, over the nose. Upright, the arc is short: it stands between the throttle and the buttons.
  // Its tips stop about 58 px from the middle at 390 wide: the throttle's right edge is 75 px from the middle there, and
  // JUMP's circle starts lower. It keeps that share of the width on a narrower or taller phone.
  if (aspect < 1) {
    const wake: HudPanel = { x: 0, y: -0.425, h: 0.29, depth: 2.4, ratio: 2, turn: 0 }
    let half = 0.128 * Math.min(1, aspect / 0.462)
    if (width !== undefined && Number.isFinite(width) && width > 0) {
      // In pixels: the panel's height, where the arc stands, and how far its tips may reach from the middle. The
      // throttle always bounds them; JUMP only where the screen is short enough that it stands beside the arc. Both
      // tips come in equally until each side has the margin's air; a short arc carries fewer marks (`thin`).
      const high = width / aspect, panel = wake.h * high / 2, arcY = (high / 2) * (1 - wake.y) - 0.2 * panel
      let reach = width / 2 - PHONE_CONTROLS.throttleRight - PHONE_CONTROLS.margin
      if (arcY + 4 >= high - PHONE_CONTROLS.jumpTop) reach = Math.min(reach, width / 2 - PHONE_CONTROLS.jumpLeft - PHONE_CONTROLS.margin)
      reach = Math.min(58, Math.max(10, reach))
      // Under WAKE_BARE_UNDER px the arc would be a stub: it and its marks are not drawn (`bare`); the speed, the fuel
      // and the target's kite stay, and the number takes the afterburner's flash. The fuel's keel stands lower, beside
      // the throttle and (on a short screen) JUMP: it takes all the width that leaves the margin's air on both sides,
      // though never wider than an arc that is shown.
      const bare = width < WAKE_BARE_UNDER, keelY = arcY + 0.63 * panel
      let wide = width / 2 - PHONE_CONTROLS.throttleRight - PHONE_CONTROLS.margin
      const jumpAt = high - PHONE_CONTROLS.jumpTop
      if (keelY + PHONE_CONTROLS.margin >= jumpAt && keelY - PHONE_CONTROLS.margin <= jumpAt + 64) wide = Math.min(wide, width / 2 - PHONE_CONTROLS.jumpLeft - PHONE_CONTROLS.margin)
      wide = Math.min(58, Math.max(10, bare ? wide : Math.min(wide, reach)))
      if (bare) reach = wide
      half = Math.asin(Math.min(0.9, reach / (4 * panel)))
      return { wake, half, thin: reach < 42, bare, keel: Math.asin(Math.min(0.9, wide / (3.37 * panel))) }
    }
    return { wake, half }
  }
  return { wake: { x: 0, y: -0.475, h: 0.34, depth: 2.4, ratio: 3.2, turn: 0 }, half: 0.384 }
}

/** Degrees of heading the arc shows each side of its middle. */
export const WAKE_SPAN = 45
const NUM_W = 512, NUM_H = 256, HEAD_H = 80
const CYAN = '#5ff2ff', AMBER = '#ffc259', HOT = '#d8fbff', GREEN = '#58f08a', RED = '#ff4a3a'
/** An upright screen narrower than this (CSS px) draws no arc: only the speed, the fuel and the target's kite. */
export const WAKE_BARE_UNDER = 370
/** At or below this share of fuel the gauge is red (the fuel module's fuelLow). */
export const FUEL_LOW = 0.2
const lin = (hex: string): string => `vec3(${[1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2).toFixed(4)).join(', ')})`
const WEIGHT = 300
const fontOf = (px: number): string => `${WEIGHT} ${Math.round(px)}px 'Skiff HUD', 'Monaspace Krypton', ui-monospace, monospace`

type Ctx = CanvasRenderingContext2D
function number(c: Ctx, s: string, x: number, y: number, px: number, color: string): void {
  c.font = fontOf(px); c.textAlign = 'center'; c.textBaseline = 'middle'
  // Smoke: the glyph in black, soft, no edge; only as much as keeps a number readable over a bright wall.
  c.save(); c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = Math.max(8, px * 0.16); c.globalAlpha = 0.26; c.fillStyle = '#000000'; c.fillText(s, x, y); c.fillText(s, x, y); c.restore()
  c.globalAlpha = 0.9; c.fillStyle = color; c.fillText(s, x, y); c.globalAlpha = 1
}
/** The two numbers: the heading in the top strip, the speed below. */
export function drawWakeNumbers(c: Ctx, v: HudValues): void {
  c.clearRect(0, 0, NUM_W, NUM_H)
  // The heading: three digits and a degree ring, so it reads as a bearing and not as a distance.
  const head = String(Math.round(v.heading) % 360).padStart(3, '0')
  number(c, head, NUM_W / 2, HEAD_H / 2 + 2, 58, AMBER)
  const wide = c.measureText(head).width
  c.save(); c.globalAlpha = 0.9; c.strokeStyle = AMBER; c.lineWidth = 3.5
  c.beginPath(); c.arc(NUM_W / 2 + wide / 2 + 13, HEAD_H / 2 - 13, 6.5, 0, Math.PI * 2); c.stroke(); c.restore()
  number(c, speedText(v.speed), NUM_W / 2, HEAD_H + (NUM_H - HEAD_H) / 2 + 4, 150, v.burn > 0.5 ? HOT : CYAN)
}
const keyOf = (v: HudValues): string => `${Math.round(v.heading) % 360}|${speedText(v.speed)}|${v.burn > 0.5 ? 1 : 0}`

const VERT = /* glsl */ `uniform mat4 uMove; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * uMove * vec4(position, 1.0); }`
const FRAG = /* glsl */ `
uniform sampler2D face; uniform float uGain; uniform float uRatio; uniform float uHeading; uniform float uShare; uniform float uBurn;
uniform vec4 uSteps; uniform float uStep; uniform float uTarget; uniform float uShow; uniform float uFuel; uniform float uLow; uniform float uSwell; uniform float uHalf; uniform float uThin; uniform float uBare; uniform float uKeel;
varying vec2 vUv;
${SOUND}
const float RAD = 4.0; const float APEX = 0.22; const float PI = 3.14159265;
#define HALF uHalf
float lit(vec3 c) { return smoothstep(0.06, 0.3, max(c.r, max(c.g, c.b))); }
// A line: 1 within w of it, gone a pixel further.
float ln(float d, float w, float px) { return 1.0 - smoothstep(w, w + px, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
void main() {
#ifdef OPEN
  // The panel: a square about the flight point, the middle at nothing, a half each way.
  vec2 p = vUv - 0.5;
  float px = max(fwidth(p.y), 1e-5);
  float r = length(p);
  // Round from straight down: nothing at six o'clock, growing either way up the sides.
  float th = atan(p.x, -p.y), a = abs(th);
  const float RR = 0.3; const float GAP = 0.36;
  float tmax = uHalf;
  vec3 cyan = ${lin(CYAN)}, amber = ${lin(AMBER)}, hot = ${lin(HOT)};
  vec3 col = vec3(0.0); float shade = 0.0, solid = 0.0;
  float inArm = smoothstep(GAP - px / RR, GAP, a) * (1.0 - smoothstep(tmax, tmax + px / RR, a));

  // The two arms, faint: the wake parted round the window.
  float base = ln(r - RR, px * 0.5, px) * inArm;
  col += cyan * base * 0.5; solid = max(solid, base * 0.5);

  // The compass: ticks inside the arms slide with the heading, a longer amber one each ninety degrees.
  float per = tmax / 60.0;
  float deg = uHeading + th / per;
  float d10 = abs(fract(deg / 10.0 + 0.5) - 0.5) * 10.0 * per * RR;
  float d90 = abs(fract(deg / 90.0 + 0.5) - 0.5) * 90.0 * per * RR;
  float under = RR - r;
  float small = ln(d10, px * 0.5, px) * step(0.0, under) * (1.0 - smoothstep(0.012, 0.012 + px, under)) * inArm;
  float big = ln(d90, px * 0.6, px) * step(0.0, under) * (1.0 - smoothstep(0.02, 0.02 + px, under)) * inArm;
  col += cyan * small * 0.5 + amber * big; solid = max(solid, max(small * 0.5, big));

  // The wave: the speed, up both arms from the gap, a notch where each step ends.
  float waveR = RR + 0.012, run = (tmax - GAP) * 0.86;
  float reach = GAP + run * uShare;
  float wave = ln(r - waveR, px * 1.1, px) * smoothstep(GAP - px / RR, GAP, a) * (1.0 - smoothstep(reach, reach + px / RR, a)) * step(0.004, uShare);
  col += cyan * wave * 1.25; solid = max(solid, wave);
  shade = max(shade, (1.0 - smoothstep(px, px * 7.0, abs(r - waveR))) * inArm * (1.0 - smoothstep(reach, reach + px * 4.0 / RR, a)) * step(0.004, uShare));
  for (int i = 0; i < 3; i++) {
    float s = i == 0 ? uSteps.x : (i == 1 ? uSteps.y : uSteps.z);
    float on = 1.0 - step(0.5, abs(uStep - float(i + 1)));
    float len = mix(0.016, 0.03, on);
    float notch = ln((a - GAP - run * s) * RR, px * 0.5, px) * step(waveR, r) * (1.0 - smoothstep(waveR + len, waveR + len + px, r)) * step(0.001, s);
    col += cyan * notch * mix(0.5, 1.2, on); solid = max(solid, notch * mix(0.5, 1.0, on));
  }

  // The burn: a second, hotter arc outside the wave.
  float burnR = RR + 0.03, bEnd = GAP + (tmax - GAP) * uBurn;
  float fire = ln(r - burnR, px * 0.9, px) * smoothstep(GAP - px / RR, GAP, a) * (1.0 - smoothstep(bEnd, bEnd + px / RR, a)) * step(0.02, uBurn);
  float flick = ln((a - bEnd) * RR, px * 0.7, px) * step(burnR, r) * (1.0 - smoothstep(burnR + 0.02, burnR + 0.02 + px, r)) * step(0.02, uBurn);
  col += hot * (fire + flick) * 1.3; solid = max(solid, max(fire, flick));

  // The way to the target: a thin kite on the window's rim, where the target lies as on a clock: ahead at the top,
  // to the right at three, behind at the bottom. It points outward: turn that way. Dead ahead, it fills.
  float b = radians(clamp(uTarget, -180.0, 180.0));
  vec2 kc = vec2(sin(b), cos(b)) * 0.25;
  vec2 k = p - kc; k = vec2(k.x * cos(b) - k.y * sin(b), k.x * sin(b) + k.y * cos(b));
  float kd = abs(k.x) / 0.0085 + (k.y > 0.0 ? k.y / 0.02 : -k.y / 0.0085) - 1.0;
  float kpx = px / 0.0085;
  float edge = ln(kd, kpx * 0.6, kpx);
  float full = (1.0 - smoothstep(0.0, kpx, kd)) * (1.0 - smoothstep(2.0, 5.0, abs(uTarget)));
  float kite = max(edge, full) * uShow;
  col += amber * kite * 1.2; solid = max(solid, kite);
  shade = max(shade, (1.0 - smoothstep(0.0, kpx * 5.0, kd)) * uShow);

  // The fuel: a keel under the numbers, lit from the middle out to the fuel's share. Green, easing to red when low.
  float keelR = 0.475, keelHalf = 0.2;
  float inKeel = 1.0 - smoothstep(keelHalf, keelHalf + px / keelR, a);
  float track = ln(r - keelR, px * 0.5, px) * inKeel;
  float fa = keelHalf * uFuel;
  float fuel = ln(r - keelR, px * (1.1 + 0.8 * uSwell), px) * (1.0 - smoothstep(fa, fa + px / keelR, a)) * step(0.002, uFuel);
  float ends = ln((a - keelHalf) * keelR, px * 0.5, px) * (1.0 - smoothstep(0.01, 0.01 + px, abs(r - keelR)));
  float low = ln((a - keelHalf * 0.2) * keelR, px * 0.5, px) * step(r, keelR) * (1.0 - smoothstep(0.01, 0.01 + px, keelR - r));
  vec3 fc = mix(${lin(GREEN)}, ${lin(RED)}, uLow);
  col += fc * (fuel * (1.2 + 0.6 * uSwell) + (track + ends + low) * 0.4); solid = max(solid, max(fuel, (track + ends + low) * 0.45));
  shade = max(shade, (1.0 - smoothstep(px, px * 7.0, abs(r - keelR))) * inKeel);

  // The numbers: the speed in the gap under the window, the heading small beneath it.
  vec2 sb = (p - vec2(0.0, -0.36)) / vec2(0.115 * ${(NUM_W / (NUM_H - HEAD_H)).toFixed(4)}, 0.115) + 0.5;
  vec2 hb = (p - vec2(0.0, -0.437)) / vec2(0.045 * ${(NUM_W / HEAD_H).toFixed(4)}, 0.045) + 0.5;
  vec4 t = vec4(0.0);
  if (hb.x > 0.0 && hb.x < 1.0 && hb.y > 0.0 && hb.y < 1.0) t = texture2D(face, vec2(hb.x, 1.0 - (1.0 - hb.y) * ${(HEAD_H / NUM_H).toFixed(4)}));
  if (sb.x > 0.0 && sb.x < 1.0 && sb.y > 0.0 && sb.y < 1.0) t = texture2D(face, vec2(sb.x, sb.y * ${((NUM_H - HEAD_H) / NUM_H).toFixed(4)}));
  vec3 ink = pow(max(t.rgb, vec3(1e-5)), vec3(2.2)) * t.a;
#else
  // The panel: x across in heights, y up, the middle at nothing.
  vec2 p = vec2((vUv.x - 0.5) * uRatio, vUv.y - 0.5);
  float px = max(fwidth(p.y), 1e-5);
  vec2 c = vec2(0.0, APEX - RAD);
  vec2 q = p - c;
  float r = length(q), a = atan(q.x, max(q.y, 1e-4));
  float along = a * RAD;
  float per = HALF / ${'45.0'};
  vec3 cyan = ${lin(CYAN)}, amber = ${lin(AMBER)}, hot = ${lin(HOT)};
  vec3 col = vec3(0.0); float shade = 0.0, solid = 0.0;
  // On a bare display (a very narrow phone) the arc and all its marks are left out: arc is nothing there.
  float arc = 1.0 - uBare;
  float inArc = (1.0 - smoothstep(HALF, HALF + px / RAD, abs(a))) * arc;

  // The arc itself, faint.
  float base = ln(r - RAD, px * 0.5, px) * inArc;
  col += cyan * base * 0.5; solid = max(solid, base * 0.5);

  // The compass: a tick each ten degrees, a longer amber one each ninety, sliding with the heading.
  float deg = uHeading + a / per;
  // A short arc (a narrow phone) carries a tick each thirty degrees, not ten, and only the chosen step's notch.
  float every = mix(10.0, 30.0, uThin);
  float d10 = abs(fract(deg / every + 0.5) - 0.5) * every * per * RAD;
  float d90 = abs(fract(deg / 90.0 + 0.5) - 0.5) * 90.0 * per * RAD;
  float under = RAD - r;
  float small = ln(d10, px * 0.5, px) * step(0.0, under) * (1.0 - smoothstep(0.035, 0.035 + px, under)) * inArc;
  float big = ln(d90, px * 0.6, px) * step(0.0, under) * (1.0 - smoothstep(0.075, 0.075 + px, under)) * inArc;
  col += cyan * small * 0.5 + amber * big; solid = max(solid, max(small * 0.5, big));
  shade = max(shade, big * 0.0);

  // The caret over the heading's number, under the arc's middle: where the nose points.
  vec2 top = vec2(0.0, APEX - 0.012);
  float caret = ln(min(seg(p, top, top + vec2(-0.022, -0.03)), seg(p, top, top + vec2(0.022, -0.03))), px * 0.5, px) * arc;
  col += amber * caret; solid = max(solid, caret);

  // The wave: the speed, out from the middle both ways, a notch where each step ends, the step chosen brighter.
  float waveR = RAD + 0.04;
  float reach = HALF * 0.86;
  float share = uShare * arc;
  float wave = ln(r - waveR, px * 1.1, px) * (1.0 - smoothstep(reach * share, reach * share + px / RAD, abs(a))) * step(0.004, share);
  col += cyan * wave * 1.25; solid = max(solid, wave);
  shade = max(shade, (1.0 - smoothstep(px, px * 7.0, abs(r - waveR))) * (1.0 - smoothstep(reach * share, reach * share + px * 4.0 / RAD, abs(a))) * step(0.004, share));
  for (int i = 0; i < 3; i++) {
    float s = i == 0 ? uSteps.x : (i == 1 ? uSteps.y : uSteps.z);
    float on = 1.0 - step(0.5, abs(uStep - float(i + 1)));
    float len = mix(0.05, 0.095, on);
    float notch = ln((abs(a) - reach * s) * RAD, px * 0.5, px) * step(waveR, r) * (1.0 - smoothstep(waveR + len, waveR + len + px, r)) * step(0.001, s) * mix(1.0, on, uThin) * arc;
    col += cyan * notch * mix(0.5, 1.2, on); solid = max(solid, notch * mix(0.5, 1.0, on));
  }

  // The burn: a second, hotter arc outside the wave, a short flick out at each end.
  float burnR = RAD + 0.1, bEnd = HALF * uBurn;
  float burning = step(0.02, uBurn) * arc;
  float fire = ln(r - burnR, px * 0.9, px) * (1.0 - smoothstep(bEnd, bEnd + px / RAD, abs(a))) * burning;
  float flick = ln((abs(a) - bEnd) * RAD, px * 0.7, px) * step(burnR, r) * (1.0 - smoothstep(burnR + 0.06, burnR + 0.06 + px, r)) * burning;
  col += hot * (fire + flick) * 1.3; solid = max(solid, max(fire, flick));

  // The way to the target: a kite on the arc at the target's bearing, a leader to it from the middle. Further round
  // than the arc shows, it lies on its side at that end, pointing out. Within a few degrees, it fills.
  float far = smoothstep(${'45.0'}, ${'50.0'}, abs(uTarget));
  float ta = clamp(uTarget * per, -HALF, HALF);
  float kr = RAD + 0.19;
  vec2 kc = c + vec2(sin(ta), cos(ta)) * kr;
  float turn = -ta - sign(uTarget) * far * 1.5708;
  vec2 k = p - kc; k = vec2(k.x * cos(turn) - k.y * sin(turn), k.x * sin(turn) + k.y * cos(turn));
  // A kite, long end up: |x| / w + y / h below one, the tail shorter than the point.
  float kd = abs(k.x) / 0.026 + (k.y > 0.0 ? k.y / 0.06 : -k.y / 0.026) - 1.0;
  float kpx = px / 0.026;
  float edge = ln(kd, kpx * 0.6, kpx);
  float full = (1.0 - smoothstep(0.0, kpx, kd)) * (1.0 - smoothstep(2.0, 5.0, abs(uTarget)));
  float lead = ln(r - kr, px * 0.4, px) * step(min(0.0, ta), a) * step(a, max(0.0, ta)) * (1.0 - step(abs(ta) - 0.045 / RAD, abs(a))) * arc;
  float kite = max(edge, full) * uShow;
  col += amber * (kite * 1.2 + lead * 0.6 * uShow); solid = max(solid, max(kite, lead * 0.6 * uShow));
  shade = max(shade, (1.0 - smoothstep(0.0, kpx * 5.0, kd)) * uShow);

  // The fuel: a keel under the speed. A faint track its whole length with a mark at each end and at the low line; the
  // light on it runs from the middle out to the fuel's share. Green, easing to red when low.
  float keelR = RAD - 0.63, keelHalf = uKeel;
  float inKeel = 1.0 - smoothstep(keelHalf, keelHalf + px / keelR, abs(a));
  float track = ln(r - keelR, px * 0.5, px) * inKeel;
  float fa = keelHalf * uFuel;
  float fuel = ln(r - keelR, px * (1.1 + 0.5 * uLow + 0.8 * uSwell), px) * (1.0 - smoothstep(fa, fa + px / keelR, abs(a))) * step(0.002, uFuel);
  float ends = ln((abs(a) - keelHalf) * keelR, px * 0.5, px) * (1.0 - smoothstep(0.03, 0.03 + px, abs(r - keelR)));
  float low = ln((abs(a) - keelHalf * ${'0.2'}) * keelR, px * 0.5, px) * step(r, keelR) * (1.0 - smoothstep(0.03, 0.03 + px, keelR - r));
  vec3 fc = mix(${lin(GREEN)}, ${lin(RED)}, uLow);
  // Low, the whole keel shows red, not only the short lit part: the track and its marks come up with it.
  float frame = (track + ends + low) * mix(0.4, 1.0, uLow);
  col += fc * (fuel * (1.2 + 0.6 * uSwell) + frame); solid = max(solid, max(fuel, min(1.0, frame * 1.1)));
  shade = max(shade, (1.0 - smoothstep(px, px * 7.0, abs(r - keelR))) * inKeel);

  // The numbers, from their canvas. The heading stands under the arc to the left of the caret, a place of its own:
  // the middle under the caret is where the cockpit's core light shows through. The speed is under the arc's middle.
  vec2 hb = (p - vec2(-0.30, APEX - 0.14)) / vec2(0.12 * ${(NUM_W / HEAD_H).toFixed(4)}, 0.12) + 0.5;
  vec2 sb = (p - vec2(0.0, APEX - 0.37)) / vec2(0.34 * ${(NUM_W / (NUM_H - HEAD_H)).toFixed(4)}, 0.34) + 0.5;
  vec4 t = vec4(0.0);
  if (uBare < 0.5 && hb.x > 0.0 && hb.x < 1.0 && hb.y > 0.0 && hb.y < 1.0) t = texture2D(face, vec2(hb.x, 1.0 - (1.0 - hb.y) * ${(HEAD_H / NUM_H).toFixed(4)}));
  if (sb.x > 0.0 && sb.x < 1.0 && sb.y > 0.0 && sb.y < 1.0) t = texture2D(face, vec2(sb.x, sb.y * ${((NUM_H - HEAD_H) / NUM_H).toFixed(4)}));
  vec3 ink = pow(max(t.rgb, vec3(1e-5)), vec3(2.2)) * t.a;
  // Bare, the afterburner's flash has no arc to show on: the speed itself takes its colour.
  ink = mix(ink, hot * t.a * 1.3, clamp(uBurn, 0.0, 1.0) * uBare);

#endif
  vec3 light = (col * 0.62 + ink * 1.05) * uGain;
  float alpha = clamp(max(max(solid * 0.85, shade * 0.22), t.a * 0.85), 0.0, 1.0) * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, sound(lit(light)));
#else
  gl_FragColor = vec4(sound(light), sound(alpha));
#endif
}`

export interface SailfinHud {
  meshes: Mesh[]
  /** The cockpit's motion, which the display rides. */
  move: Matrix4
  /** `width`: the screen's width in CSS pixels, when the scene gives it. */
  layout(aspect: number, tanHalfFov: number, width?: number): void
  /** A frame; `still` for less motion: the compass steps with its number and nothing glides. */
  /** `fuel`: 0 to 1, what is left in the core; full when left out. */
  update(v: HudValues, dt: number, still?: boolean, fuel?: number): void
  bytes: number
  dispose(): void
}

/** The display, or null where there is no canvas to draw on. */
export function buildSailfinHud(layout: WakeLayout = WAKE_LAYOUT): SailfinHud | null {
  if (typeof document === 'undefined') return null
  let c2: Ctx, face: CanvasTexture
  try {
    const cv = document.createElement('canvas'); cv.width = NUM_W; cv.height = NUM_H
    const ctx = cv.getContext('2d')
    if (!ctx) return null
    c2 = ctx; face = new CanvasTexture(cv); face.minFilter = LinearFilter; face.magFilter = LinearFilter; face.generateMipmaps = false
  } catch { return null }
  let fontIn = false
  void hudFont(WEIGHT).then((ok) => { fontIn = ok })
  const move = new Matrix4()
  const blend = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const uniforms: Record<string, IUniform> = {
    uMove: { value: move }, face: { value: face }, uGain: { value: 0 }, uRatio: { value: 3.2 }, uHeading: { value: 0 }, uShare: { value: 0 }, uBurn: { value: 0 },
    uSteps: { value: new Vector4() }, uStep: { value: 0 }, uTarget: { value: 0 }, uShow: { value: 0 }, uFuel: { value: 1 }, uLow: { value: 0 }, uSwell: { value: 0 }, uHalf: { value: 0.384 }, uThin: { value: 0 }, uBare: { value: 0 }, uKeel: { value: 0.11 },
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3))
  geo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const ext = { derivatives: true } as never
  const defs: Record<string, number> = layout === 'open' ? { OPEN: 1 } : {}
  const shown = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, defines: defs, ...blend }))
  // The same again, colour untouched, adding to the bloom's tag where there is light.
  const tag = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, ...blend, blendSrc: ZeroFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor, defines: { ...defs, TAG: 1 } }))
  tag.renderOrder = 1
  const meshes = [shown, tag]
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }
  const corner = new Vector3(), place = new Matrix4(), turn = new Matrix4()
  let laid = '', key = '', wait = 0, first = true, hadFont = false
  let heading = 0, share = 0, burn = 0, target = 0, show = 0, gain = 0, left = 1, low = 0, swell = 0, wasLow = false
  return {
    meshes, move, bytes: NUM_W * NUM_H * 4,
    layout(aspect, tanHalfFov, width) {
      const tan = tanHalfFov > 0 ? tanHalfFov : Math.tan(((aspect < 1 ? 120 : 55) * Math.PI) / 360)
      const now = `${aspect.toFixed(3)}|${tan.toFixed(4)}|${width ?? 0}`
      if (now === laid) return
      laid = now
      const lay = sailfinHudLayout(aspect, layout, width), p = lay.wake
      uniforms.uHalf.value = lay.half; uniforms.uThin.value = lay.thin ? 1 : 0
      uniforms.uBare.value = lay.bare ? 1 : 0; uniforms.uKeel.value = lay.keel ?? Math.min(lay.half * 0.5, 0.11)
      const hh = p.h * p.depth * tan, ww = hh * p.ratio
      place.makeTranslation(p.x * p.depth * tan * aspect, p.y * p.depth * tan, -p.depth).multiply(turn.makeRotationY(p.turn))
      const pos = geo.getAttribute('position')
      ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], i) => { corner.set(x * ww, y * hh, 0).applyMatrix4(place); pos.setXYZ(i, corner.x, corner.y, corner.z) })
      pos.needsUpdate = true
      uniforms.uRatio.value = p.ratio
    },
    update(v, dt, still = false, fuel = 1) {
      const step = Math.min(0.1, Math.max(0, dt))
      const ease = (now: number, to: number, rate: number): number => (first || still ? to : now + (to - now) * (1 - Math.exp(-step * rate)))
      gain = first ? (v.seated ? 1 : 0) : gain + ((v.seated ? 1 : 0) - gain) * (1 - Math.exp(-step * 4))
      // The compass glides to the heading the short way round.
      const d = ((v.heading - heading + 540) % 360) - 180
      heading = first || still ? v.heading : (heading + d * (1 - Math.exp(-step * 24)) + 360) % 360
      const cruise = v.steps.length ? Math.max(...v.steps) : 0
      share = ease(share, cruise > 0 ? Math.min(1, Math.max(0, v.speed) / cruise) : 0, 14)
      burn = ease(burn, Math.min(1, Math.max(0, v.burn)), 12)
      if (v.target !== null && Number.isFinite(v.target)) { const t = Math.max(-180, Math.min(180, v.target)); target = show < 0.05 ? t : ease(target, t, 18) }
      show = ease(show, v.target === null ? 0 : 1, 8)
      const s = v.steps, at = (i: number): number => (cruise > 0 && s[i] > 0 ? Math.min(1, s[i] / cruise) : 0)
      ;(uniforms.uSteps.value as Vector4).set(at(0), at(1), at(2), 0)
      const f = Number.isFinite(fuel) ? Math.min(1, Math.max(0, fuel)) : 1, isLow = f <= FUEL_LOW
      left = ease(left, f, 6)
      // Red comes over half a second; as it turns, the line swells once and settles. Nothing blinks.
      low = first ? (isLow ? 1 : 0) : low + ((isLow ? 1 : 0) - low) * (1 - Math.exp(-step * 5))
      if (isLow && !wasLow && !first && !still) swell = 1
      wasLow = isLow; swell = Math.max(0, swell - step * 1.4)
      uniforms.uFuel.value = left; uniforms.uLow.value = low; uniforms.uSwell.value = Math.sin(swell * Math.PI)
      uniforms.uStep.value = v.step; uniforms.uGain.value = gain; uniforms.uHeading.value = heading; uniforms.uShare.value = share
      uniforms.uBurn.value = burn; uniforms.uTarget.value = target; uniforms.uShow.value = show
      wait -= dt
      const k = keyOf(v)
      // Drawn again when a number changes, and once more when its font comes in.
      if ((k !== key || fontIn !== hadFont) && (wait <= 0 || first)) { key = k; hadFont = fontIn; wait = 1 / 12; drawWakeNumbers(c2, v); face.needsUpdate = true }
      first = false
    },
    dispose() { geo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose() },
  }
}
