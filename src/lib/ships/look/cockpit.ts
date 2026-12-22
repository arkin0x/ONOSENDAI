/**
 * cockpit.ts - a ship's cockpit: the inside of the ship itself, drawn over the world in first person (owner,
 * 2026-12-21: "in GO mode, you see the inside of a cockpit (unique to the kind of ship if we ever make others)").
 *
 * It is the ship's own blocks (firstShip.ts) seen from its seat, wearing the terrain's tiles: for the first ship the
 * twin Rustband rails run ahead below the eye, the Frostshale keel is the sill between them, the Rimeglass canopy is
 * the pane in front and overhead, and the Singularity core, one cell behind the seat, lights everything from the
 * back. One licence is taken: the Canopy glass wings sit behind the seat in the ship, where no eye looking forward
 * sees them, so the cockpit draws them brought forward to the edge of sight.
 *
 * Its instruments are parts of the ship, not a panel laid over it:
 *   - the rails carry a strip of light each that fills toward the nose with the speed, as a share of the ship's top
 *     speed, a white mark at the speed asked for and a tick at each throttle step the ship has;
 *   - a small plate on the sill reads the speed in gibsons a second, with a bar for the afterburner;
 *   - the core's light breathes faster as the ship does, and the afterburner floods the frame with the engine's.
 * No words of instruction anywhere.
 *
 * Plain three.js, no React, so the lab page outside the app draws the very same cockpit (scene/ships/ShipCockpit.tsx
 * is the app's thin wrapper). Every vertex is given in the eye's own space and the shaders never read the camera's
 * place in the world, so the cockpit cannot lag the camera or wobble against it, whatever order a frame runs in. It
 * clears the depth buffer before its first draw and draws last, over everything; the hull writes the bloom's
 * untagged alpha 0 as rock does (terrain/terrainMaterial.ts), so only its lights bloom. Tiles are written as the
 * terrain writes them, with no colour step of their own, so a block in the cockpit is the colour of the same block
 * in the world.
 *
 * Cost: four draws, under 300 triangles, one texture read a pixel (the light is worked out at the corners), two small textures (the terrain atlas, made here once, and the plate's
 * canvas, redrawn only when a number on it changes). A frame writes a handful of uniforms and allocates nothing.
 */

import {
  AddEquation, BufferGeometry, CanvasTexture, CustomBlending, DataTexture, DoubleSide, Float32BufferAttribute, Group, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, ShaderMaterial,
  SrcAlphaFactor, Vector3, ZeroFactor, type Texture, type WebGLRenderer,
} from 'three'
import { ATLAS, buildAtlas } from '../../terrain/tiles'
import { FIRST_SHIP_LOOK, type ShipBlock, type ShipLook } from './firstShip'
import { meshShip, tileRect, type ShipFaces } from './shipMesh'
import { askedShare, clampTo, speedShare, type ShipFlightState } from './shipFlightState'

/** The cockpits tried for the first ship; SEAT is the one the app wears (ships/shots/look has all three). */
export type CockpitDirection = 'seat' | 'cage' | 'sled'

/** Where the eye is and how the frame is dressed, for one shape of screen. */
interface Pose {
  /** The eye, in cells from the middle of the seat: right, up, and toward the nose. */
  eye: readonly [number, number, number]
  /** The ship's nose tipped down from the line of sight, radians. */
  dip: number
  /** The plate: its middle (cells from the seat, render axes), its tilt back from upright (radians), its width (cells). */
  plate: { at: readonly [number, number, number]; tilt: number; width: number }
}

/** The plate stands on a bar between the rails, ahead of the sill: in view below the line of sight on a wide screen and an upright one. */
const PLATE = { at: [0, -0.33, -2.1], tilt: 0.42, width: 0.46 } as const
/** Upright the view is very tall and the same plate would be small: a wider one. */
const PLATE_UPRIGHT = { at: [0, -0.27, -2.0], tilt: 0.5, width: 0.8 } as const

interface Dress {
  landscape: Pose
  portrait: Pose
  /** How far forward the wings are brought, cells. */
  wings: number
  /** The canopy: how strong its panes' tint and their frames are. */
  tint: number
  frame: number
  /**
   * Which of the canopy's panes are drawn: only those away from the eye and facing it, or all. A pane right at the
   * eye covers the whole screen with almost nothing, and one seen along its face lies across the view like fog; both
   * cost a blend on every pixel for no picture.
   */
  panes: 'far' | 'all' | 'none'
}

const DRESS: Record<CockpitDirection, Dress> = {
  // The seat itself: the eye where the pilot's is, the ship as built.
  seat: {
    landscape: { eye: [0, 0.36, 0], dip: 0.03, plate: PLATE },
    portrait: { eye: [0, 0.4, 0.2], dip: 0.1, plate: PLATE_UPRIGHT },
    wings: 3.6, tint: 0, frame: 0, panes: 'none',
  },
  // Sat back against the core: the canopy's frame closes round the view.
  cage: {
    landscape: { eye: [0, 0.1, -0.42], dip: 0, plate: PLATE },
    portrait: { eye: [0, 0.2, -0.42], dip: 0, plate: PLATE },
    wings: 2.2, tint: 0.03, frame: 0.5, panes: 'all',
  },
  // Low on the rails: they run out almost edge on, like a sled's runners.
  sled: {
    landscape: { eye: [0, -0.2, 0.25], dip: -0.03, plate: PLATE },
    portrait: { eye: [0, -0.12, 0.25], dip: -0.03, plate: PLATE },
    wings: 3.0, tint: 0.004, frame: 0.03, panes: 'far',
  },
}

/** The most throttle steps a rail marks. */
export const MAX_STEP_MARKS = 8

/** The first cockpit draw's place in the frame: after everything in the world. */
export const COCKPIT_ORDER = 1e7

const RIG = /* glsl */ `
uniform mat4 uRig;
`

// The light the ship makes for itself: the core behind the seat (violet white, breathing) and the engine behind
// that (Magmaflow's yellow, only on the afterburner). Both are behind the eye, so they graze the faces in view.
// Worked out at each corner, not each pixel: a face is flat and a cell wide, and the screen is the cost here.
const LIGHTS = /* glsl */ `
uniform vec3 uCoreAt;
uniform float uCore;
uniform float uBurn;
vec3 shipLight(vec3 p, vec3 n, float shade) {
  vec3 toCore = uCoreAt - p;
  float d2 = dot(toCore, toCore);
  float facing = max(dot(n, normalize(toCore)), 0.0) * 0.75 + 0.25;
  vec3 core = vec3(0.78, 0.66, 1.0) * uCore * facing * 0.8 / (1.0 + d2 * 0.55);
  vec3 toFire = uCoreAt + vec3(0.0, 0.0, 1.5) - p;
  float f2 = dot(toFire, toFire);
  vec3 fire = vec3(1.0, 0.62, 0.16) * uBurn * (max(dot(n, normalize(toFire)), 0.0) * 0.7 + 0.3) * 1.1 / (1.0 + f2 * 0.3);
  return vec3(0.12 + 0.22 * shade) + core + fire;
}`

const HULL_VERT = /* glsl */ `
${RIG}
${LIGHTS}
attribute float aShade;
attribute float aLift;
uniform float uLift;
varying vec2 vUv;
varying vec3 vLight;
void main() {
  // The bar's top goes up with the plate when the plate is lifted clear of the screen's bottom controls.
  vec4 p = uRig * vec4(position + vec3(0.0, aLift * uLift, 0.0), 1.0);
  vUv = uv;
  // The pilot's own shadow: what is right under the eye is dark, so the floor never glares.
  vLight = shipLight(position, normal, aShade) * mix(0.3, 1.0, smoothstep(0.8, 2.8, length(p.xyz)));
  gl_Position = projectionMatrix * p;
}`

const HULL_FRAG = /* glsl */ `
uniform sampler2D atlas;
varying vec2 vUv;
varying vec3 vLight;
void main() {
  vec4 tile = texture2D(atlas, vUv);
  float lit = step(tile.a, 0.65);
  vec3 col = tile.rgb * mix(vLight, vec3(1.6 - 0.6 * tile.a), lit);
  // Alpha 0: a face to the world's bloom, as rock is. A glowing texel blooms.
  gl_FragColor = vec4(min(col, vec3(1.0)), lit);
}`

const GLASS_VERT = /* glsl */ `
${RIG}
${LIGHTS}
attribute float aShade;
attribute float aKind;
attribute vec2 aCell;
varying vec2 vUv;
varying vec2 vCell;
varying float vWing;
varying vec3 vLight;
void main() {
  vUv = uv; vCell = aCell;
  // Rimeglass (10) is nearly clear, a pane with a frame and a few flecks; Canopy glass (14), the wings, is tinted.
  vWing = step(12.0, aKind);
  vLight = shipLight(position, normal, aShade);
  gl_Position = projectionMatrix * uRig * vec4(position, 1.0);
}`

const GLASS_FRAG = /* glsl */ `
uniform sampler2D atlas;
uniform float uTint;
uniform float uFrame;
varying vec2 vUv;
varying vec2 vCell;
varying float vWing;
varying vec3 vLight;
void main() {
  vec4 tile = texture2D(atlas, vUv);
  float edge = smoothstep(0.84, 0.94, max(abs(vCell.x - 0.5), abs(vCell.y - 0.5)) * 2.0);
  float fleck = smoothstep(0.9, 0.97, dot(tile.rgb, vec3(0.3, 0.6, 0.1)));
  float a = mix(uTint + edge * uFrame + fleck * uTint * 2.0, 0.38 + edge * 0.2, vWing);
  gl_FragColor = vec4(min(tile.rgb * vLight, vec3(1.0)), a);
}`

const LIGHT_VERT = /* glsl */ `
${RIG}
attribute float aKind;
varying vec2 vUv;
varying float vKind;
void main() {
  vUv = uv; vKind = aKind;
  gl_Position = projectionMatrix * uRig * vec4(position, 1.0);
}`

// kind 0: a rail's strip, vUv.y 0 at the seat to 1 at the nose. kind 1: the core, mirrored in the canopy.
const LIGHT_FRAG = /* glsl */ `
uniform float uSpeed;
uniform float uAsked;
uniform float uBurn;
uniform float uCore;
uniform float uSpin;
uniform float uTime;
uniform float uSteps[${MAX_STEP_MARKS}];
uniform int uStepCount;
varying vec2 vUv;
varying float vKind;
void main() {
  if (vKind < 0.5) {
    float y = vUv.y;
    float cell = fract(y * 32.0);
    float bar = step(0.18, cell) * step(abs(vUv.x - 0.5), 0.36);
    float lit = step(y, uSpeed) * step(0.004, uSpeed);
    vec3 warm = mix(vec3(0.9, 0.24, 0.0), vec3(1.0, 0.6, 0.1), uBurn);
    float chase = 1.0 + uBurn * 0.5 * sin(y * 46.0 - uTime * 21.0);
    vec3 col = warm * bar * mix(0.05, 0.8, lit) * chase;
    float tick = 0.0;
    for (int i = 0; i < ${MAX_STEP_MARKS}; i++) {
      if (i < uStepCount) tick = max(tick, step(abs(y - uSteps[i]), 0.005));
    }
    // A step's tick is a thin grey line across the strip; the speed asked for is a wide white one.
    col = mix(col, vec3(0.12), tick * step(abs(vUv.x - 0.5), 0.36));
    float asked = step(abs(y - uAsked), 0.012) * step(0.004, uAsked);
    col = mix(col, vec3(0.9), asked);
    // What is lit writes a little alpha, so the world's bloom gives it a glow and no more.
    gl_FragColor = vec4(col, max(lit * bar * 0.3, asked * 0.5));
  } else {
    vec2 q = vUv * 2.0 - 1.0;
    float r = length(q);
    float ang = atan(q.y, q.x) + uSpin;
    float ring = smoothstep(0.1, 0.0, abs(r - 0.56));
    float arms = (0.5 + 0.5 * sin(ang * 2.0 + r * 9.0)) * smoothstep(1.0, 0.56, r) * step(0.56, r);
    vec3 col = (vec3(1.0) * ring + vec3(0.42, 0.26, 0.8) * arms) * uCore * 0.05 + vec3(1.0, 0.62, 0.16) * uBurn * arms * 0.04;
    gl_FragColor = vec4(col, 0.0);
  }
}`

const PLATE_VERT = /* glsl */ `
${RIG}
uniform mat4 uPlace;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * uRig * uPlace * vec4(position, 1.0);
}`

const PLATE_FRAG = /* glsl */ `
uniform sampler2D face;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(face, vUv);
  if (c.a < 0.5) discard;
  // The view's last step brightens what is written as it turns light into screen colour; the plate's own colours are undone first, so they show as drawn.
  gl_FragColor = vec4(pow(c.rgb, vec3(2.2)), 0.0);
}`

function geometryOf(f: ShipFaces): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(f.positions, 3))
  g.setAttribute('normal', new Float32BufferAttribute(f.normals, 3))
  g.setAttribute('uv', new Float32BufferAttribute(f.uvs, 2))
  g.setAttribute('aCell', new Float32BufferAttribute(f.cell, 2))
  g.setAttribute('aShade', new Float32BufferAttribute(f.shade, 1))
  g.setAttribute('aKind', new Float32BufferAttribute(f.kind, 1))
  g.setIndex(f.index)
  return g
}

/** The see-through faces worth drawing from `eye`: every wing face, and the canopy's panes that are away from the eye and turned to it. */
function farPanes(f: ShipFaces, eye: readonly [number, number, number], none = false): ShipFaces {
  const out: ShipFaces = { positions: [], normals: [], uvs: [], cell: [], shade: [], kind: [], index: [] }
  const faces = f.positions.length / 12
  for (let i = 0; i < faces; i++) {
    const c = [0, 0, 0]
    for (let k = 0; k < 4; k++) for (let a = 0; a < 3; a++) c[a] += f.positions[(i * 4 + k) * 3 + a] / 4
    c[0] -= eye[0]; c[1] -= eye[1]; c[2] += eye[2]
    const far = Math.hypot(c[0], c[1], c[2])
    const square = Math.abs(c[0] * f.normals[i * 12] + c[1] * f.normals[i * 12 + 1] + c[2] * f.normals[i * 12 + 2]) / Math.max(far, 1e-6)
    if (f.kind[i * 4] === 10 && (none || far < 1.3 || square < 0.45)) continue
    const base = out.positions.length / 3
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k
      out.positions.push(f.positions[v * 3], f.positions[v * 3 + 1], f.positions[v * 3 + 2]); out.normals.push(f.normals[v * 3], f.normals[v * 3 + 1], f.normals[v * 3 + 2])
      out.uvs.push(f.uvs[v * 2], f.uvs[v * 2 + 1]); out.cell.push(f.cell[v * 2], f.cell[v * 2 + 1]); out.shade.push(f.shade[v]); out.kind.push(f.kind[v])
    }
    for (let k = 0; k < 6; k++) out.index.push(f.index[i * 6 + k] - i * 4 + base)
  }
  return out
}

/** A thin bar of Umberslate from one corner to the other (render axes, cells from the seat): what the plate stands on. */
function addBar(f: ShipFaces, lo: readonly [number, number, number], hi: readonly [number, number, number]): void {
  const sides: [number[], number[][], number][] = [
    [[0, 1, 0], [[lo[0], hi[1], hi[2]], [hi[0], hi[1], hi[2]], [hi[0], hi[1], lo[2]], [lo[0], hi[1], lo[2]]], 1],
    [[0, 0, 1], [[lo[0], lo[1], hi[2]], [hi[0], lo[1], hi[2]], [hi[0], hi[1], hi[2]], [lo[0], hi[1], hi[2]]], 0.84],
    [[0, -1, 0], [[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], lo[1], hi[2]], [lo[0], lo[1], hi[2]]], 0.42],
  ]
  const rect = tileRect(2, 1)
  for (const [n, corners, shade] of sides) {
    const base = f.positions.length / 3
    corners.forEach((c, i) => {
      f.positions.push(c[0], c[1], c[2]); f.normals.push(n[0], n[1], n[2])
      // One row of the tile along the bar.
      f.uvs.push(rect.u + (i === 1 || i === 2 ? rect.side : 0), rect.v + (i >= 2 ? rect.side * 0.19 : 0))
      f.cell.push(0, 0); f.shade.push(shade); f.kind.push(2)
    })
    f.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
}

/** The terrain's atlas as a texture of the cockpit's own (a few hundred KB, made once a cockpit). */
function atlasTexture(): DataTexture {
  const t = new DataTexture(buildAtlas(), ATLAS, ATLAS, RGBAFormat)
  t.magFilter = NearestFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const PLATE_W = 256, PLATE_H = 128

/** What the plate shows; it is drawn again only when one of these changes. */
interface PlateFace { speed: string; burn: number; on: boolean }

function drawPlate(ctx: CanvasRenderingContext2D, face: PlateFace, font: string): void {
  const w = PLATE_W, h = PLATE_H, c = 18
  ctx.clearRect(0, 0, w, h)
  // A chamfered plate, as the HUD's are: two corners cut.
  ctx.beginPath()
  ctx.moveTo(c, 2); ctx.lineTo(w - 2, 2); ctx.lineTo(w - 2, h - c); ctx.lineTo(w - c, h - 2); ctx.lineTo(2, h - 2); ctx.lineTo(2, c); ctx.closePath()
  ctx.fillStyle = '#08141f'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = face.on ? '#8fb3c7' : '#3d5566'
  ctx.stroke()
  if (!face.on) return
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'right'
  ctx.font = `600 74px ${font}`
  ctx.fillText(face.speed, 164, 84)
  ctx.textAlign = 'left'
  ctx.font = `600 24px ${font}`
  ctx.fillStyle = '#c9dbe6'
  ctx.fillText('G/S', 176, 84)
  // The afterburner: Magmaflow's yellow filling a track.
  ctx.fillStyle = '#1d3547'
  ctx.fillRect(20, 100, w - 54, 10)
  if (face.burn > 0) { ctx.fillStyle = '#ffd040'; ctx.fillRect(20, 100, (w - 54) * face.burn / 10, 10) }
}

export interface CockpitOptions {
  direction?: CockpitDirection
  /** The plate's font, a CSS family list. */
  font?: string
  /** For trying a pose in the lab: the eye and the dip, over both layouts'. */
  tune?: { eye?: readonly [number, number, number]; dip?: number; plateAt?: readonly [number, number, number]; plateTilt?: number; plateWidth?: number }
}

/** What the plate is kept clear of (Cockpit.layout). */
export interface CockpitView {
  tanHalfFov: number
  clearBottom: number
  /** The screen's width in CSS pixels, for a display that must stand between controls of a fixed size (the throttle is 122 px wide whatever the phone). Left out where nobody knows it. */
  width?: number
}

export interface CockpitStats { draws: number; triangles: number }

export interface Cockpit {
  /** Add this to the scene; where it stands does not matter, it is drawn in the eye's own space. */
  group: Group
  /**
   * Tell it the screen's shape: wider than tall or not. Cheap; call on every resize, or every frame. `view` says what
   * the plate must stay clear of: the tangent of half the camera's upright angle, and how much of the screen's height
   * the controls along its bottom take (0 to 1, the hotbar's top edge in the app). The plate and the bar it stands on
   * are lifted until the whole plate, burn bar and all, is above that line.
   */
  layout(aspect: number, view?: CockpitView): void
  /** A frame: `dt` seconds since the last, `still` for a person who asked for less motion. */
  update(state: ShipFlightState, dt: number, still: boolean): void
  stats(): CockpitStats
  dispose(): void
}

const ease = (now: number, to: number, dt: number, rate: number): number => now + (to - now) * (1 - Math.exp(-dt * rate))

/** Build a ship's cockpit. */
export function buildCockpit(look: ShipLook = FIRST_SHIP_LOOK, opts: CockpitOptions = {}): Cockpit {
  const dress = DRESS[opts.direction ?? 'seat']
  const font = opts.font ?? "'Monaspace Krypton', ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
  const seat: [number, number, number] = [look.seat[0] + 0.5, look.seat[1] + 0.5, look.seat[2] + 0.5]
  // Only what is level with the seat or ahead of it can be seen from it; the wings are brought forward.
  const wing = (b: ShipBlock): boolean => b[3] === 14
  const ahead = look.blocks.filter((b) => b[2] >= look.seat[2] || wing(b))
  const move = (b: ShipBlock): readonly [number, number, number] | null => (wing(b) ? [0, 0, dress.wings] : null)
  const atlas = atlasTexture()

  const rig = new Matrix4()
  const lights = {
    uCoreAt: { value: new Vector3(look.core[0] + 0.5 - seat[0], look.core[1] + 0.5 - seat[1], -(look.core[2] + 0.5 - seat[2])) },
    uCore: { value: 0.7 },
    uBurn: { value: 0 },
  }
  const shared = { uRig: { value: rig }, atlas: { value: atlas as Texture }, ...lights }

  const uLift = { value: 0 }
  const hullMat = new ShaderMaterial({ vertexShader: HULL_VERT, fragmentShader: HULL_FRAG, uniforms: { ...shared, uLift }, transparent: true, blending: NoBlending })
  const hullFaces = meshShip(ahead, seat, 'solid', move)
  addBar(hullFaces, [-0.5, PLATE.at[1] - PLATE.width * 0.25 - 0.05, PLATE.at[2] - 0.05], [0.5, PLATE.at[1] - PLATE.width * 0.25 + 0.01, PLATE.at[2] + 0.05])
  const hullGeo = geometryOf(hullFaces)
  // The bar is the last twelve corners; the ones along its top are the ones that rise with the plate.
  const barTop = PLATE.at[1] - PLATE.width * 0.25 + 0.01
  const count = hullFaces.positions.length / 3
  const lifts = new Float32Array(count)
  for (let v = count - 12; v < count; v++) if (Math.abs(hullFaces.positions[v * 3 + 1] - barTop) < 1e-6) lifts[v] = 1
  hullGeo.setAttribute('aLift', new Float32BufferAttribute(lifts, 1))
  const hull = new Mesh(hullGeo, hullMat)

  const glassMat = new ShaderMaterial({
    vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG,
    uniforms: { ...shared, uTint: { value: dress.tint }, uFrame: { value: dress.frame } },
    transparent: true, depthWrite: false, side: DoubleSide,
    // Blended over what is behind, leaving the bloom's tag (alpha) as it was, as the terrain's see-through pass does.
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const panes = meshShip(ahead, seat, 'clear', move)
  const glass = new Mesh(geometryOf(dress.panes === 'all' ? panes : farPanes(panes, dress.landscape.eye, dress.panes === 'none')), glassMat)

  // The lights: a strip along the top of each rail (the Rustband blocks ahead of the seat), and the core's ring in the pane.
  const strips: ShipFaces = { positions: [], normals: [], uvs: [], cell: [], shade: [], kind: [], index: [] }
  const quad = (p: number[][], kind: number): void => {
    const base = strips.positions.length / 3
    p.forEach((c, i) => { strips.positions.push(c[0], c[1], c[2]); strips.normals.push(0, 1, 0); strips.uvs.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0); strips.cell.push(0, 0); strips.shade.push(1); strips.kind.push(kind) })
    strips.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const rails = look.blocks.filter((b) => b[3] === 5 && b[2] > look.seat[2])
  const xs = [...new Set(rails.map((b) => b[0]))]
  for (const x of xs) {
    const zs = rails.filter((b) => b[0] === x).map((b) => b[2])
    const y = rails[0][1] + 1 - seat[1] + 0.004
    const near = -(Math.min(...zs) - seat[2]) - 0.08, far = -(Math.max(...zs) + 1 - seat[2]) + 0.08
    const mid = x + 0.5 - seat[0], half = 0.11
    quad([[mid - half, y, near], [mid + half, y, near], [mid + half, y, far], [mid - half, y, far]], 0)
  }
  // The pane the core shows in: the canopy's far face over the windshield, high in the view.
  const pane = look.blocks.find((b) => b[3] === 10 && b[1] === look.seat[1] + 1 && b[2] > look.seat[2])
  if (pane) {
    const z = -(pane[2] + 1 - seat[2]) + 0.01, s = 0.17, cy = 0.74
    quad([[-s, cy - s, z], [s, cy - s, z], [s, cy + s, z], [-s, cy + s, z]], 1)
  }
  const lightUniforms = {
    ...shared,
    uSpeed: { value: 0 }, uAsked: { value: 0 }, uSpin: { value: 0 }, uTime: { value: 0 },
    uSteps: { value: new Float32Array(MAX_STEP_MARKS) }, uStepCount: { value: 0 },
  }
  const lightMat = new ShaderMaterial({
    vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, uniforms: lightUniforms,
    transparent: true, depthWrite: false, side: DoubleSide,
    // Added to what is behind; a lit bar writes alpha so the world's bloom takes it.
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  })
  const light = new Mesh(geometryOf(strips), lightMat)

  // The plate, where there is a canvas to draw it on.
  let plate: Mesh | null = null
  let plateTex: CanvasTexture | null = null
  let plateCtx: CanvasRenderingContext2D | null = null
  const place = new Matrix4()
  let plateWidth = 0.5
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = PLATE_W; canvas.height = PLATE_H
      plateCtx = canvas.getContext('2d')
      if (plateCtx) {
        plateTex = new CanvasTexture(canvas)
        plateTex.magFilter = LinearFilter
        plateTex.minFilter = LinearMipmapLinearFilter
        const g = new BufferGeometry()
        g.setAttribute('position', new Float32BufferAttribute([-0.5, -0.25, 0, 0.5, -0.25, 0, 0.5, 0.25, 0, -0.5, 0.25, 0], 3))
        g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
        g.setIndex([0, 1, 2, 0, 2, 3])
        plate = new Mesh(g, new ShaderMaterial({ vertexShader: PLATE_VERT, fragmentShader: PLATE_FRAG, uniforms: { uRig: shared.uRig, uPlace: { value: place }, face: { value: plateTex } }, transparent: true, blending: NoBlending }))
      }
    } catch { plate = null }
  }

  const group = new Group()
  const meshes = [hull, glass, light, ...(plate ? [plate] : [])]
  meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = COCKPIT_ORDER + i; m.matrixAutoUpdate = false; group.add(m) })
  // Drawn over the world whatever is near the eye: the depth so far is forgotten before the first of them.
  // The mask is opened first: whatever drew last may have left depth writes off (a see-through thing does), and a
  // clear with them off clears nothing.
  hull.onBeforeRender = (renderer: WebGLRenderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth() }

  let pose = dress.landscape
  let posed: Pose | null = null
  let posedTan = 0, posedClear = 0
  const shown: PlateFace = { speed: '', burn: -1, on: false }
  // The frame's own motion, eased: roll, tilt, swing, and the push back.
  let roll = 0, tilt = 0, swing = 0, slide = 0, rise = 0, press = 0, lastShare = 0, clock = 0, spin = 0, seen = false
  const mRoll = new Matrix4(), mTilt = new Matrix4(), mSwing = new Matrix4(), mMove = new Matrix4(), mEye = new Matrix4(), mDip = new Matrix4()

  return {
    group,
    layout(aspect, view) {
      const base = aspect < 1 ? dress.portrait : dress.landscape
      const tan = view && view.tanHalfFov > 0 ? view.tanHalfFov : 0
      const clear = view ? Math.round(clampTo(view.clearBottom, 0, 0.5) * 500) / 500 : 0
      if (base === posed && tan === posedTan && clear === posedClear) return
      posed = base; posedTan = tan; posedClear = clear
      const t = opts.tune
      pose = t ? { eye: t.eye ?? base.eye, dip: t.dip ?? base.dip, plate: { at: t.plateAt ?? base.plate.at, tilt: t.plateTilt ?? base.plate.tilt, width: t.plateWidth ?? base.plate.width } } : base
      plateWidth = pose.plate.width
      place.makeRotationX(-pose.plate.tilt)
      place.scale(new Vector3(plateWidth, plateWidth, 1))
      // How far up the plate must go for its bottom edge to stand above the controls: found in the frame at rest (the
      // eye's place and the dip, none of the motion), twice over since the dip turns a lift into a little depth.
      let lift = 0
      if (tan > 0 && clear > 0) {
        const want = -1 + 2 * (clear + 0.025)
        const cd = Math.cos(pose.dip), sd = Math.sin(pose.dip)
        const half = plateWidth * 0.25 * Math.cos(pose.plate.tilt), back = plateWidth * 0.25 * Math.sin(pose.plate.tilt)
        for (let i = 0; i < 3; i++) {
          // The plate's bottom edge, from the eye: seat space, then the eye's place, then the dip (a turn about X by -dip).
          const y = pose.plate.at[1] + lift - half - pose.eye[1], z = pose.plate.at[2] + back + pose.eye[2]
          const ey = y * cd + z * sd, ez = -y * sd + z * cd
          const depth = Math.max(0.1, -ez)
          const now = ey / (depth * tan)
          if (now >= want) break
          lift += ((want - now) * depth * tan) / cd
        }
      }
      uLift.value = lift
      place.setPosition(pose.plate.at[0], pose.plate.at[1] + lift, pose.plate.at[2])
    },
    update(state, dt, still) {
      if (!posed) this.layout(2)
      const step = Math.min(0.1, Math.max(0, dt))
      const share = speedShare(state), asked = askedShare(state), burn = clampTo(state.burn, 0, 1)
      const yaw = clampTo(state.yawRate, -4, 4), pitch = clampTo(state.pitchRate, -4, 4)
      const strafe = clampTo(state.strafe, -1, 1), lift = clampTo(state.lift, -1, 1)
      clock += step
      // How hard it is speeding up or slowing, in shares of the top speed a second.
      const gain = seen && step > 0 ? (share - lastShare) / step : 0
      lastShare = share; seen = true
      if (still) {
        roll = tilt = swing = slide = rise = press = 0
      } else {
        // Leans into a turn and a slide, lags a climb, and is pressed back by speed gained.
        roll = ease(roll, Math.max(-0.16, Math.min(0.16, yaw * 0.07 - strafe * 0.06)), step, 7)
        swing = ease(swing, Math.max(-0.07, Math.min(0.07, yaw * 0.03)), step, 6)
        tilt = ease(tilt, Math.max(-0.07, Math.min(0.07, -pitch * 0.035)), step, 6)
        slide = ease(slide, -strafe * 0.035, step, 8)
        rise = ease(rise, -lift * 0.03, step, 8)
        press = ease(press, Math.max(-0.05, Math.min(0.09, gain * 0.07)) + burn * 0.03, step, 5)
      }
      // The afterburner shakes the frame a little; the idle ship barely floats.
      const shake = still ? 0 : burn * 0.007
      const float = still ? 0 : 0.003
      const sx = shake * (Math.sin(clock * 71.3) + Math.sin(clock * 113.7)) * 0.5
      const sy = shake * (Math.sin(clock * 89.1 + 1.3) + Math.sin(clock * 131.9)) * 0.5 + float * Math.sin(clock * 1.1)
      mEye.makeTranslation(-pose.eye[0], -pose.eye[1], pose.eye[2])
      mDip.makeRotationX(-pose.dip)
      mSwing.makeRotationY(swing)
      mTilt.makeRotationX(tilt)
      mRoll.makeRotationZ(roll)
      mMove.makeTranslation(slide + sx, rise + sy - press * 0.25, -press)
      rig.copy(mMove).multiply(mRoll).multiply(mTilt).multiply(mSwing).multiply(mDip).multiply(mEye)

      // The core breathes, faster with speed; held steady for less motion.
      spin += still ? 0 : step * (0.5 + 5 * share + 4 * burn)
      lights.uCore.value = !state.seated ? 0.25 : still ? 0.7 : 0.62 + 0.2 * Math.sin(clock * (1.3 + 5 * share)) + 0.18 * share
      lights.uBurn.value = still ? burn * 0.8 : burn * (0.85 + 0.15 * Math.sin(clock * 37))
      lightUniforms.uSpeed.value = state.seated ? share : 0
      lightUniforms.uAsked.value = state.seated ? asked : 0
      lightUniforms.uSpin.value = spin
      lightUniforms.uTime.value = still ? 0 : clock
      const steps = state.steps ?? []
      const marks = lightUniforms.uSteps.value
      let n = 0
      for (const s of steps) { if (n < MAX_STEP_MARKS && s > 0 && state.topSpeed > 0) marks[n++] = Math.min(1, s / state.topSpeed) }
      lightUniforms.uStepCount.value = state.seated ? n : 0

      if (plateCtx && plateTex) {
        const speed = Math.abs(state.speed)
        const text = !Number.isFinite(speed) ? '0' : speed < 10 ? (Math.round(speed * 10) / 10).toFixed(speed > 0 && speed < 10 && speed % 1 !== 0 ? 1 : 0) : String(Math.round(speed))
        const tenths = Math.round(burn * 10)
        if (text !== shown.speed || tenths !== shown.burn || state.seated !== shown.on) {
          shown.speed = text; shown.burn = tenths; shown.on = state.seated
          drawPlate(plateCtx, shown, font)
          plateTex.needsUpdate = true
        }
      }
    },
    stats() {
      let triangles = 0
      for (const m of meshes) triangles += (m.geometry.index?.count ?? 0) / 3
      return { draws: meshes.length, triangles }
    },
    dispose() {
      for (const m of meshes) { m.geometry.dispose(); (m.material as ShaderMaterial).dispose() }
      atlas.dispose()
      plateTex?.dispose()
      group.clear()
    },
  }
}
