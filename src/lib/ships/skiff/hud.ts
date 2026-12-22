/**
 * hud.ts - the Skiff's head-up display: light hung in the open canopy, belonging to the ship (it sways with the cockpit,
 * skiff/cockpit.ts). Left, the throttle as a ladder: a rung for each step with its speed, the rung you are on in white,
 * the afterburner as the amber top, filled to the speed you are doing. Right, the speed, large, over the burn. Top, the
 * heading as a number over a tape (top middle on a wide screen, top right under the map on a phone held upright, clear
 * of the app's notices), with an amber mark for the way to the nearest thing you have marked.
 *
 * No words that instruct, white numbers over the scene, each with a dark edge of its own so it reads over a bright sky.
 *
 * Cost: one canvas (drawn only when a number changes, at most twelve times a second) and a small strip for the tape,
 * which the shader slides, so turning costs no drawing. Two draws, sixteen triangles.
 *
 * Where it sits is kept clear of the app's own controls on a phone (the owner's screenshot of 2026-12-21: the chips and
 * the map end about a fifth of the way down; the throttle lever starts past halfway; the buttons and the hotbar are
 * below that): see hudLayout and its test.
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DoubleSide, Float32BufferAttribute, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  RepeatWrapping, ShaderMaterial, Vector3, ZeroFactor, type IUniform,
} from 'three'
import { SOUND } from './sound'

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

/** The heading, degrees 0 to 360, of a nose pointing along (x, z) in the scene: 0 toward the Black Sun (the scene's -Z), turning right as it grows. */
export function headingOf(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z) || (x === 0 && z === 0)) return 0
  const deg = (Math.atan2(x, -z) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}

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
const MINT = '#7cffc4', WHITE = '#ffffff', AMBER = '#ffb03c', DARK = 'rgba(0,0,0,0.5)'
const FONT = "'Monaspace Krypton', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace"
const font = (px: number): string => `600 ${Math.round(px)}px ${FONT}`
type Ctx = CanvasRenderingContext2D

/** A line with a thin dark edge under it; `glow` adds a soft halo round a bright one. */
function line(c: Ctx, pts: readonly (readonly [number, number])[], color: string, width: number, alpha = 1, glow = true): void {
  const path = (): void => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))) }
  c.lineCap = 'butt'; c.lineJoin = 'miter'
  c.globalAlpha = 0.5; c.strokeStyle = '#000000'; c.lineWidth = width + 4; path(); c.stroke()
  if (glow) { c.globalAlpha = 0.18 * alpha; c.strokeStyle = color; c.lineWidth = width * 2.4; path(); c.stroke() }
  c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = width; path(); c.stroke()
  c.globalAlpha = 1
}
function text(c: Ctx, s: string, x: number, y: number, color: string, px: number, align: CanvasTextAlign): void {
  c.font = font(px); c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round'
  c.globalAlpha = 0.5; c.strokeStyle = '#000000'; c.lineWidth = Math.max(3, px * 0.09); c.strokeText(s, x, y)
  c.globalAlpha = 1; c.fillStyle = color; c.fillText(s, x, y)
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

function drawLadder(c: Ctx, v: HudValues): void {
  inPart(c, HUD_PARTS.ladder, (w, h) => {
    const cruise = v.steps.length ? Math.max(...v.steps) : 0
    const x = w * 0.8, y0 = h * 0.94, y1 = h * 0.06, y = (speed: number): number => y0 + (y1 - y0) * ladderAt(speed, cruise, v.top)
    // The rail: the throttle's part, and the afterburner's above it in amber.
    line(c, [[x, y0], [x, y(cruise)]], MINT, w * 0.025, 0.55, false)
    line(c, [[x, y(cruise)], [x, y1]], AMBER, w * 0.025, 0.8, false)
    line(c, [[x - w * 0.07, y1], [x + w * 0.07, y1]], AMBER, w * 0.025, 0.8, false)
    // Filled to the speed you are doing.
    const now = Math.abs(v.speed)
    if (now > 0.05) {
      line(c, [[x, y0], [x, y(Math.min(now, cruise || now))]], MINT, w * 0.085)
      if (cruise > 0 && now > cruise) line(c, [[x, y(cruise)], [x, y(now)]], AMBER, w * 0.085)
    }
    v.steps.forEach((s, i) => {
      const on = i + 1 === v.step, at = y(s)
      line(c, [[x - w * (on ? 0.4 : 0.22), at], [x + w * 0.12, at]], on ? WHITE : MINT, w * (on ? 0.035 : 0.02), on ? 1 : 0.75, on)
      text(c, String(s), x - w * (on ? 0.46 : 0.3), at, on ? WHITE : MINT, w * (on ? 0.25 : 0.17), 'right')
    })
  })
}
function drawSpeed(c: Ctx, v: HudValues): void {
  inPart(c, HUD_PARTS.speed, (w, h) => {
    const s = speedText(v.speed)
    text(c, s, w * 0.16, h * 0.4, WHITE, w * (s.length > 2 ? 0.42 : 0.6), 'left')
    text(c, 'G/S', w * 0.17, h * 0.575, MINT, w * 0.16, 'left')
    // The afterburner: a short track, filled in amber as it comes on.
    line(c, [[w * 0.17, h * 0.69], [w * 0.86, h * 0.69]], AMBER, w * 0.02, 0.7, false)
    if (v.burn > 0.02) line(c, [[w * 0.17, h * 0.69], [w * (0.17 + 0.69 * Math.min(1, v.burn)), h * 0.69]], AMBER, w * 0.07)
    line(c, [[w * 0.2, h * 0.08], [w * 0.06, h * 0.08], [w * 0.06, h * 0.92], [w * 0.2, h * 0.92]], MINT, w * 0.02, 0.7, false)
  })
}
function drawNumber(c: Ctx, v: HudValues): void {
  inPart(c, HUD_PARTS.number, (w, h) => {
    const deg = ((Math.round(v.heading) % 360) + 360) % 360
    text(c, String(deg).padStart(3, '0'), w / 2, h * 0.42, WHITE, h * 0.74, 'center')
    // The mark the tape runs under.
    c.fillStyle = DARK; c.beginPath(); c.moveTo(w / 2, h * 1.02); c.lineTo(w / 2 - h * 0.16, h * 0.8); c.lineTo(w / 2 + h * 0.16, h * 0.8); c.closePath(); c.fill()
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(w / 2, h * 0.98); c.lineTo(w / 2 - h * 0.1, h * 0.84); c.lineTo(w / 2 + h * 0.1, h * 0.84); c.closePath(); c.fill()
  })
}

/** What of the values the canvas shows: when this does not change, nothing is drawn. */
export function hudKey(v: HudValues): string {
  const top = v.top > 0 ? v.top : 1
  return [v.seated ? 1 : 0, speedText(v.speed), Math.round((Math.abs(v.speed) / top) * 96), v.step, Math.round(Math.min(1, Math.max(0, v.burn)) * 20), Math.round(v.heading) % 360, v.steps.join(',')].join('|')
}

/** Draw the whole display. */
export function drawHud(c: Ctx, v: HudValues): void { drawLadder(c, v); drawSpeed(c, v); drawNumber(c, v) }

/** How many degrees the tape shows across its width, and how many its strip repeats over. */
export const TAPE_SPAN = 70, TAPE_PERIOD = 15
function drawTape(c: Ctx, w: number, h: number): void {
  c.clearRect(0, 0, w, h)
  // A tall tick every fifteen degrees, a short one every five; the strip repeats, so the tall one is drawn at both ends.
  for (const [deg, tall] of [[0, 1], [5, 0], [10, 0], [15, 1]] as const) {
    const x = (deg / TAPE_PERIOD) * w
    c.globalAlpha = 0.6; c.fillStyle = '#000000'; c.fillRect(x - 4.5, h * (tall ? 0 : 0.4), 9, h)
    c.globalAlpha = 1; c.fillStyle = tall ? WHITE : MINT; c.fillRect(x - 3, h * (tall ? 0.08 : 0.48), 6, h)
  }
  c.globalAlpha = 1
}

const VERT = /* glsl */ `uniform mat4 uMove; varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * uMove * vec4(position, 1.0); }`
// The canvas holds its own dark edges: laid over the scene, the light on top. Colour is written linear; the bloom's tag is left alone.
const FACE_FRAG = /* glsl */ `
uniform sampler2D face; uniform float uGain; varying vec2 vUv;
${SOUND}
void main() {
  vec4 c = texture2D(face, vUv);
  float scan = 0.94 + 0.06 * sin(vUv.y * 700.0);
  gl_FragColor = vec4(sound(pow(max(c.rgb, vec3(1e-5)), vec3(2.2)) * c.a * scan * 1.1 * uGain), sound(c.a * 0.85 * uGain));
}`
const TAPE_FRAG = /* glsl */ `
uniform sampler2D face; uniform float uGain; uniform float uHeading; uniform float uTarget; uniform float uShow; uniform float uRatio; varying vec2 vUv;
${SOUND}
void main() {
  float deg = (vUv.x - 0.5) * ${TAPE_SPAN.toFixed(1)};
  vec4 c = texture2D(face, vec2((uHeading + deg) / ${TAPE_PERIOD.toFixed(1)}, vUv.y));
  float edge = smoothstep(0.0, 0.45, 1.0 - abs(vUv.x - 0.5) * 2.0);
  vec4 o = vec4(pow(max(c.rgb, vec3(1e-5)), vec3(2.2)) * c.a * 1.2, c.a * 0.85) * edge;
  // The way to the target: an amber diamond on the tape, held at the tape's end when it is further round than the tape shows.
  float lim = ${(TAPE_SPAN / 2 - 3).toFixed(1)};
  float tx = clamp(uTarget, -lim, lim);
  vec2 q = vec2((vUv.x - 0.5 - tx / ${TAPE_SPAN.toFixed(1)}) * uRatio, vUv.y - 0.5);
  float dm = abs(q.x) / 0.3 + abs(q.y) / 0.5;
  float on = (1.0 - smoothstep(0.78, 0.9, dm)) * uShow, dark = (1.0 - smoothstep(1.0, 1.25, dm)) * uShow;
  float dim = abs(uTarget) > lim ? 0.55 : 1.0;
  o = mix(o, vec4(0.0, 0.0, 0.0, 0.6), dark);
  o = mix(o, vec4(pow(vec3(1.0, 0.69, 0.235), vec3(2.2)) * dim, 0.9), on);
  o *= uGain;
  gl_FragColor = vec4(sound(o.rgb), sound(o.a));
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
export function buildHud(): SkiffHud | null {
  if (typeof document === 'undefined') return null
  const made = ((): { c2: Ctx; face: CanvasTexture; tape: CanvasTexture } | null => {
    try {
      const cv = document.createElement('canvas'); cv.width = HUD_W; cv.height = HUD_H
      const tv = document.createElement('canvas'); tv.width = 256; tv.height = 32
      const ctx = cv.getContext('2d'), tctx = tv.getContext('2d')
      if (!ctx || !tctx) return null
      drawTape(tctx, 256, 32)
      const f = new CanvasTexture(cv); f.minFilter = LinearFilter; f.magFilter = LinearFilter; f.generateMipmaps = false
      const t = new CanvasTexture(tv); t.minFilter = LinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = false; t.wrapS = RepeatWrapping
      return { c2: ctx, face: f, tape: t }
    } catch { return null }
  })()
  if (!made) return null
  const { c2, face, tape } = made
  const move = new Matrix4()
  const blend = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const uGain = { value: 1 }
  const faceUniforms: Record<string, IUniform> = { uMove: { value: move }, face: { value: face }, uGain }
  const tapeUniforms: Record<string, IUniform> = { uMove: { value: move }, face: { value: tape }, uGain, uHeading: { value: 0 }, uTarget: { value: 0 }, uShow: { value: 0 }, uRatio: { value: 9 } }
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
  for (const m of meshes) { m.frustumCulled = false; m.matrixAutoUpdate = false }

  const corner = new Vector3(), place = new Matrix4(), turn = new Matrix4()
  const put = (geo: BufferGeometry, at: number, p: HudPanel, aspect: number, tan: number): void => {
    const hh = p.h * p.depth * tan, ww = hh * p.ratio
    place.makeTranslation(p.x * p.depth * tan * aspect, p.y * p.depth * tan, -p.depth).multiply(turn.makeRotationY(p.turn))
    const pos = geo.getAttribute('position')
    ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], i) => { corner.set(x * ww, y * hh, 0).applyMatrix4(place); pos.setXYZ(at + i, corner.x, corner.y, corner.z) })
    pos.needsUpdate = true
  }
  let laid = '', key = '', wait = 0, shownHeading = 0, first = true
  return {
    meshes, move, bytes: HUD_W * HUD_H * 4 + 256 * 32 * 4,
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
      wait -= dt
      const k = hudKey(v)
      if (k !== key && (wait <= 0 || first)) {
        key = k; wait = 1 / 12; first = false
        drawHud(c2, v)
        face.needsUpdate = true
      }
    },
    dispose() { faceGeo.dispose(); tapeGeo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose(); face.dispose(); tape.dispose() },
  }
}
