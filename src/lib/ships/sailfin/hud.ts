/**
 * hud.ts - the Sailfin's own display, THE WAKE: one thin arc low across the nose.
 *   the arc is the compass: a tick each ten degrees slides along it, the heading's number standing under its middle, beneath the caret
 *   the speed spreads along it from the middle both ways, as a bow wave does, with a notch where each step ends
 *   the burn is a second, hotter arc outside it
 *   the way to the target is a small kite that sits on the arc at the target's own bearing, a thin leader running to it
 *     from the middle: turn until it comes to the middle. Further round than the arc shows, it lies on its side at that
 *     end, pointing out. Dead ahead, it fills. Above or below the nose, it grows a fin on each side, both pointing up
 *     or both down, taller the steeper: pitch until they are gone.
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
import { HUD_TAG, HUD_TAG_BLEND } from '../look/hudGlow'
import { ABOVE_FULL, ABOVE_LEVEL } from '../look/senses'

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
export const PHONE_CONTROLS = { throttleRight: 122, jumpLeft: 136, jumpTop: 261, jumpSize: 64, margin: 6 } as const
/** The arc in panel heights, as the shader draws it: its radius, its apex over the panel's middle, and how far over it the afterburner's arc stands, and the top of the flick at that arc's ends. */
const WAKE_RAD = 4, WAKE_APEX = 0.22, WAKE_BURN = 0.1, WAKE_TOP = 0.16

/** A wide window lower than this (CSS px) has the display stand higher, by this share of the height it lacks (sailfinHudLayout). */
export const SHORT_FROM = 720, SHORT_SHARE = 0.27
/** The lowest window the lift is fitted for (px), and the height at and under which there is none: a phone on its side. */
export const SHORT_TO = 580, SHORT_NEVER = 480
/** The display on a phone on its side (SHORT_NEVER px high and under): its height and its middle. */
export const SIDEWAYS = { h: 0.28, y: -0.32 }
/** There the fins that say the target is above or below (the shader's uFin) are this much larger: the whole display is small. */
export const SIDEWAYS_FIN = 1.4
/**
 * The wide display's panel, in its own heights. Wide enough for the target's kite lying at the arc's end with a fin
 * outside it (markReach): at 3.2 the outer fin and the kite's point fell off the panel's edge (review of #1509).
 */
export const WIDE_RATIO = 3.6
/**
 * How far from the panel's middle, in its heights, the target's mark reaches when it lies at the arc's end: the kite on
 * its side, the outer fin beyond it and the fin's soft shade. The numbers are the shader's own (the kite at RAD + 0.19,
 * its point 0.06 long, the fin 0.092 out and 0.019 wide, both by uFin).
 */
export function markReach(half: number, fin = 1): number {
  const kite = Math.sin(half) * (WAKE_RAD + 0.19)
  return Math.max(kite + 0.06, kite + 0.092 + 0.019 * (fin - 1) + 0.019 * fin) + 0.02
}

/** `width`: the screen's width in CSS pixels, when known: upright, the arc's tips are then held between the throttle and JUMP. */
export function sailfinHudLayout(aspect: number, layout: WakeLayout = WAKE_LAYOUT, width?: number): { wake: HudPanel; half: number; thin?: boolean; keel?: number; lift?: number; fin?: number } {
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
      // In pixels: the panel's height, the arc's top (its apex), and how far its tips may reach from the middle. The arc
      // is drawn on every phone (owner, 2026-12-22: "i liked the arc better"). The throttle always bounds its tips.
      // JUMP is a circle: where the arc would stand level with it, the whole display is lifted until its tips clear the
      // circle, as far as the clear window above allows (nothing drawn enters it but the
      // target's kite); what the lift cannot clear, the tips give way to. A short arc carries fewer marks (`thin`).
      const high = width / aspect, panel = wake.h * high / 2
      const apex = (high / 2) * (1 - wake.y) - WAKE_APEX * panel
      const tipsDrop = (reach: number): number => WAKE_RAD * panel * (1 - Math.sqrt(Math.max(0, 1 - (reach / (WAKE_RAD * panel)) ** 2)))
      const want = Math.min(58, Math.max(10, width / 2 - PHONE_CONTROLS.throttleRight - PHONE_CONTROLS.margin))
      // JUMP's circle from the screen's middle and top, and how near anything of the arc may come to its middle.
      const jr = PHONE_CONTROLS.jumpSize / 2, jx = width / 2 - PHONE_CONTROLS.jumpLeft + jr, jy = high - PHONE_CONTROLS.jumpTop + jr, near = jr + PHONE_CONTROLS.margin
      // The clear window is a circle about the screen's middle. Over the arc's middle the afterburner's arc is the highest
      // thing; at the tips, its flick, where the circle's edge is higher.
      const clear = clearWindow(aspect) * high
      const room = Math.max(0, Math.min(apex - WAKE_BURN * panel - (high / 2 + clear), apex + tipsDrop(want) - WAKE_TOP * panel - (high / 2 + Math.sqrt(Math.max(0, clear * clear - want * want)))))
      // How far the tips may reach with the display lifted by `up`: what is drawn between the afterburner's flick and
      // the tips is kept `near` from the circle's middle.
      const reachAt = (up: number): number => {
        const top = apex - up - WAKE_TOP * panel, foot = apex - up + tipsDrop(want)
        const off = jy < top ? top - jy : jy > foot ? jy - foot : 0
        return Math.min(58, Math.max(10, off >= near ? want : Math.min(want, jx - Math.sqrt(near * near - off * off))))
      }
      // The lift that takes the tips, at the reach wanted, clear over the circle: as much of it as there is room for,
      // and none where it would win the arc nothing.
      const side = jx - want
      let lift = side < near ? Math.min(room, Math.max(0, apex + tipsDrop(want) - (jy - Math.sqrt(near * near - side * side)))) : 0
      if (reachAt(lift) < reachAt(0) + 1) lift = 0
      const reach = reachAt(lift)
      if (lift > 0) wake.y += lift / (high / 2)
      // The fuel's keel stands lower, beside the throttle and (on a short screen) JUMP: it takes the width that leaves
      // the margin's air on both sides, never wider than the widest arc.
      const keelY = apex - lift + 0.63 * panel
      let wide = width / 2 - PHONE_CONTROLS.throttleRight - PHONE_CONTROLS.margin
      const jumpAt = high - PHONE_CONTROLS.jumpTop
      if (keelY + PHONE_CONTROLS.margin >= jumpAt && keelY - PHONE_CONTROLS.margin <= jumpAt + PHONE_CONTROLS.jumpSize) wide = Math.min(wide, width / 2 - PHONE_CONTROLS.jumpLeft - PHONE_CONTROLS.margin)
      wide = Math.min(58, Math.max(10, wide))
      half = Math.asin(Math.min(0.9, reach / (WAKE_RAD * panel)))
      return { wake, half, thin: reach < 42, keel: Math.asin(Math.min(0.9, wide / ((WAKE_RAD - 0.63) * panel))), lift }
    }
    return { wake, half }
  }
  // Wide. The display's size follows the window's height; the hotbar and the throttle's chip over it are a fixed number
  // of pixels, so in a short window (a 1366x768 laptop has some 600 to 660 px inside the browser) they came up into the
  // arc's right end and then the fuel's line. Under SHORT_FROM px of height the display stands higher by SHORT_SHARE of
  // what is missing: whatever of it lies in the lowest SHORT_SHARE of the window keeps at least the room over the
  // controls that it has at SHORT_FROM. From SHORT_FROM up nothing moves.
  const wake: HudPanel = { x: 0, y: -0.475, h: 0.34, depth: 2.4, ratio: WIDE_RATIO, turn: 0 }
  let fin = 1
  if (width !== undefined && Number.isFinite(width) && width > 0) {
    const high = width / aspect
    // Fitted and pictured from SHORT_TO up: under it the display stands at the same share of the height as at SHORT_TO, and a phone on its side (SHORT_NEVER and under)
    // is not lifted at all, where the display would climb onto the aiming point. It stands there as it always did.
    // A phone on its side: the hotbar stood over the speed and the fuel's line. There the display is smaller and stands
    // in the gap over the hotbar, its top at the edge of the clear window and its fuel line some 6 to 10 px over the bar.
    if (high <= SHORT_NEVER) { wake.h = SIDEWAYS.h; wake.y = SIDEWAYS.y; fin = SIDEWAYS_FIN }
    const h = Math.max(high, SHORT_TO)
    if (high < SHORT_FROM && high > SHORT_NEVER) wake.y += (SHORT_SHARE * (SHORT_FROM - h)) / (h / 2)
  }
  return { wake, half: 0.384, fin }
}

/**
 * Upright, the numbers stand over the console, and the console's amber strip ran straight through them: "18" read as
 * 1|8, and on the afterburner its glow washed out the middle of "36" (coordinator, 2026-12-22). The strip is put out
 * behind the display there: from over the arc down to just below the fuel's line, as shares of the screen's height
 * from its top. Nothing when the display is not upright on a known width.
 */
export function wakeQuietBand(aspect: number, width?: number): { top: number; bottom: number } | null {
  if (!(aspect < 1) || width === undefined || !Number.isFinite(width) || width <= 0) return null
  const lay = sailfinHudLayout(aspect, 'low', width), high = width / aspect, panel = lay.wake.h * high / 2
  // The arc's top as it is drawn (lifted or not); the fuel's line is 0.63 panel heights under it.
  const apex = (high / 2) * (1 - lay.wake.y) - WAKE_APEX * panel
  return { top: (apex - 0.3 * panel) / high, bottom: (apex + (0.63 + 0.07) * panel) / high }
}

/** Degrees of heading the arc shows each side of its middle. */
export const WAKE_SPAN = 45
const NUM_W = 512, NUM_H = 256, HEAD_H = 80
const CYAN = '#5ff2ff', AMBER = '#ffc259', HOT = '#d8fbff', GREEN = '#58f08a', RED = '#ff4a3a'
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
uniform vec4 uSteps; uniform float uStep; uniform float uTarget; uniform float uShow; uniform float uAbove; uniform float uFin; uniform float uFuel; uniform float uLow; uniform float uSwell; uniform float uHalf; uniform float uThin; uniform float uKeel;
varying vec2 vUv;
${SOUND}${HUD_TAG}
const float RAD = ${WAKE_RAD.toFixed(1)}; const float APEX = ${WAKE_APEX.toFixed(2)}; const float PI = 3.14159265;
#define HALF uHalf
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
  float inArc = 1.0 - smoothstep(HALF, HALF + px / RAD, abs(a));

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
  float caret = ln(min(seg(p, top, top + vec2(-0.022, -0.03)), seg(p, top, top + vec2(0.022, -0.03))), px * 0.5, px);
  col += amber * caret; solid = max(solid, caret);

  // The wave: the speed, out from the middle both ways, a notch where each step ends, the step chosen brighter.
  float waveR = RAD + 0.04;
  float reach = HALF * 0.86;
  float share = uShare;
  float wave = ln(r - waveR, px * 1.1, px) * (1.0 - smoothstep(reach * share, reach * share + px / RAD, abs(a))) * step(0.004, share);
  col += cyan * wave * 1.25; solid = max(solid, wave);
  shade = max(shade, (1.0 - smoothstep(px, px * 7.0, abs(r - waveR))) * (1.0 - smoothstep(reach * share, reach * share + px * 4.0 / RAD, abs(a))) * step(0.004, share));
  for (int i = 0; i < 3; i++) {
    float s = i == 0 ? uSteps.x : (i == 1 ? uSteps.y : uSteps.z);
    float on = 1.0 - step(0.5, abs(uStep - float(i + 1)));
    float len = mix(0.05, 0.095, on);
    float notch = ln((abs(a) - reach * s) * RAD, px * 0.5, px) * step(waveR, r) * (1.0 - smoothstep(waveR + len, waveR + len + px, r)) * step(0.001, s) * mix(1.0, on, uThin);
    col += cyan * notch * mix(0.5, 1.2, on); solid = max(solid, notch * mix(0.5, 1.0, on));
  }

  // The burn: a second, hotter arc outside the wave, a short flick out at each end.
  float burnR = RAD + 0.1, bEnd = HALF * uBurn;
  float burning = step(0.02, uBurn);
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
  float lead = ln(r - kr, px * 0.4, px) * step(min(0.0, ta), a) * step(a, max(0.0, ta)) * (1.0 - step(abs(ta) - 0.045 / RAD, abs(a)));
  float kite = max(edge, full) * uShow;
  col += amber * (kite * 1.2 + lead * 0.6 * uShow); solid = max(solid, max(kite, lead * 0.6 * uShow));
  shade = max(shade, (1.0 - smoothstep(0.0, kpx * 5.0, kd)) * uShow);

  // The target above or below the nose (uAbove, degrees, in the ship's own frame as the turn is): the kite grows a fin
  // on each side, both pointing up or both down, taller the steeper it is; level, the kite alone. Pitch until they are
  // gone. Upright on the screen wherever the kite sits. uFin: their size, larger where the whole display is small (a
  // phone on its side).
  float upward = uAbove < 0.0 ? -1.0 : 1.0;
  float steep = clamp(abs(uAbove) / ${ABOVE_FULL.toFixed(1)}, 0.0, 1.0);
  float tilted = smoothstep(${ABOVE_LEVEL.toFixed(1)}, ${(ABOVE_LEVEL + 3).toFixed(1)}, abs(uAbove)) * uShow;
  vec2 ku = p - kc - vec2(0.0, 0.012);
  float finH = mix(0.03, 0.075, steep) * uFin, finW = 0.019 * uFin;
  vec2 fq = vec2(abs(ku.x) - mix(0.056, 0.092, far) - 0.019 * (uFin - 1.0), ku.y * upward + finH * 0.5);
  float fd = max(-fq.y / finH, abs(fq.x) / finW + fq.y / finH - 1.0);
  float fins = (1.0 - smoothstep(0.0, px / finW, fd)) * tilted;
  col += amber * fins * 1.2; solid = max(solid, fins);
  shade = max(shade, (1.0 - smoothstep(0.0, px * 5.0 / finW, fd)) * tilted);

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

  // The numbers, from their canvas: caret, heading, speed and fuel on one line down the middle, on every width (owner,
  // 2026-12-22: "the degrees in the sailfin hud is off center"). The heading's digits are centred themselves, its
  // degree ring hanging outside them (drawWakeNumbers), with clear air to the caret above and the speed below.
  vec2 hb = (p - vec2(0.0, APEX - 0.125)) / vec2(0.12 * ${(NUM_W / HEAD_H).toFixed(4)}, 0.12) + 0.5;
  vec2 sb = (p - vec2(0.0, APEX - 0.37)) / vec2(0.34 * ${(NUM_W / (NUM_H - HEAD_H)).toFixed(4)}, 0.34) + 0.5;
  vec4 t = vec4(0.0);
  if (hb.x > 0.0 && hb.x < 1.0 && hb.y > 0.0 && hb.y < 1.0) t = texture2D(face, vec2(hb.x, 1.0 - (1.0 - hb.y) * ${(HEAD_H / NUM_H).toFixed(4)}));
  if (sb.x > 0.0 && sb.x < 1.0 && sb.y > 0.0 && sb.y < 1.0) t = texture2D(face, vec2(sb.x, sb.y * ${((NUM_H - HEAD_H) / NUM_H).toFixed(4)}));
  vec3 ink = pow(max(t.rgb, vec3(1e-5)), vec3(2.2)) * t.a;

#endif
  vec3 light = (col * 0.62 + ink * 1.05) * uGain;
  float alpha = clamp(max(max(solid * 0.85, shade * 0.22), t.a * 0.85), 0.0, 1.0) * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));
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
    uMove: { value: move }, face: { value: face }, uGain: { value: 0 }, uRatio: { value: WIDE_RATIO }, uHeading: { value: 0 }, uShare: { value: 0 }, uBurn: { value: 0 },
    uSteps: { value: new Vector4() }, uStep: { value: 0 }, uTarget: { value: 0 }, uShow: { value: 0 }, uAbove: { value: 0 }, uFin: { value: 1 }, uFuel: { value: 1 }, uLow: { value: 0 }, uSwell: { value: 0 }, uHalf: { value: 0.384 }, uThin: { value: 0 }, uKeel: { value: 0.11 },
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3))
  geo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const ext = { derivatives: true } as never
  const defs: Record<string, number> = layout === 'open' ? { OPEN: 1 } : {}
  const shown = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, defines: defs, ...blend }))
  // The same again, colour untouched, marking its light for the bloom (look/hudGlow.ts).
  const tag = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, ...blend, ...HUD_TAG_BLEND, defines: { ...defs, TAG: 1 } }))
  tag.renderOrder = 1
  const meshes = [shown, tag]
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }
  const corner = new Vector3(), place = new Matrix4(), turn = new Matrix4()
  let laid = '', key = '', wait = 0, first = true, hadFont = false
  let heading = 0, share = 0, burn = 0, target = 0, above = 0, show = 0, gain = 0, left = 1, low = 0, swell = 0, wasLow = false
  return {
    meshes, move, bytes: NUM_W * NUM_H * 4,
    layout(aspect, tanHalfFov, width) {
      const tan = tanHalfFov > 0 ? tanHalfFov : Math.tan(((aspect < 1 ? 120 : 55) * Math.PI) / 360)
      const now = `${aspect.toFixed(3)}|${tan.toFixed(4)}|${width ?? 0}`
      if (now === laid) return
      laid = now
      const lay = sailfinHudLayout(aspect, layout, width), p = lay.wake
      uniforms.uHalf.value = lay.half; uniforms.uThin.value = lay.thin ? 1 : 0; uniforms.uFin.value = lay.fin ?? 1
      uniforms.uKeel.value = lay.keel ?? Math.min(lay.half * 0.5, 0.11)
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
      // How far above the nose it stands glides as the turn does; with nothing said, level.
      { const up = v.target !== null && v.above !== null && v.above !== undefined && Number.isFinite(v.above) ? Math.max(-90, Math.min(90, v.above)) : 0; above = show < 0.05 ? up : ease(above, up, 18) }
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
      uniforms.uBurn.value = burn; uniforms.uTarget.value = target; uniforms.uShow.value = show; uniforms.uAbove.value = above
      wait -= dt
      const k = keyOf(v)
      // Drawn again when a number changes, and once more when its font comes in.
      if ((k !== key || fontIn !== hadFont) && (wait <= 0 || first)) { key = k; hadFont = fontIn; wait = 1 / 12; drawWakeNumbers(c2, v); face.needsUpdate = true }
      first = false
    },
    dispose() { geo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose() },
  }
}
