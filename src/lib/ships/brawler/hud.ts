/**
 * hud.ts - the Brawler's own display, THE BROW: one amber plate hung high over the clear window, between the two
 * launchers, as a visor's brow; nothing low over the nose (the Sailfin's Wake is there). Thin Monaspace Krypton.
 *   a straight compass tape across its top, ticks hanging from it, the heading's number over a caret at its middle
 *   the speed in large thin digits in the middle
 *   left of the speed, the throttle: three chevrons stacked, one for each step, lit to the step chosen, a fourth double
 *     chevron over them for the afterburner; beside them a rail that fills with the speed the ship has actually reached,
 *     so you watch a heavy ship catch up with what you asked
 *   right of the speed, the launchers: a hexagon for each, filled while a swarm pod is docked, flaring as a missile leaves
 *     that side, the missiles you have under them
 *   along its foot, the brow's line, its ends turned up: the end on the side you slide toward lights
 *   the way to the target: a small diamond on the tape at the target's bearing, a stem up or down from it as it stands
 *     above or below the nose; further round than the tape shows, a chevron at that end, pointing out
 * One corner is kept empty, BROW_ODO_SLOT, for the trip and odometer numbers every ship will carry (another change).
 * Nothing is drawn inside the clear window round the flight point (clearWindow: 18% of the height on a wide screen, 34%
 * of the width on an upright one).
 *
 * Plumbing as the Sailfin's (sailfin/hud.ts): hung in the cockpit's own space riding its motion; the lines drawn in the
 * shader, so they keep a pixel's width on any screen; the numbers on a canvas drawn again when one changes. A second
 * pass tags the light for the bloom, a trace only (look/hudGlow.ts HUD_GLOW). Every colour leaves through sound().
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DoubleSide, Float32BufferAttribute, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Vector3, ZeroFactor, type IUniform,
} from 'three'
import { hudFont, speedText, type HudPanel, type HudValues } from '../skiff/hud'
import { SOUND } from '../skiff/sound'
import { HUD_TAG, HUD_TAG_BLEND } from '../look/hudGlow'
import { clearWindow } from '../sailfin/hud'

/** The launchers as the display shows them. */
export interface BrowPod {
  /** A swarm pod of yours is docked in the launchers. */
  docked: boolean
  /** Missiles you have. */
  missiles: number
  /** Launches so far from each side: a new one flares that side's hexagon. */
  left: number
  right: number
}

/** The plate's width over its height, wide and upright. */
export const BROW_RATIO = { wide: 3.2, upright: 2.4 } as const
/**
 * The corner kept for the trip and odometer numbers, in the plate's own heights from its middle (x right, y up): left
 * empty by everything this display draws, for each arrangement.
 */
export const BROW_ODO_SLOT = {
  wide: { x0: 0.95, x1: 1.45, y0: -0.3, y1: -0.06 },
  upright: { x0: 0.7, x1: 1.1, y0: -0.3, y1: -0.06 },
} as const
/** Where the plate's parts sit, in its heights: the tape's line and half length, the throttle's and the launchers' middles, the brow's line and half length. */
export function browParts(upright: boolean): { tapeY: number; tapeHalf: number; side: number; browY: number; browHalf: number } {
  return upright ? { tapeY: 0.22, tapeHalf: 0.6, side: 0.5, browY: -0.42, browHalf: 1.02 } : { tapeY: 0.22, tapeHalf: 0.85, side: 0.68, browY: -0.42, browHalf: 1.45 }
}
/** Degrees of heading the tape shows each side of its middle. */
export const BROW_SPAN = 40

/**
 * Where the plate hangs for a screen `aspect` wide for one tall: its foot a little over the clear window, at the
 * middle. `width` (CSS px), when known, keeps an upright plate within the launchers on a narrow phone.
 */
export function brawlerHudLayout(aspect: number, width?: number): HudPanel {
  const upright = aspect < 1
  // The clear window's top, in half heights from the middle; the plate's foot stands this far over it.
  const clear = 2 * clearWindow(aspect)
  const h = upright ? 0.24 : 0.3
  const gap = upright ? 0.02 : 0.04
  let ratio: number = upright ? BROW_RATIO.upright : BROW_RATIO.wide
  if (upright && width !== undefined && Number.isFinite(width) && width > 0) {
    // Never wider than two thirds of the phone.
    const high = width / aspect, most = (width * 0.66) / ((h * high) / 2)
    ratio = Math.min(ratio, Math.max(1.8, most))
  }
  return { x: 0, y: clear + gap + h / 2, h, depth: 2.4, ratio, turn: 0 }
}

const NUM_W = 512, NUM_H = 256, HEAD_H = 64, SPEED_H = 128
const AMBER = '#ffc259', HOT = '#fff0d2'
const lin = (hex: string): string => `vec3(${[1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2).toFixed(4)).join(', ')})`
/** Thin: the lightest of the HUD's own cuts (skiff/hud.ts HUD_FONT_WEIGHTS). */
const WEIGHT = 200
const fontOf = (px: number): string => `${WEIGHT} ${Math.round(px)}px 'Skiff HUD', 'Monaspace Krypton', ui-monospace, monospace`

type Ctx = CanvasRenderingContext2D
function number(c: Ctx, s: string, x: number, y: number, px: number, color: string): void {
  c.font = fontOf(px); c.textAlign = 'center'; c.textBaseline = 'middle'
  c.save(); c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = Math.max(8, px * 0.16); c.globalAlpha = 0.26; c.fillStyle = '#000000'; c.fillText(s, x, y); c.fillText(s, x, y); c.restore()
  c.globalAlpha = 0.92; c.fillStyle = color; c.fillText(s, x, y); c.globalAlpha = 1
}
/** The three numbers: the heading in the top strip, the speed, the missiles under it. */
export function drawBrowNumbers(c: Ctx, v: HudValues, missiles: number | null): void {
  c.clearRect(0, 0, NUM_W, NUM_H)
  const head = String(Math.round(v.heading) % 360).padStart(3, '0')
  number(c, head, NUM_W / 2, HEAD_H / 2 + 2, 50, AMBER)
  number(c, speedText(v.speed), NUM_W / 2, HEAD_H + SPEED_H / 2 + 4, 124, v.burn > 0.5 ? HOT : AMBER)
  if (missiles !== null) number(c, String(Math.max(0, Math.min(999, Math.floor(missiles)))), NUM_W / 2, HEAD_H + SPEED_H + (NUM_H - HEAD_H - SPEED_H) / 2 + 2, 50, AMBER)
}
const keyOf = (v: HudValues, missiles: number | null): string => `${Math.round(v.heading) % 360}|${speedText(v.speed)}|${v.burn > 0.5 ? 1 : 0}|${missiles ?? '-'}`

const VERT = /* glsl */ `uniform mat4 uMove; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * uMove * vec4(position, 1.0); }`
const FRAG = /* glsl */ `
uniform sampler2D face; uniform float uGain; uniform float uRatio; uniform float uHeading; uniform float uStep; uniform float uShare; uniform float uBurn;
uniform float uTarget; uniform float uShow; uniform float uAbove; uniform float uStrafe; uniform float uPod; uniform float uFlareL; uniform float uFlareR; uniform float uCount;
uniform float uTapeY; uniform float uTapeHalf; uniform float uSide; uniform float uBrowY; uniform float uBrowHalf;
varying vec2 vUv;
${SOUND}${HUD_TAG}
float ln(float d, float w, float px) { return 1.0 - smoothstep(w, w + px, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
// A chevron pointing up, its middle at c, half as wide as w, as tall as h.
float chev(vec2 p, vec2 c, float w, float h) { return min(seg(p, c + vec2(-w, -h * 0.5), c + vec2(0.0, h * 0.5)), seg(p, c + vec2(0.0, h * 0.5), c + vec2(w, -h * 0.5))); }
// Distance to a hexagon's edge (pointed at top and bottom), r across its flats' half; below zero inside.
float hexd(vec2 p, float r) { const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p.yx); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
void main() {
  vec2 p = vec2((vUv.x - 0.5) * uRatio, vUv.y - 0.5);
  float px = max(fwidth(p.y), 1e-5);
  vec3 amber = ${lin(AMBER)}, hot = ${lin(HOT)};
  vec3 col = vec3(0.0); float shade = 0.0, solid = 0.0;
  const float SPAN = ${BROW_SPAN.toFixed(1)};

  // The compass tape: a straight line, ticks hanging from it each ten degrees, longer each thirty, longest at the quarters. Its ends fade.
  float inTape = 1.0 - smoothstep(uTapeHalf - 0.12, uTapeHalf, abs(p.x));
  float tape = ln(p.y - uTapeY, px * 0.5, px) * inTape;
  col += amber * tape * 0.5; solid = max(solid, tape * 0.5);
  float per = uTapeHalf / SPAN;
  float deg = uHeading + p.x / per;
  float d10 = abs(fract(deg / 10.0 + 0.5) - 0.5) * 10.0 * per;
  float d30 = abs(fract(deg / 30.0 + 0.5) - 0.5) * 30.0 * per;
  float d90 = abs(fract(deg / 90.0 + 0.5) - 0.5) * 90.0 * per;
  float under = uTapeY - p.y;
  float hang = step(0.0, under);
  float t10 = ln(d10, px * 0.5, px) * hang * (1.0 - smoothstep(0.035, 0.035 + px, under));
  float t30 = ln(d30, px * 0.5, px) * hang * (1.0 - smoothstep(0.065, 0.065 + px, under));
  float t90 = ln(d90, px * 0.7, px) * hang * (1.0 - smoothstep(0.1, 0.1 + px, under));
  float ticks = max(max(t10 * 0.45, t30 * 0.75), t90) * inTape;
  col += amber * ticks; solid = max(solid, ticks);
  // The caret over the tape's middle, pointing down onto it.
  vec2 ct = vec2(0.0, uTapeY + 0.012);
  float caret = ln(min(seg(p, ct, ct + vec2(-0.03, 0.035)), seg(p, ct, ct + vec2(0.03, 0.035))), px * 0.5, px);
  col += amber * caret; solid = max(solid, caret);

  // The target: a diamond on the tape at its bearing; further round, a chevron at that end pointing out. A stem up or down for above or below.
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
  float stemLen = 0.02 + 0.08 * abs(up);
  float stemFrom = up > 0.0 ? tc.y + 0.03 : tc.y - 0.03;
  float stem = ln(p.x - tc.x, px * 0.5, px) * step(min(stemFrom, stemFrom + sign(up) * stemLen), p.y) * step(p.y, max(stemFrom, stemFrom + sign(up) * stemLen)) * step(3.0, abs(uAbove)) * (1.0 - far);
  float mark = max(max(diamond, end), stem) * uShow;
  col += amber * mark * 1.15; solid = max(solid, mark);
  shade = max(shade, (1.0 - smoothstep(0.0, dpx * 5.0, dia)) * uShow * (1.0 - far));

  // The throttle, left of the speed: three chevrons, one a step, lit to the step chosen; a double one over them for the burn.
  float sx = -uSide;
  for (int i = 0; i < 3; i++) {
    float n = float(i + 1);
    float on = smoothstep(n - 0.6, n - 0.4, uStep);
    float cv = ln(chev(p, vec2(sx, -0.27 + 0.12 * float(i)), 0.07, 0.05), px * mix(0.5, 0.9, on), px);
    vec3 cc = mix(amber, hot, uBurn * 0.6);
    col += cc * cv * mix(0.35, 1.15, on); solid = max(solid, cv * mix(0.35, 1.0, on));
  }
  float b1 = ln(chev(p, vec2(sx, 0.09), 0.07, 0.05), px * 0.8, px), b2 = ln(chev(p, vec2(sx, 0.125), 0.07, 0.05), px * 0.8, px);
  float bur = max(b1, b2);
  col += mix(amber * 0.3, hot * 1.3, uBurn) * bur; solid = max(solid, bur * mix(0.3, 1.0, uBurn));
  // The rail beside it: the speed reached, as a share of the top step, filling upward.
  float rx = sx - 0.13, r0 = -0.3, r1 = 0.0;
  float inRail = step(r0, p.y) * step(p.y, r1);
  float rail = ln(p.x - rx, px * 0.4, px) * inRail;
  float fillTo = r0 + (r1 - r0) * clamp(uShare, 0.0, 1.0);
  float fill = ln(p.x - rx, px * 1.2, px) * step(r0, p.y) * step(p.y, fillTo) * step(0.004, uShare);
  col += amber * (rail * 0.35 + fill * 1.1); solid = max(solid, max(rail * 0.35, fill));
  shade = max(shade, ln(p.x - rx, px * 4.0, px * 3.0) * inRail * 0.6);

  // The launchers, right of the speed: a hexagon for each, filled with a pod docked, flaring as a missile leaves.
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    float flare = i == 0 ? uFlareL : uFlareR;
    vec2 hc = vec2(uSide + s * 0.075, 0.02);
    float hd = hexd(p - hc, 0.05);
    float edge = ln(hd, px * 0.55, px);
    float inside = (1.0 - smoothstep(-px, 0.0, hd + 0.016)) * uPod;
    vec3 hcol = mix(amber, hot, flare);
    col += hcol * (edge * mix(0.45, 1.0, uPod) + inside * (0.55 + 0.9 * flare)); solid = max(solid, max(edge * mix(0.45, 1.0, uPod), inside));
  }

  // The brow's line along the foot, its ends turned up; a small notch at its middle points down to the flight point.
  vec2 bl = vec2(-uBrowHalf, uBrowY), br = vec2(uBrowHalf, uBrowY);
  float line = seg(p, bl, vec2(-0.05, uBrowY));
  line = min(line, seg(p, vec2(0.05, uBrowY), br));
  line = min(line, min(seg(p, vec2(-0.05, uBrowY), vec2(0.0, uBrowY - 0.04)), seg(p, vec2(0.0, uBrowY - 0.04), vec2(0.05, uBrowY))));
  float brow = ln(line, px * 0.5, px);
  col += amber * brow * 0.5; solid = max(solid, brow * 0.5);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    float lit = clamp(uStrafe * s, 0.0, 1.0);
    vec2 a = vec2(s * uBrowHalf, uBrowY), b = vec2(s * (uBrowHalf + 0.1), uBrowY + 0.1 + 0.05 * lit);
    float tip = ln(seg(p, a, b), px * mix(0.5, 1.1, lit), px);
    col += amber * tip * mix(0.5, 1.3, lit); solid = max(solid, tip * mix(0.5, 1.0, lit));
  }

  // The numbers from their canvas: the heading over the caret, the speed in the middle, the missiles under the launchers.
  vec2 hb = (p - vec2(0.0, uTapeY + 0.13)) / vec2(0.15 * ${(NUM_W / HEAD_H).toFixed(4)}, 0.15) + 0.5;
  vec2 sb = (p - vec2(0.0, -0.12)) / vec2(0.36 * ${(NUM_W / SPEED_H).toFixed(4)}, 0.36) + 0.5;
  vec2 mb = (p - vec2(uSide, -0.14)) / vec2(0.12 * ${(NUM_W / (NUM_H - HEAD_H - SPEED_H)).toFixed(4)}, 0.12) + 0.5;
  vec4 t = vec4(0.0);
  if (hb.x > 0.0 && hb.x < 1.0 && hb.y > 0.0 && hb.y < 1.0) t = texture2D(face, vec2(hb.x, 1.0 - (1.0 - hb.y) * ${(HEAD_H / NUM_H).toFixed(4)}));
  if (sb.x > 0.0 && sb.x < 1.0 && sb.y > 0.0 && sb.y < 1.0) t = texture2D(face, vec2(sb.x, ${((NUM_H - HEAD_H - SPEED_H) / NUM_H).toFixed(4)} + sb.y * ${(SPEED_H / NUM_H).toFixed(4)}));
  if (uCount > 0.5 && mb.x > 0.0 && mb.x < 1.0 && mb.y > 0.0 && mb.y < 1.0) t = texture2D(face, vec2(mb.x, mb.y * ${((NUM_H - HEAD_H - SPEED_H) / NUM_H).toFixed(4)}));
  vec3 ink = pow(max(t.rgb, vec3(1e-5)), vec3(2.2)) * t.a;

  vec3 light = (col * 0.62 + ink * 1.05) * uGain;
  float alpha = clamp(max(max(solid * 0.85, shade * 0.22), t.a * 0.85), 0.0, 1.0) * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));
#else
  gl_FragColor = vec4(sound(light), sound(alpha));
#endif
}`

export interface BrawlerHud {
  meshes: Mesh[]
  /** The cockpit's motion, which the display rides. */
  move: Matrix4
  layout(aspect: number, tanHalfFov: number, width?: number): void
  /** A frame. `strafe` -1 to 1; `pod` the launchers. `still` for less motion: nothing glides. */
  update(v: HudValues, dt: number, still: boolean, strafe: number, pod: BrowPod): void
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
  void hudFont(WEIGHT).then((ok) => { fontIn = ok })
  const move = new Matrix4()
  const blend = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const uniforms: Record<string, IUniform> = {
    uMove: { value: move }, face: { value: face }, uGain: { value: 0 }, uRatio: { value: BROW_RATIO.wide }, uHeading: { value: 0 }, uStep: { value: 0 }, uShare: { value: 0 }, uBurn: { value: 0 },
    uTarget: { value: 0 }, uShow: { value: 0 }, uAbove: { value: 0 }, uStrafe: { value: 0 }, uPod: { value: 0 }, uFlareL: { value: 0 }, uFlareR: { value: 0 }, uCount: { value: 0 },
    uTapeY: { value: 0.22 }, uTapeHalf: { value: 0.85 }, uSide: { value: 0.68 }, uBrowY: { value: -0.42 }, uBrowHalf: { value: 1.45 },
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3))
  geo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const ext = { derivatives: true } as never
  const shown = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, ...blend }))
  const tag = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, extensions: ext, ...blend, ...HUD_TAG_BLEND, defines: { TAG: 1 } }))
  tag.renderOrder = 1
  const meshes = [shown, tag]
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }
  const corner = new Vector3(), place = new Matrix4()
  let laid = '', key = '', wait = 0, first = true, hadFont = false
  let heading = 0, step = 0, share = 0, burn = 0, target = 0, above = 0, show = 0, gain = 0, strafe = 0, pod = 0, flareL = 0, flareR = 0, seenL = -1, seenR = -1
  return {
    meshes, move, bytes: NUM_W * NUM_H * 4,
    layout(aspect, tanHalfFov, width) {
      const tan = tanHalfFov > 0 ? tanHalfFov : Math.tan(((aspect < 1 ? 120 : 55) * Math.PI) / 360)
      const now = `${aspect.toFixed(3)}|${tan.toFixed(4)}|${width ?? 0}`
      if (now === laid) return
      laid = now
      const p = brawlerHudLayout(aspect, width), parts = browParts(aspect < 1)
      uniforms.uTapeY.value = parts.tapeY; uniforms.uTapeHalf.value = parts.tapeHalf; uniforms.uSide.value = parts.side
      uniforms.uBrowY.value = parts.browY; uniforms.uBrowHalf.value = Math.min(parts.browHalf, p.ratio / 2 - 0.12)
      const hh = p.h * p.depth * tan, ww = hh * p.ratio
      place.makeTranslation(p.x * p.depth * tan * aspect, p.y * p.depth * tan, -p.depth)
      const pos = geo.getAttribute('position')
      ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], i) => { corner.set(x * ww, y * hh, 0).applyMatrix4(place); pos.setXYZ(i, corner.x, corner.y, corner.z) })
      pos.needsUpdate = true
      uniforms.uRatio.value = p.ratio
    },
    update(v, dt, still, slide, launchers) {
      const dts = Math.min(0.1, Math.max(0, dt))
      const ease = (now: number, to: number, rate: number): number => (first || still ? to : now + (to - now) * (1 - Math.exp(-dts * rate)))
      gain = first ? (v.seated ? 1 : 0) : gain + ((v.seated ? 1 : 0) - gain) * (1 - Math.exp(-dts * 4))
      const d = ((v.heading - heading + 540) % 360) - 180
      heading = first || still ? v.heading : (heading + d * (1 - Math.exp(-dts * 24)) + 360) % 360
      const cruise = v.steps.length ? Math.max(...v.steps) : 0
      step = ease(step, Math.max(0, Math.min(3, v.step)), 18)
      share = ease(share, cruise > 0 ? Math.min(1, Math.max(0, v.speed) / cruise) : 0, 14)
      burn = ease(burn, Math.min(1, Math.max(0, v.burn)), 12)
      if (v.target !== null && Number.isFinite(v.target)) { const t = Math.max(-180, Math.min(180, v.target)); target = show < 0.05 ? t : ease(target, t, 18) }
      { const up = v.target !== null && v.above !== null && v.above !== undefined && Number.isFinite(v.above) ? Math.max(-90, Math.min(90, v.above)) : 0; above = show < 0.05 ? up : ease(above, up, 18) }
      show = ease(show, v.target === null ? 0 : 1, 8)
      strafe = ease(strafe, Number.isFinite(slide) ? Math.max(-1, Math.min(1, slide)) : 0, 18)
      pod = ease(pod, launchers.docked ? 1 : 0, 8)
      if (seenL >= 0 && launchers.left !== seenL) flareL = 1
      if (seenR >= 0 && launchers.right !== seenR) flareR = 1
      seenL = launchers.left; seenR = launchers.right
      flareL = Math.max(0, flareL - dts * 3); flareR = Math.max(0, flareR - dts * 3)
      const u = uniforms
      u.uGain.value = gain; u.uHeading.value = heading; u.uStep.value = step; u.uShare.value = share; u.uBurn.value = burn
      u.uTarget.value = target; u.uShow.value = show; u.uAbove.value = above; u.uStrafe.value = strafe; u.uPod.value = pod
      u.uFlareL.value = flareL; u.uFlareR.value = flareR
      const missiles = launchers.docked ? launchers.missiles : null
      u.uCount.value = missiles === null ? 0 : 1
      wait -= dt
      const k = keyOf(v, missiles)
      if ((k !== key || fontIn !== hadFont) && (wait <= 0 || first)) { key = k; hadFont = fontIn; wait = 1 / 12; drawBrowNumbers(c2, v, missiles); face.needsUpdate = true }
      first = false
    },
    dispose() { geo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose() },
  }
}
