/**
 * hud.ts - the Skiff's head-up display: light hung in the open canopy, belonging to the ship (it sways with the cockpit,
 * skiff/cockpit.ts). Left, the throttle as a ladder: a rung for each step with its speed, the rung you are on in amber,
 * the afterburner as the hot orange top, filled to the speed you are doing. Right, the speed, large, over the burn. Top,
 * the heading as a number over a tape (top middle on a wide screen, top right under the map on a phone held upright,
 * clear of the app's notices), with the app's own target ring, in white, for the way to the nearest thing you have
 * marked: an arrowhead at the tape's end when it is further round than the tape shows.
 *
 * The look (owner, 2026-12-22): Krypton in a truly light cut (a few characters of it, public/fonts/SkiffHud-*.woff2,
 * loaded here and drawn again once it is in: the app ships Regular only, and asking that for 600 made the phone fake a
 * bold), amber numbers that let the view through like light on glass (HudLook.glass), mint marks, and a glow through
 * the app's own bloom. No words that instruct. Under each mark there is only smoke, soft and fading with it, for a bright sky.
 *
 * Cost: one canvas (drawn only when a number changes, at most twelve times a second) and the tape, which the shader
 * draws and slides, so turning costs no drawing. Four draws, thirty-two triangles: each of the two is drawn
 * once for its light and once more, colour untouched, to mark that light for the bloom, which takes a tenth of it
 * (look/hudGlow.ts, the one number for every ship's display). The dark edges are never marked.
 *
 * Where it sits is kept clear of the app's own controls on a phone (the owner's screenshot of 2026-12-21: the chips and
 * the map end about a fifth of the way down; the throttle lever starts past halfway; the buttons and the hotbar are
 * below that): see hudLayout and its test.
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DoubleSide, Float32BufferAttribute, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Vector3, ZeroFactor, type IUniform,
} from 'three'
import { SOUND } from './sound'
import { HUD_TAG, HUD_TAG_BLEND, hudGlow } from '../look/hudGlow'
import { ABOVE_FULL, ABOVE_LEVEL, aboveMark } from '../look/senses'

export interface HudValues {
  seated: boolean
  /** Gibsons a second. */
  speed: number
  /** The most the ship does, on the afterburner. */
  top: number
  /** The throttle's steps above stopped, slowest first. */
  steps: readonly number[]
  /** The step chosen: 0 stopped, 1 the first of `steps`. */
  step: number
  /** The afterburner, 0 to 1. */
  burn: number
  /** Which way the nose points, degrees, 0 to 360. */
  heading: number
  /** The way to the target from the nose, degrees, above zero to the right; null with nothing marked. */
  target: number | null
  /** How far above the nose the target stands, degrees, below zero under it (look/senses.ts aboveOf); left out or null, level. */
  above?: number | null
}

/** Where a panel hangs: its middle as a share of the half screen (x right, y up), its height as a share of the half height, how far off, its width over its height, its turn toward the pilot. */
export interface HudPanel { x: number; y: number; h: number; depth: number; ratio: number; turn: number }
export interface HudLayout { ladder: HudPanel; speed: HudPanel; number: HudPanel; tape: HudPanel }

/** The panels for a screen `aspect` wide for one tall. */
export function hudLayout(aspect: number): HudLayout {
  // Upright: the heading stands at the top right, under the map, since the app's notices (a new blueprint's plate) come
  // up under the chips at the top left and reach past the middle.
  if (aspect < 1) return {
    ladder: { x: -0.6, y: 0.14, h: 0.46, depth: 1.7, ratio: 0.5, turn: 0.4 },
    speed: { x: 0.61, y: 0.14, h: 0.46, depth: 1.7, ratio: 0.5, turn: -0.4 },
    number: { x: 0.615, y: 0.54, h: 0.085, depth: 2.4, ratio: 2, turn: 0 },
    tape: { x: 0.615, y: 0.46, h: 0.045, depth: 2.4, ratio: 6, turn: 0 },
  }
  return {
    ladder: { x: -0.34, y: -0.02, h: 0.6, depth: 1.7, ratio: 0.5, turn: 0.45 },
    speed: { x: 0.35, y: -0.02, h: 0.6, depth: 1.7, ratio: 0.5, turn: -0.45 },
    number: { x: 0, y: 0.56, h: 0.13, depth: 2.4, ratio: 2, turn: 0 },
    tape: { x: 0, y: 0.44, h: 0.07, depth: 2.4, ratio: 8, turn: 0 },
  }
}

/** A panel's box on the screen, as shares of it from the top left (0 to 1), its turn left out (a turned panel is narrower). */
export function panelBox(p: HudPanel, aspect: number): { left: number; right: number; top: number; bottom: number } {
  const halfW = (p.h * p.ratio) / aspect / 2, halfH = p.h / 2
  return { left: (p.x - halfW + 1) / 2, right: (p.x + halfW + 1) / 2, top: (1 - (p.y + halfH)) / 2, bottom: (1 - (p.y - halfH)) / 2 }
}

export { headingOf } from '../look/senses'

/** The speed as the display writes it: a tenth below ten, whole above. */
export function speedText(speed: number): string {
  const s = Math.abs(speed)
  if (!Number.isFinite(s)) return '0'
  if (s < 10) { const r = Math.round(s * 10) / 10; return r % 1 === 0 ? String(r) : r.toFixed(1) }
  return String(Math.round(s))
}

// ---- the drawing ----
export const HUD_W = 512, HUD_H = 640
/** The canvas's parts, in its own pixels: [x, y, w, h]. */
export const HUD_PARTS = { ladder: [0, 0, 256, 512], speed: [256, 0, 256, 512], number: [128, 512, 256, 128] } as const
/** Mint for the marks; amber for what you read (speed, heading, pointer, tall ticks, your rung); a hotter orange for the afterburner, so it still says burning beside the amber; white for the target's mark alone. */
const MINT = '#7cffc4', AMBER = '#ffb02e', BURN = '#ff641a'
type Ctx = CanvasRenderingContext2D

/** What can be chosen of the look; HUD_LOOK is what ships. */
export interface HudLook {
  /** The cut of the font: 200, 300 or 400. */
  weight: number
  /** How solid the numbers are, 0 to 1: under 1 the view shows through them. The speed and your rung stand a little stronger. */
  glass: number
  /** The target's mark on the tape: the app's ring, or a pair of brackets. */
  pip: 'ring' | 'bracket'
  /** Whether the light is tagged for the bloom. */
  glow: boolean
}
export const HUD_LOOK: HudLook = { weight: 300, glass: 0.8, pip: 'ring', glow: true }
const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1)

// ---- the font ----
const FAMILY = 'Skiff HUD'
/** The cuts kept in public/fonts: the display's own characters only (0 to 9 . / G S), about 1.5 KB each. */
export const HUD_FONT_WEIGHTS: readonly number[] = [200, 300, 400]
export const hudFontUrl = (weight: number): string => `/fonts/SkiffHud-${weight}.woff2`
const fonts = new Map<number, { ready: boolean; done: Promise<boolean> }>()
/** How many cuts have come in: the display draws again when this moves. */
let fontTick = 0
/** Ask for a cut once; resolves true when it is in, false where it cannot be had (the app's Regular stands in, never a faked bold). */
export function hudFont(weight: number): Promise<boolean> {
  const w = HUD_FONT_WEIGHTS.includes(weight) ? weight : 300
  const had = fonts.get(w)
  if (had) return had.done
  const entry = { ready: false, done: Promise.resolve(false) }
  fonts.set(w, entry)
  try {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return entry.done
    const face = new FontFace(FAMILY, `url(${hudFontUrl(w)}) format('woff2')`, { weight: String(w), style: 'normal' })
    entry.done = face.load().then(() => { document.fonts.add(face); entry.ready = true; fontTick++; return true }, () => false)
  } catch { /* no font: the stand-in */ }
  return entry.done
}
const FONT = `'${FAMILY}', 'Monaspace Krypton', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace`
/** Never above 400: the app has no bold of this face, and a browser asked for one smears the Regular. */
const font = (px: number, weight: number): string => `${Math.min(400, Math.max(100, Math.round(weight)))} ${Math.round(px)}px ${FONT}`

/**
 * Smoke under a mark: a soft dark breath round it, nothing with an edge, so over a dark sky it is not there at all and
 * over a bright one the light still has something to stand on. It fades with the mark.
 */
function smoke(c: Ctx, alpha: number, blur: number, draw: () => void): void {
  // Only the shadow lands on the canvas: the drawing that casts it is made far off to the side, so there is no dark
  // shape with an edge under the light, only its blur.
  c.save()
  c.shadowColor = `rgba(0,0,0,${Math.min(1, 0.6 * alpha).toFixed(3)})`; c.shadowBlur = blur; c.shadowOffsetX = SMOKE_AWAY; c.shadowOffsetY = 0
  c.translate(-SMOKE_AWAY, 0)
  c.globalAlpha = 1; c.fillStyle = '#000000'; c.strokeStyle = '#000000'
  draw()
  c.restore()
}
const SMOKE_AWAY = 4096
/** A line over its smoke; `glow` adds a soft halo round a bright one. */
function line(c: Ctx, pts: readonly (readonly [number, number])[], color: string, width: number, alpha = 1, glow = true): void {
  const path = (): void => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))) }
  c.lineCap = 'butt'; c.lineJoin = 'miter'
  smoke(c, alpha, 8, () => { c.lineWidth = width + 6; path(); c.stroke() })
  if (glow) { c.globalAlpha = 0.16 * hudGlow.share * alpha; c.strokeStyle = color; c.lineWidth = width * 2.6; path(); c.stroke() }
  c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = width; path(); c.stroke()
  c.globalAlpha = 1
}
/** Words in the light cut, `alpha` solid, over their smoke. */
function text(c: Ctx, s: string, x: number, y: number, color: string, px: number, align: CanvasTextAlign, look: HudLook, alpha = 1): void {
  const a = clamp01(alpha)
  c.font = font(px, look.weight); c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round'
  // The small ones get a little more of it: a thin small number has the least to stand on over a bright sky.
  smoke(c, Math.min(1.6, a * (px < 64 ? 1.5 : 1)), Math.max(8, px * 0.14), () => { c.lineWidth = Math.max(5, px * 0.13); c.strokeText(s, x, y); c.fillText(s, x, y) })
  c.globalAlpha = a; c.fillStyle = color; c.fillText(s, x, y)
  c.globalAlpha = 1
}
function inPart(c: Ctx, part: readonly [number, number, number, number], draw: (w: number, h: number) => void): void {
  c.save(); c.clearRect(part[0], part[1], part[2], part[3])
  c.beginPath(); c.rect(part[0], part[1], part[2], part[3]); c.clip(); c.translate(part[0], part[1])
  draw(part[2], part[3]); c.restore()
}

/**
 * Where a speed stands on the ladder, 0 its foot to 1 its top: the throttle's steps fill the lower seven tenths evenly
 * by speed, the afterburner's reach the rest, so the rungs stand apart whatever the ship's numbers are.
 */
export function ladderAt(speed: number, cruise: number, top: number): number {
  const s = Math.max(0, speed)
  if (!(cruise > 0)) return top > 0 ? Math.min(1, s / top) : 0
  if (s <= cruise) return 0.7 * (s / cruise)
  return top > cruise ? Math.min(1, 0.7 + 0.3 * ((s - cruise) / (top - cruise))) : 1
}

function drawLadder(c: Ctx, v: HudValues, look: HudLook): void {
  const glass = clamp01(look.glass), strong = Math.min(1, glass + 0.12)
  inPart(c, HUD_PARTS.ladder, (w, h) => {
    const cruise = v.steps.length ? Math.max(...v.steps) : 0
    const x = w * 0.8, y0 = h * 0.94, y1 = h * 0.06, y = (speed: number): number => y0 + (y1 - y0) * ladderAt(speed, cruise, v.top)
    // The rail: the throttle's part, and the afterburner's above it in its hot orange.
    line(c, [[x, y0], [x, y(cruise)]], MINT, w * 0.014, 0.55, false)
    line(c, [[x, y(cruise)], [x, y1]], BURN, w * 0.014, 0.85, false)
    line(c, [[x - w * 0.07, y1], [x + w * 0.07, y1]], BURN, w * 0.014, 0.85, false)
    // Filled to the speed you are doing.
    const now = Math.abs(v.speed)
    if (now > 0.05) {
      line(c, [[x, y0], [x, y(Math.min(now, cruise || now))]], MINT, w * 0.05, 0.9)
      if (cruise > 0 && now > cruise) line(c, [[x, y(cruise)], [x, y(now)]], BURN, w * 0.05)
    }
    v.steps.forEach((s, i) => {
      const on = i + 1 === v.step, at = y(s)
      line(c, [[x - w * (on ? 0.4 : 0.22), at], [x + w * 0.12, at]], on ? AMBER : MINT, w * (on ? 0.02 : 0.012), on ? strong : 0.75, on)
      text(c, String(s), x - w * (on ? 0.46 : 0.3), at, on ? AMBER : MINT, w * (on ? 0.25 : 0.17), 'right', look, on ? strong : glass)
    })
  })
}
function drawSpeed(c: Ctx, v: HudValues, look: HudLook): void {
  const glass = clamp01(look.glass), strong = Math.min(1, glass + 0.12)
  inPart(c, HUD_PARTS.speed, (w, h) => {
    const s = speedText(v.speed)
    text(c, s, w * 0.16, h * 0.4, AMBER, w * (s.length > 2 ? 0.42 : 0.6), 'left', look, strong)
    text(c, 'G/S', w * 0.17, h * 0.575, MINT, w * 0.16, 'left', look, glass)
    // The afterburner: a short track, filled in its hot orange as it comes on.
    line(c, [[w * 0.17, h * 0.69], [w * 0.86, h * 0.69]], BURN, w * 0.012, 0.75, false)
    if (v.burn > 0.02) line(c, [[w * 0.17, h * 0.69], [w * (0.17 + 0.69 * Math.min(1, v.burn)), h * 0.69]], BURN, w * 0.045)
    line(c, [[w * 0.2, h * 0.08], [w * 0.06, h * 0.08], [w * 0.06, h * 0.92], [w * 0.2, h * 0.92]], MINT, w * 0.012, 0.7, false)
  })
}
function drawNumber(c: Ctx, v: HudValues, look: HudLook): void {
  const glass = clamp01(look.glass)
  inPart(c, HUD_PARTS.number, (w, h) => {
    const deg = ((Math.round(v.heading) % 360) + 360) % 360
    text(c, String(deg).padStart(3, '0'), w / 2, h * 0.42, AMBER, h * 0.74, 'center', look, glass)
    // The mark the tape runs under.
    const tip = (): void => { c.beginPath(); c.moveTo(w / 2, h * 0.98); c.lineTo(w / 2 - h * 0.085, h * 0.85); c.lineTo(w / 2 + h * 0.085, h * 0.85); c.closePath(); c.fill() }
    smoke(c, 1, 6, tip)
    c.globalAlpha = 1; c.fillStyle = AMBER; c.beginPath(); c.moveTo(w / 2, h * 0.98); c.lineTo(w / 2 - h * 0.085, h * 0.85); c.lineTo(w / 2 + h * 0.085, h * 0.85); c.closePath(); c.fill()
  })
}

/** What of the values the canvas shows: when this does not change, nothing is drawn. */
export function hudKey(v: HudValues): string {
  const top = v.top > 0 ? v.top : 1
  return [v.seated ? 1 : 0, speedText(v.speed), Math.round((Math.abs(v.speed) / top) * 96), v.step, Math.round(Math.min(1, Math.max(0, v.burn)) * 20), Math.round(v.heading) % 360, v.steps.join(',')].join('|')
}

/** Draw the whole display. */
export function drawHud(c: Ctx, v: HudValues, look: HudLook = HUD_LOOK): void { drawLadder(c, v, look); drawSpeed(c, v, look); drawNumber(c, v, look) }

/** How many degrees the tape shows across its width, and how far apart its tall ticks stand (a short one every third of that). */
export const TAPE_SPAN = 70, TAPE_PERIOD = 15

const VERT = /* glsl */ `uniform mat4 uMove; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * uMove * vec4(position, 1.0); }`
// The canvas holds its own dark edges: laid over the scene, the light on top. Colour is written linear. With TAG the
// same drawing writes no colour at all, only the bloom's tag (alpha) where there is light: never under a dark edge.
const TAG_OUT = HUD_TAG
const FACE_FRAG = /* glsl */ `
uniform sampler2D face; uniform float uGain; varying vec2 vUv;
${SOUND}${TAG_OUT}
void main() {
  vec4 c = texture2D(face, vUv);
  float scan = 0.94 + 0.06 * sin(vUv.y * 700.0);
  vec3 light = pow(max(c.rgb, vec3(1e-5)), vec3(2.2)) * c.a * scan * 1.25 * uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));
#else
  gl_FragColor = vec4(sound(light), sound(c.a * 0.85 * uGain));
#endif
}`
const lin = (hex: string): string => `vec3(${[1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2).toFixed(4)).join(', ')})`
const TAPE_FRAG = /* glsl */ `
uniform float uGain; uniform float uHeading; uniform float uTarget; uniform float uShow; uniform float uAbove; uniform float uMark; uniform float uRatio; uniform float uPip; varying vec2 vUv;
${SOUND}${TAG_OUT}
float band(float d, float w) { return 1.0 - smoothstep(w, w + 0.07, d); }
void main() {
  // The ticks are drawn here, a pixel and a quarter wide at any size of screen (a strip of them, shrunk onto a phone,
  // came out as a third of a pixel and all but vanished): a tall amber one every ${TAPE_PERIOD} degrees, a short mint one every ${TAPE_PERIOD / 3}.
  float at = uHeading + (vUv.x - 0.5) * ${TAPE_SPAN.toFixed(1)};
  float step5 = ${(TAPE_PERIOD / 3).toFixed(1)};
  float near = abs(fract(at / step5 + 0.5) - 0.5) * step5;
  float px = near / max(fwidth(at), 1e-5);
  float tall = 1.0 - step(0.5, abs(fract(floor(at / step5 + 0.5) / 3.0 + 0.5) - 0.5) * 3.0);
  float reach = step(vUv.y, mix(0.52, 0.94, tall));
  float tick = (1.0 - smoothstep(0.55, 1.25, px)) * reach;
  float shade = (1.0 - smoothstep(1.0, 5.0, px)) * reach * 0.5;
  float edge = smoothstep(0.0, 0.45, 1.0 - abs(vUv.x - 0.5) * 2.0);
  vec4 o = mix(vec4(0.0, 0.0, 0.0, shade), vec4(mix(${lin(MINT)} * 0.85, ${lin(AMBER)}, tall) * 1.3, 0.9), tick) * edge;
    // The way to the target, in white, the one white thing here: the app's own target ring riding the tape (or a pair of
  // brackets), and an arrowhead pointing off the tape's end when the target is further round than the tape shows.
  float lim = ${(TAPE_SPAN / 2 - 4).toFixed(1)};
  float tx = clamp(uTarget, -lim, lim);
  float side = uTarget < 0.0 ? -1.0 : 1.0;
  float off = step(lim, abs(uTarget));
  // In units of the tape's height, x toward the side the target is on.
  vec2 q = vec2((vUv.x - 0.5 - tx / ${TAPE_SPAN.toFixed(1)}) * uRatio * side, vUv.y - 0.5);
  float r = length(q);
  float ring = band(abs(r - 0.33), 0.035);
  float brackets = max(band(abs(abs(q.x) - 0.36), 0.035) * step(abs(q.y), 0.42), band(abs(abs(q.y) - 0.385), 0.035) * step(0.2, abs(q.x)) * step(abs(q.x), 0.395));
  float here = mix(ring, brackets, uPip);
  // Off the end: a solid arrowhead alone, its point outward (a ring behind it touched it on a phone and read as a letter); with the brackets, a second chevron behind it.
  float head = band(max(abs(q.y) - (0.2 - q.x) * 0.95, -q.x - 0.24), 0.0);
  float tail = band(abs(abs(q.y) * 1.05 + q.x + 0.42), 0.04) * step(abs(q.y), 0.36);
  float there = max(head, tail * uPip);
  // The target above or below the nose (uAbove, degrees, in the ship's own frame as the turn is): the ring fills from
  // its top when the target is above, from its bottom when below, a thin cap at a few degrees and the whole half at
  // the steepest; level, the ring is empty as ever: pitch until it empties. Off the tape's end a solid caret stands
  // behind the arrowhead, pointing up or down. (uMark 1: the ladder instead, a short scale right of the ring, its bar sliding.)
  float upward = uAbove < 0.0 ? -1.0 : 1.0;
  float steep = clamp(abs(uAbove) / ${ABOVE_FULL.toFixed(1)}, 0.0, 1.0);
  float tilted = smoothstep(${ABOVE_LEVEL.toFixed(1)}, ${(ABOVE_LEVEL + 3).toFixed(1)}, abs(uAbove));
  float capFrom = mix(0.2, 0.0, steep);
  float within = mix(1.0 - smoothstep(0.3, 0.33, r), step(abs(q.x), 0.36) * step(abs(q.y), 0.385), uPip);
  float cap = within * smoothstep(capFrom, capFrom + 0.05, q.y * upward) * (1.0 - off);
  vec2 cq = vec2(q.x + (0.6 + 0.3 * uPip), q.y);
  float ch = mix(0.3, 0.5, steep), cw = mix(0.16, 0.24, steep);
  float cy = cq.y * upward + ch * 0.5;
  float caret = max(cap, band(max(-cy / ch, abs(cq.x) / cw + cy / ch - 1.0), 0.0) * off) * tilted;
  float xs = q.x * side - 0.52;
  float stem = band(abs(xs), 0.02) * step(abs(q.y), 0.42);
  float level = band(abs(q.y), 0.02) * step(abs(xs), 0.07);
  float bar = band(abs(q.y - clamp(uAbove / ${ABOVE_FULL.toFixed(1)}, -1.0, 1.0) * 0.36), 0.045) * step(abs(xs), 0.12);
  float ladder = max(max(stem, level) * 0.55, bar);
  float on = max(mix(here, there, off), mix(caret, ladder, uMark)) * uShow;
  float halo = (1.0 - smoothstep(0.3, 0.62, off > 0.5 ? length(q + vec2(0.2, 0.0)) * 0.8 : r * mix(1.0, 0.85, uPip))) * uShow * 0.28;
  o = mix(o, vec4(0.0, 0.0, 0.0, 0.3), halo * (1.0 - on));
  o = mix(o, vec4(vec3(0.82), 0.95), on);
  o *= uGain;
#ifdef TAG
  gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(o.rgb));
#else
  gl_FragColor = vec4(sound(o.rgb), sound(o.a));
#endif
}`

export interface SkiffHud {
  meshes: Mesh[]
  /** The cockpit's motion, which the display rides. */
  move: Matrix4
  layout(aspect: number, tanHalfFov: number): void
  /** A frame. `still`: the tape steps with the number and nothing glides. */
  update(v: HudValues, dt: number): void
  /** Bytes of texture held. */
  bytes: number
  dispose(): void
}

/** The display, or null where there is no canvas to draw on. */
export function buildHud(look: HudLook = HUD_LOOK): SkiffHud | null {
  if (typeof document === 'undefined') return null
  const made = ((): { c2: Ctx; face: CanvasTexture } | null => {
    try {
      const cv = document.createElement('canvas'); cv.width = HUD_W; cv.height = HUD_H
      const ctx = cv.getContext('2d')
      if (!ctx) return null
      const f = new CanvasTexture(cv); f.minFilter = LinearFilter; f.magFilter = LinearFilter; f.generateMipmaps = false
      return { c2: ctx, face: f }
    } catch { return null }
  })()
  if (!made) return null
  const { c2, face } = made
  void hudFont(look.weight)
  const move = new Matrix4()
  const blend = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const uGain = { value: 1 }
  const faceUniforms: Record<string, IUniform> = { uMove: { value: move }, face: { value: face }, uGain }
  const tapeUniforms: Record<string, IUniform> = { uMove: { value: move }, uGain, uHeading: { value: 0 }, uTarget: { value: 0 }, uShow: { value: 0 }, uAbove: { value: 0 }, uMark: { value: 0 }, uRatio: { value: 9 }, uPip: { value: look.pip === 'bracket' ? 1 : 0 } }
  const faceGeo = new BufferGeometry(), tapeGeo = new BufferGeometry()
  const uvOf = (p: readonly [number, number, number, number]): number[] => { const u0 = p[0] / HUD_W, u1 = (p[0] + p[2]) / HUD_W, v0 = 1 - (p[1] + p[3]) / HUD_H, v1 = 1 - p[1] / HUD_H; return [u0, v0, u1, v0, u1, v1, u0, v1] }
  faceGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(36), 3))
  faceGeo.setAttribute('uv', new Float32BufferAttribute([...uvOf(HUD_PARTS.ladder), ...uvOf(HUD_PARTS.speed), ...uvOf(HUD_PARTS.number)], 2))
  faceGeo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11])
  tapeGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3))
  tapeGeo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  tapeGeo.setIndex([0, 1, 2, 0, 2, 3])
  const faceMesh = new Mesh(faceGeo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FACE_FRAG, uniforms: faceUniforms, ...blend }))
  const tapeMesh = new Mesh(tapeGeo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: TAPE_FRAG, uniforms: tapeUniforms, ...blend }))
  const meshes = [faceMesh, tapeMesh]
  if (look.glow) {
    // The same two again, colour untouched, marking their light for the bloom (look/hudGlow.ts).
    const tag = { ...blend, ...HUD_TAG_BLEND, defines: { TAG: 1 } } as const
    const faceTag = new Mesh(faceGeo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FACE_FRAG, uniforms: faceUniforms, ...tag }))
    const tapeTag = new Mesh(tapeGeo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: TAPE_FRAG, uniforms: tapeUniforms, ...tag }))
    faceTag.renderOrder = tapeTag.renderOrder = 1
    meshes.push(faceTag, tapeTag)
  }
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }

  const corner = new Vector3(), place = new Matrix4(), turn = new Matrix4()
  const put = (geo: BufferGeometry, at: number, p: HudPanel, aspect: number, tan: number): void => {
    const hh = p.h * p.depth * tan, ww = hh * p.ratio
    place.makeTranslation(p.x * p.depth * tan * aspect, p.y * p.depth * tan, -p.depth).multiply(turn.makeRotationY(p.turn))
    const pos = geo.getAttribute('position')
    ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], i) => { corner.set(x * ww, y * hh, 0).applyMatrix4(place); pos.setXYZ(at + i, corner.x, corner.y, corner.z) })
    pos.needsUpdate = true
  }
  let laid = '', key = '', wait = 0, shownHeading = 0, shownAbove = 0, first = true, tick = -1
  return {
    meshes, move, bytes: HUD_W * HUD_H * 4,
    layout(aspect, tanHalfFov) {
      const tan = tanHalfFov > 0 ? tanHalfFov : Math.tan(((aspect < 1 ? 120 : 55) * Math.PI) / 360)
      const now = `${aspect.toFixed(3)}|${tan.toFixed(4)}`
      if (now === laid) return
      laid = now
      const l = hudLayout(aspect)
      put(faceGeo, 0, l.ladder, aspect, tan); put(faceGeo, 4, l.speed, aspect, tan); put(faceGeo, 8, l.number, aspect, tan)
      put(tapeGeo, 0, l.tape, aspect, tan)
      tapeUniforms.uRatio.value = l.tape.ratio
    },
    update(v, dt) {
      uGain.value = v.seated ? 1 : 0
      // The tape glides to the heading the short way round; the number is the heading itself.
      const d = ((v.heading - shownHeading + 540) % 360) - 180
      shownHeading = first ? v.heading : (shownHeading + d * (1 - Math.exp(-Math.min(0.1, Math.max(0, dt)) * 24)) + 360) % 360
      tapeUniforms.uHeading.value = shownHeading
      tapeUniforms.uShow.value = v.target === null ? 0 : 1
      if (v.target !== null) tapeUniforms.uTarget.value = v.target
      // How far above the nose it stands, gliding; with nothing said, level.
      { const up = v.target !== null && v.above !== null && v.above !== undefined && Number.isFinite(v.above) ? Math.max(-90, Math.min(90, v.above)) : 0; shownAbove = first ? up : shownAbove + (up - shownAbove) * (1 - Math.exp(-Math.min(0.1, Math.max(0, dt)) * 18)) }
      tapeUniforms.uAbove.value = shownAbove; tapeUniforms.uMark.value = aboveMark.ladder ? 1 : 0
      wait -= dt
      const k = hudKey(v)
      // Drawn again when its font comes in, whatever the numbers say.
      if ((k !== key || tick !== fontTick) && (wait <= 0 || first)) {
        key = k; wait = 1 / 12; first = false; tick = fontTick
        drawHud(c2, v, look)
        face.needsUpdate = true
      }
    },
    dispose() { faceGeo.dispose(); tapeGeo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose() },
  }
}
