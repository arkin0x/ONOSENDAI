/**
 * Compass3D — 3D compass showing orientation in world space.
 *
 * The compass camera copies the main camera's orientation, so it follows a free
 * orbit rather than only the 90 degree axis snaps. It used to copy `view`, which
 * matched while the world group carried that same rotation, but `view` no longer
 * describes where you are looking.
 *
 * Arrows are drawn along the *cyberspace* axes. The scene's local frame is those
 * axes permuted by `axes` (local x is screen-right, y is up, z is out), so each
 * arrow is placed along whichever local direction its axis currently maps to.
 * Otherwise red would mean "whatever is on the right" rather than X.
 *
 * Text labels project from the rotated arrow tips to screen space.
 *
 * It draws a frame only when something it shows has changed: the pose, the
 * axes or its size. The camera rests far more than it turns, and a frame the
 * same as the last was a render, a context switch in the GPU process and a
 * composite spent on nothing, every display refresh, on a canvas of its own
 * (arkinox, 2026-10-20: /tv and the main view chug on his Windows laptop; the
 * compass is not shown on /tv, so this is the main view's and the
 * workshop's part). A canvas nobody draws to keeps showing its last frame.
 *
 * Out of the way (a placement lined up, the phone's menu open), it is hidden,
 * never unmounted: each mount is a WebGL context of its own, made and its
 * shaders compiled again, and BUILD unmounted it at every hide and every move,
 * a new context each time (2026-11-18, memory over a long session of kit
 * imports and BUILD: 63 contexts made in 15 minutes for one compass).
 *
 * The black sun rides on it (arkinox, 2026-11-24: "Can we add the black sun to
 * the 3d compass? that would help"). The sun is the direction +Z_cs and has no
 * place (scene/BlackSun.tsx), so the bearing to it is the same from anywhere:
 * it is drawn out along the Z arrow, past the arrowhead and past the Z label:
 * a dark disc in a glowing violet ring (arkinox, 2026-11-24: "it should be
 * beyond the Z+ arrow, not on top of the arrow. make it be past the letter Z
 * on that axis"). Turned away from you, it lies past the centre of the ball,
 * and is drawn dimmed through whatever is in front of it rather than hidden.
 * The workshop leaves it off: the bench is a shard's own frame, which a
 * placed shard can be turned out of, so a sun there would say something false.
 *
 * In TERRAIN the centre is your chunk (arkinox, 2026-11-29: "could the 3D
 * compass in terrain mode have a green cube in the center and the axis arrows
 * attached to the cube's appropriate faces; inside the cube you see a small
 * red dot indicating where you are in relation to the cube's volume"). The
 * cube is the chunk you are in (an aligned h5, 32 cubed: lib/terrain/coords.ts),
 * in TERRAIN's mint, a faint fill with clear edges, laid along the same
 * cyberspace axes as the arrows, so it turns with the view as they do. Each
 * arrow starts at its + face's centre and ends where it always did, so the
 * labels and the sun keep their places. The red dot is your head's cell in
 * that chunk (0 to 31 on each axis), drawn over everything so the faces never
 * hide it, and moved only when the cell changes. An axis seen end on puts
 * its label over the cube, on the dot, so that label goes faint there.
 * Every other mode keeps the white centre dot.
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Quaternion, Vector3, type Group, type Mesh, type MeshBasicMaterial } from 'three'
import { useCyberspace } from '../store/useCyberspace'
import { cameraPose } from '../lib/cameraPose'
import type { AxisName, Position, ViewAxes } from '../lib/space'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { outlineMaterial, sizeOutline } from './hiddenParts'
import { N } from '../lib/terrain/coords'

interface LabelPosition {
  axis: 'x' | 'y' | 'z'
  screen: { x: number; y: number }
  /** Over TERRAIN's chunk cube (its axis seen end on): drawn faint, so the red dot reads through it. */
  faint?: boolean
}

/** The labels, in the order they are drawn. */
const AXES = ['x', 'y', 'z'] as const

const CAMERA_DISTANCE = 5
const ARROW_LENGTH = 1.2
const ARROW_THICKNESS = 0.08
const CONE_RADIUS = ARROW_THICKNESS * 2
const CONE_HEIGHT = 0.3
const LABEL_OFFSET = 0.2

/** Half the vertical field of view's tangent: the compass camera's 40 degrees. */
const HALF_FOV_TAN = Math.tan((20 * Math.PI) / 180)

/**
 * The black sun beyond the Z arrow, in the compass's units: outward from the
 * centre, the arrow, then its Z label, then the sun.
 *
 * The panel is small (84px on a phone) and the Z label is fixed in pixels, so
 * the three only fit end to end with the arrows a little shorter while the
 * sun is shown: SUN_ARROW instead of ARROW_LENGTH, every label the usual
 * LABEL_OFFSET past its arrow. The sun stands at SUN_AT, but never further
 * out on screen than SUN_EDGE of the way from the centre to the panel's edge
 * (sunReach), so the ring stays inside the panel when the axis leans toward
 * you and perspective swings it outward. Seen end on, the reach collapses to
 * the centre, where the ring circles the centre dot.
 *
 * Its size on screen never changes with depth (sunScale), as the scene sun's
 * does not: a thing at infinity does not grow as it swings toward you. It
 * grows only as it comes end on, by up to SUN_RETICLE, so the ring stands
 * clear round the centre dot rather than hiding behind it.
 */
const SUN_ARROW = 0.85
const SUN_AT = 2.2
const SUN_EDGE = 0.8
const SUN_RETICLE = 1.8
const SUN_DISC = 0.12
/** The corona: its glow fades to nothing over [0] to [1], is full over [1] to [2], fades out over [2] to [3]. */
const SUN_CORONA = [0.08, 0.12, 0.16, 0.23] as const
/** Opacities [disc, corona]: facing you, and turned away past the centre. */
const SUN_NEAR = [0.85, 1] as const
const SUN_FAR = [0.6, 0.9] as const
/** The disc's colour: the unlit space a black sun is. */
const SUN_DARK = '#06030c'
/**
 * The corona's colours, core and glow, matched to the scene sun as it shows
 * on screen (arkinox, 2026-11-24: "the purple ring isn't the same bright color
 * as the actual black sun"). The scene sun is BLACK_SUN (#9258d1) at 0.9
 * through the world's bloom, intensity 2.6 at a threshold near zero
 * (worldBloom.tsx), which lifts it far past the swatch: measured in the
 * canonical view, its rim's median pixel is #dc90ff to #dea3ff (375px and
 * 1440px). Its brightest pixels read near white, but those are where the
 * spawn's white outline crosses it. The compass has no bloom, so the core is
 * that rim colour a shade hotter and the glow either side, standing in for
 * the bloom's spread, a shade deeper: a whiter core read as white, not violet,
 * at the compass's size.
 */
const SUN_CORE = '#e8acff'
const SUN_GLOW = '#d48cff'

/**
 * The chunk cube TERRAIN draws at the centre, in the compass's units: its
 * half side, so each arrow starts CHUNK_HALF out from the centre, on its face.
 * The arrows still end where they always did (ARROW_LENGTH, or SUN_ARROW
 * with the sun), so the labels and the sun keep the places they always had.
 */
const CHUNK_HALF = 0.4
/** TERRAIN's mint (styles.css --terrain-mode). */
const CHUNK_MINT = '#7cffc4'
const CHUNK_FILL_OPACITY = 0.14
const CHUNK_EDGE_PX = 1.5
const CHUNK_EDGE_OPACITY = 0.95
/** The red dot: your cell in the chunk. About 5 CSS pixels across on a phone's 84px compass. */
const DOT_RADIUS = 0.1
const DOT_RED = '#ff2d3c'
/**
 * How far from the centre the dot's centre goes along an axis: the corner
 * cells put it in the cube's corners, just touching the faces from inside.
 */
const DOT_SPAN = CHUNK_HALF - DOT_RADIUS
/** A label's opacity while it lies over the cube (overChunk). */
const FAINT_LABEL = 0.35

/** Local-frame direction that a cyberspace axis currently points along. */
export function localDir(axes: ViewAxes, axis: AxisName): Vector3 {
  const screen = [axes.right, axes.up, axes.out]
  const v = new Vector3()
  const comp: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z']
  for (let i = 0; i < 3; i++) if (screen[i].axis === axis) v[comp[i]] = screen[i].dir
  return v
}

const UP = new Vector3(0, 1, 0)

/**
 * One arrow along `dir`: its shaft from `from` out to `length`, its head
 * centred at `length`. `from` is 0 from the centre, or CHUNK_HALF from the
 * chunk cube's face in TERRAIN.
 */
function Arrow({ dir, color, length, from = 0 }: { dir: Vector3; color: string; length: number; from?: number }): JSX.Element {
  const q = useMemo(
    () => new Quaternion().setFromUnitVectors(UP, dir.clone().normalize()),
    [dir],
  )
  return (
    <group quaternion={q} name={`compass-arrow-${color}`}>
      <mesh name="compass-shaft" position={[0, from + (length - from) / 2, 0]}>
        <cylinderGeometry args={[ARROW_THICKNESS, ARROW_THICKNESS, length - from, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.3} />
      </mesh>
      <mesh name="compass-head" position={[0, length, 0]}>
        <coneGeometry args={[CONE_RADIUS, CONE_HEIGHT, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.3} />
      </mesh>
    </group>
  )
}

type Dirs = Record<'x' | 'y' | 'z', Vector3>

/** Your cell in the chunk you are in, kept between store changes (seeHere). */
export interface Here {
  /** 0 to 31 on x, y and z: the offset of your cell from the chunk's low corner. NaN before the first look. */
  cell: [number, number, number]
  /** The position last looked at: the same one again is no change, read with no work at all. */
  seen: Position | null
}

export function nowhere(): Here {
  return { cell: [NaN, NaN, NaN], seen: null }
}

/**
 * Brings `here` up to the cell `p` is in, within its chunk (an aligned h5,
 * so the low five bits of each axis), and says whether that cell changed.
 * The store hands out a new position only when you move, so the same one
 * again returns at once, allocating nothing; a move works out the three
 * offsets once.
 */
export function seeHere(here: Here, p: Position): boolean {
  if (p === here.seen) return false
  here.seen = p
  const x = Number(p.x & 31n), y = Number(p.y & 31n), z = Number(p.z & 31n)
  const c = here.cell
  if (c[0] === x && c[1] === y && c[2] === z) return false
  c[0] = x; c[1] = y; c[2] = z
  return true
}

/** One offset (0 to 31) as a distance from the cube's centre along its axis: -DOT_SPAN to DOT_SPAN. */
const along = (offset: number): number => ((offset / (N - 1)) * 2 - 1) * DOT_SPAN

/**
 * Where the dot goes for a cell (0 to 31 on each cyberspace axis), written
 * to `out`: each offset carried along the direction its axis points in the
 * compass (`dirs`, the same as the arrows), so offset 31 on X is out toward
 * the +X face and 0 toward the face opposite. No allocation.
 */
export function dotAt(cell: readonly number[], dirs: Dirs, out: Vector3): Vector3 {
  return out.set(0, 0, 0)
    .addScaledVector(dirs.x, along(cell[0]))
    .addScaledVector(dirs.y, along(cell[1]))
    .addScaledVector(dirs.z, along(cell[2]))
}

/** The twelve edges of the chunk cube, six numbers each, for its outline. */
function cubeEdges(h: number): Float32Array {
  const out: number[] = []
  for (const a of [-h, h]) for (const b of [-h, h]) {
    out.push(-h, a, b, h, a, b) // along x
    out.push(a, -h, b, a, h, b) // along y
    out.push(a, b, -h, a, b, h) // along z
  }
  return new Float32Array(out)
}

/** The chunk cube's parts, made once per compass that shows it. */
function makeChunkCube(): { edges: LineSegments2; dispose: () => void } {
  const geometry = new LineSegmentsGeometry()
  geometry.setPositions(cubeEdges(CHUNK_HALF))
  const material = outlineMaterial({ color: CHUNK_MINT, opacity: CHUNK_EDGE_OPACITY, px: CHUNK_EDGE_PX })
  const edges = new LineSegments2(geometry, material)
  edges.name = 'compass-chunk-edges'
  edges.frustumCulled = false
  edges.renderOrder = 1
  return { edges, dispose: () => { geometry.dispose(); material.dispose() } }
}

/**
 * Whether a label at (x, y) CSS pixels lies over the chunk cube on a
 * compass `height` pixels tall: within the cube's near face as seen end on
 * (CHUNK_HALF at the camera's distance less CHUNK_HALF), and a little more.
 * Seen end on, an axis's label lands on the centre, where it would hide the
 * red dot behind its letter.
 */
export function overChunk(x: number, y: number, width: number, height: number): boolean {
  const reach = (CHUNK_HALF / ((CAMERA_DISTANCE - CHUNK_HALF) * HALF_FOV_TAN)) * (height / 2) * 1.2
  return Math.hypot(x - width / 2, y - height / 2) < reach
}

/** The layout the tests check the chunk cube against. */
export const CHUNK_LAYOUT = { half: CHUNK_HALF, dotRadius: DOT_RADIUS, dotSpan: DOT_SPAN } as const

const INVERSE = new Quaternion()

/**
 * Where the black sun lies as the compass camera sees it: `sunDir` (the +Z
 * arrow's direction) turned into the camera's own frame and written to `out`.
 * +x is screen right, +y screen up, +z out of the screen toward you; so a sun
 * ahead of you, the way the canonical view faces, comes out at -z. No
 * allocation: it is called on every frame the compass draws.
 */
export function sunInView(sunDir: Vector3, pose: Quaternion, out: Vector3): Vector3 {
  INVERSE.copy(pose).invert()
  return out.copy(sunDir).applyQuaternion(INVERSE)
}

/**
 * How near the sun's side of the ball is, 0 to 1: 1 when it points out of the
 * screen at you, 0 when it points into it, past the centre. Eased over a band
 * either side of edge-on so the dimming never pops as you orbit.
 */
export function sunNearness(inView: Vector3): number {
  const t = Math.min(1, Math.max(0, (inView.z + 0.25) / 0.5))
  return t * t * (3 - 2 * t)
}

export type SunBearing = 'ahead' | 'behind' | 'left' | 'right' | 'up' | 'down'

/** The plain word for where the sun is from where you look: its largest component. */
export function sunBearing(inView: Vector3): SunBearing {
  const ax = Math.abs(inView.x), ay = Math.abs(inView.y), az = Math.abs(inView.z)
  if (az >= ax && az >= ay) return inView.z < 0 ? 'ahead' : 'behind'
  if (ax >= ay) return inView.x < 0 ? 'left' : 'right'
  return inView.y < 0 ? 'down' : 'up'
}

/** What a screen reader hears for each bearing. */
export const SUN_WORDS: Record<SunBearing, string> = {
  ahead: 'Black sun ahead',
  behind: 'Black sun behind you',
  left: 'Black sun to your left',
  right: 'Black sun to your right',
  up: 'Black sun above',
  down: 'Black sun below',
}

const SUN_SEEN = new Vector3()

/**
 * How far out along the Z arrow the sun stands, for a sun seen at `inView`
 * (sunInView): SUN_AT, or less where SUN_AT would put its centre more than
 * SUN_EDGE of the way to the panel's edge. A point L out along the axis
 * lands L * lateral / ((CAMERA_DISTANCE - L * z) * tan) from the centre in
 * the camera's normalised units, so the reach that lands exactly on SUN_EDGE
 * solves directly. End on (no lateral) it never reaches the edge.
 */
export function sunReach(inView: Vector3): number {
  const lateral = Math.hypot(inView.x, inView.y)
  const k = SUN_EDGE * HALF_FOV_TAN
  const denom = lateral + k * inView.z
  if (denom <= 0) return SUN_AT
  return Math.min(SUN_AT, (k * CAMERA_DISTANCE) / denom)
}

/**
 * The sun's scale at `reach` (sunReach) for a sun seen at `inView`: its
 * depth over the compass's own distance, so its size on screen stays the
 * same however far round the ball it is, and up to SUN_RETICLE more as it
 * comes end on (lateral under 0.5), where it rings the centre.
 */
export function sunScale(inView: Vector3, reach: number): number {
  const reticle = 1 + (SUN_RETICLE - 1) * sunEndOn(inView)
  return ((CAMERA_DISTANCE - reach * inView.z) / CAMERA_DISTANCE) * reticle
}

/** How end on the sun is seen, 0 to 1: 1 dead end on, easing to 0 by a lateral of 0.5. */
export function sunEndOn(inView: Vector3): number {
  const t = Math.min(1, Math.hypot(inView.x, inView.y) / 0.5)
  return 1 - t * t * (3 - 2 * t)
}

/** How far from the centre, in the camera's normalised units (1 is the panel's edge), a point `reach` out along the axis lands. */
export function sunOnScreen(inView: Vector3, reach: number): number {
  return (reach * Math.hypot(inView.x, inView.y)) / ((CAMERA_DISTANCE - reach * inView.z) * HALF_FOV_TAN)
}

/** The layout the tests check the sun against: where the arrowheads end, the labels and the sun stand, and the corona's radii. */
export const SUN_LAYOUT = {
  cameraDistance: CAMERA_DISTANCE,
  halfFovTan: HALF_FOV_TAN,
  arrowTip: SUN_ARROW + CONE_HEIGHT / 2,
  label: SUN_ARROW + LABEL_OFFSET,
  at: SUN_AT,
  edge: SUN_EDGE,
  /** The bright band's outer radius: its edge nearest the label, which lies toward the centre. */
  coronaCoreOuter: SUN_CORONA[2],
  coronaCore: SUN_CORONA[1],
  coronaOuter: SUN_CORONA[3],
} as const

/** One part's opacity (0 disc, 1 corona) at a nearness from sunNearness. */
const sunOpacity = (part: 0 | 1, near: number): number => SUN_FAR[part] + (SUN_NEAR[part] - SUN_FAR[part]) * near

/** The sun's meshes, written to on the frames the compass draws. */
export interface SunParts {
  group: Group | null
  disc: MeshBasicMaterial | null
  ring: MeshBasicMaterial | null
}

/**
 * Stands the sun out along the Z arrow (sunReach), sizes it (sunScale),
 * turns it to face the compass camera and dims it by how far round the ball
 * it is. Turned away,
 * the corona draws through what is in front of it, so the sun is never lost
 * behind the centre; the disc stays depth tested, so the centre still reads
 * as in front of it. Returns the bearing.
 */
export function placeSun(parts: SunParts, sunDir: Vector3, pose: Quaternion): SunBearing {
  const seen = sunInView(sunDir, pose, SUN_SEEN)
  const near = sunNearness(seen)
  if (parts.group) {
    const reach = sunReach(seen)
    parts.group.position.copy(sunDir).multiplyScalar(reach)
    parts.group.quaternion.copy(pose)
    parts.group.scale.setScalar(sunScale(seen, reach))
  }
  // End on and on your side, the disc is nearest the eye and would cover the
  // centre dot and the Z arrowhead, so it fades out and leaves the ring.
  if (parts.disc) parts.disc.opacity = sunOpacity(0, near) * (seen.z > 0 ? 1 - sunEndOn(seen) : 1)
  if (parts.ring) { parts.ring.opacity = sunOpacity(1, near); parts.ring.depthTest = seen.z >= 0 }
  return sunBearing(seen)
}

/**
 * The corona as one flat ring whose glow fades in and out by vertex alpha
 * (SUN_CORONA): a bright core with a soft spread either side, the look the
 * scene's bloom gives the sun, drawn by one mesh with one opacity to dim.
 */
function coronaGeometry(): BufferGeometry {
  const SEGMENTS = 64
  const core = new Color(SUN_CORE)
  const glow = new Color(SUN_GLOW)
  const rings: Array<[number, Color, number]> = [
    [SUN_CORONA[0], glow, 0], [SUN_CORONA[1], core, 1], [SUN_CORONA[2], core, 1], [SUN_CORONA[3], glow, 0],
  ]
  const position: number[] = []
  const color: number[] = []
  for (const [r, c, a] of rings) {
    for (let i = 0; i < SEGMENTS; i++) {
      const t = (i / SEGMENTS) * Math.PI * 2
      position.push(Math.cos(t) * r, Math.sin(t) * r, 0)
      color.push(c.r, c.g, c.b, a)
    }
  }
  const index: number[] = []
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const a = k * SEGMENTS + i, b = k * SEGMENTS + ((i + 1) % SEGMENTS)
      const c = a + SEGMENTS, d = b + SEGMENTS
      index.push(a, c, b, b, c, d)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('color', new Float32BufferAttribute(color, 4))
  g.setIndex(index)
  return g
}

/** What the compass's last frame was drawn from. */
export interface Drawn {
  pose: [number, number, number, number]
  dirs: Dirs | null
  /** CSS pixels, which place the labels. */
  size: [number, number]
  /** The drawing buffer, which a resize clears. */
  buffer: [number, number]
  /** The labels are to be placed once more, from the camera as last drawn. */
  labelsDue: boolean
  /** Something else it shows changed (TERRAIN's dot moved a cell): draw once more. */
  again: boolean
}

/** Nothing drawn yet: the first frame is always drawn. */
export function nothingDrawn(): Drawn {
  return { pose: [NaN, NaN, NaN, NaN], dirs: null, size: [0, 0], buffer: [0, 0], labelsDue: false, again: false }
}

/**
 * What this pass of the loop does, `drawn` brought up to date: 'draw' a frame
 * and place the labels, when a frame from these inputs would differ from the
 * last one drawn; 'labels' alone, in the pass after a drawn frame; otherwise
 * nothing. `again` (the dot moved) draws once, whatever else held still.
 * The pose is compared exactly, so a frame is skipped only when it
 * would be the same frame. The directions are compared by identity: they are
 * rebuilt whenever the view's axes change, and the workshop's are constant.
 *
 * The labels are projected through the camera as three last drew it (it
 * brings the camera's matrices up to date in render), so a frame behind the
 * arrows. Drawn every frame, as it was, the next frame put them right; the
 * pass after a drawn frame does that now, so they land where they always did.
 */
export function compassStep(drawn: Drawn, pose: Quaternion, dirs: Dirs, width: number, height: number, bufferWidth: number, bufferHeight: number): 'draw' | 'labels' | null {
  const p = drawn.pose
  if (
    !drawn.again &&
    p[0] === pose.x && p[1] === pose.y && p[2] === pose.z && p[3] === pose.w &&
    drawn.dirs === dirs &&
    drawn.size[0] === width && drawn.size[1] === height &&
    drawn.buffer[0] === bufferWidth && drawn.buffer[1] === bufferHeight
  ) {
    if (!drawn.labelsDue) return null
    drawn.labelsDue = false
    return 'labels'
  }
  p[0] = pose.x; p[1] = pose.y; p[2] = pose.z; p[3] = pose.w
  drawn.again = false
  drawn.dirs = dirs
  drawn.size[0] = width; drawn.size[1] = height
  drawn.buffer[0] = bufferWidth; drawn.buffer[1] = bufferHeight
  drawn.labelsDue = true
  return 'draw'
}

/** Where the dot finds you: the walk's gibson while walking, your head otherwise (store/useTerrain.ts headNow, the field's own rule). */
const headOf = (s: { walking: boolean; cursor: Position; position: Position }): Position => (s.walking ? s.cursor : s.position)

export function CompassScene({ onLabelsUpdate, onSun, pose, given, sun, chunk = false }: { onLabelsUpdate: (labels: LabelPosition[]) => void; onSun: (bearing: SunBearing) => void; pose: Quaternion; given?: Dirs; sun: boolean; chunk?: boolean }): JSX.Element {
  const view = useCyberspace((s) => s.view)
  const axes = useMemo(() => useCyberspace.getState().axes(), [view])
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const gl = useThree((s) => s.gl)

  const dirs = useMemo<Dirs>(() => given ?? {
    x: localDir(axes, 'x'),
    y: localDir(axes, 'y'),
    z: localDir(axes, 'z'),
  }, [axes, given])

  const drawn = useRef(nothingDrawn())
  const sunParts = useRef<SunParts>({ group: null, disc: null, ring: null })
  const corona = useMemo(() => (sun ? coronaGeometry() : null), [sun])
  useEffect(() => () => corona?.dispose(), [corona])
  const arrowLength = sun ? SUN_ARROW : ARROW_LENGTH
  const arrowFrom = chunk ? CHUNK_HALF : 0
  const cube = useMemo(() => (chunk ? makeChunkCube() : null), [chunk])
  useEffect(() => () => cube?.dispose(), [cube])
  const dot = useRef<Mesh>(null)
  const here = useRef(nowhere())
  // Your cell, looked at on each store change and acted on only when it
  // changes: a new cell asks for one more frame, which places the dot.
  useEffect(() => {
    // The cube came or went: one frame more shows it, whatever else held still.
    drawn.current.again = true
    if (!chunk) return
    here.current = nowhere()
    const look = (s: Parameters<typeof headOf>[0]): void => {
      if (seeHere(here.current, headOf(s))) drawn.current.again = true
    }
    look(useCyberspace.getState())
    return useCyberspace.subscribe(look)
  }, [chunk])
  // A restored context starts blank: draw again.
  useEffect(() => {
    const canvas = gl.domElement
    const again = (): void => { drawn.current = nothingDrawn() }
    canvas.addEventListener('webglcontextrestored', again)
    return () => canvas.removeEventListener('webglcontextrestored', again)
  }, [gl])

  // Priority 1 takes the drawing from R3F, so a frame is drawn here or not at
  // all. The pose is read at the same point in the loop as before, so a turn
  // shows on the compass in the same frame as it did.
  useFrame(({ scene }) => {
    const canvas = gl.domElement
    const step = compassStep(drawn.current, pose, dirs, size.width, size.height, canvas.width, canvas.height)
    if (!step) return
    if (step === 'draw') {
      camera.quaternion.copy(pose)
      camera.position.copy(new Vector3(0, 0, CAMERA_DISTANCE).applyQuaternion(pose))
      if (sun) onSun(placeSun(sunParts.current, dirs.z, pose))
      if (cube) sizeOutline(cube.edges.material, size)
      const d = dot.current
      if (d) {
        d.visible = !Number.isNaN(here.current.cell[0])
        dotAt(here.current.cell, dirs, d.position)
      }
    }

    const labels: LabelPosition[] = (['x', 'y', 'z'] as const).map((axis) => {
      const world = dirs[axis].clone().multiplyScalar(arrowLength + LABEL_OFFSET)
      const projected = world.project(camera)
      const x = (projected.x * 0.5 + 0.5) * size.width
      const y = (-projected.y * 0.5 + 0.5) * size.height
      return { axis, screen: { x, y }, faint: chunk && overChunk(x, y, size.width, size.height) }
    })
    onLabelsUpdate(labels)
    if (step === 'draw') gl.render(scene, camera)
  }, 1)

  return (
    <group>
      <Arrow dir={dirs.x} color="#ff4444" length={arrowLength} from={arrowFrom} />
      <Arrow dir={dirs.y} color="#44ff44" length={arrowLength} from={arrowFrom} />
      <Arrow dir={dirs.z} color="#4488ff" length={arrowLength} from={arrowFrom} />
      {cube ? (
        // The chunk: a faint mint fill (both sides, so the far faces tint too)
        // and clear mint edges, neither writing depth, so the dot and the far
        // edges show through. The cube is the same from any quarter turn, so
        // it needs no turning of its own: the camera's pose turns it as it
        // turns the arrows. The dot draws last and over everything.
        <group name="compass-chunk">
          <mesh renderOrder={0}>
            <boxGeometry args={[CHUNK_HALF * 2, CHUNK_HALF * 2, CHUNK_HALF * 2]} />
            <meshBasicMaterial color={CHUNK_MINT} transparent opacity={CHUNK_FILL_OPACITY} depthWrite={false} side={DoubleSide} forceSinglePass toneMapped={false} />
          </mesh>
          <primitive object={cube.edges} />
          <mesh ref={dot} name="compass-here" renderOrder={5} visible={false}>
            <sphereGeometry args={[DOT_RADIUS, 16, 12]} />
            <meshBasicMaterial color={DOT_RED} depthTest={false} depthWrite={false} transparent toneMapped={false} />
          </mesh>
        </group>
      ) : (
        <mesh name="compass-centre">
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.2} />
        </mesh>
      )}
      {sun && corona && (
        // Placed, turned and dimmed on each drawn frame (placeSun). Unlit and
        // untone-mapped, so the violet is the one authored. Front faces only:
        // turned to the camera on every drawn frame, they are never seen from behind.
        <group ref={(g) => { sunParts.current.group = g }}>
          <mesh renderOrder={1}>
            <circleGeometry args={[SUN_DISC, 32]} />
            <meshBasicMaterial ref={(m) => { sunParts.current.disc = m }} color={SUN_DARK} transparent opacity={SUN_NEAR[0]} depthWrite={false} toneMapped={false} />
          </mesh>
          <mesh renderOrder={2} geometry={corona}>
            <meshBasicMaterial ref={(m) => { sunParts.current.ring = m }} vertexColors transparent opacity={SUN_NEAR[1]} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      )}
    </group>
  )
}

/**
 * By default the main camera's pose and the cyberspace axes. The workshop
 * passes the bench camera's pose and its own axis directions, and `bench`
 * takes the compass out of its fixed spot so the corner can hold it. `sun`
 * draws the black sun out past the Z arrow: on by default, which is every mode that
 * shows the cyberspace axes, and off on the bench, where Z is not +Z_cs.
 * `chunk` puts the chunk you are in at the centre, with your cell as a red
 * dot in it: TERRAIN only (App.tsx), never the bench.
 */
export function Compass3D({ onTap, pose = cameraPose, dirs, bench = false, hidden = false, sun = !bench, chunk = false }: { onTap?: () => void; pose?: Quaternion; dirs?: Dirs; bench?: boolean; hidden?: boolean; sun?: boolean; chunk?: boolean } = {}): JSX.Element {
  // The labels follow the arrows every frame the camera turns, so they are
  // moved by hand rather than through state: as state, every frame of an
  // orbit re-rendered this component and, through its Canvas, the whole
  // compass scene (arkinox, 2026-10-20: the laptop "still isn't great";
  // React commits counted during a drag). State changes once, when the first
  // positions arrive, which is when the labels first appear, as before. Only
  // these writes place the spans: React renders them with no position of its
  // own, so a render can never put back an older one.
  const placed = useRef<LabelPosition[]>([])
  const spans = useRef<Partial<Record<LabelPosition['axis'], HTMLSpanElement | null>>>({})
  const [shown, setShown] = useState(false)
  // Where the sun is, in words, for the button's label. State, but set only
  // when the word changes, which is a turn of 45 degrees or so: an orbit
  // neither re-renders the compass every frame nor chatters at a screen reader.
  const sunSaid = useRef<SunBearing | null>(null)
  const [sunWord, setSunWord] = useState<SunBearing | null>(null)
  const handleSun = useCallback((bearing: SunBearing): void => {
    if (sunSaid.current === bearing) return
    sunSaid.current = bearing
    setSunWord(bearing)
  }, [])
  const viewLabel = sun && sunWord ? `View controls. ${SUN_WORDS[sunWord]}.` : 'View controls'

  /** Puts one label where the arrows last were, if its span is there. */
  const place = useCallback((axis: LabelPosition['axis']): void => {
    const span = spans.current[axis]
    const at = placed.current.find((l) => l.axis === axis)
    if (!span || !at) return
    span.style.left = `${at.screen.x}px`
    span.style.top = `${at.screen.y}px`
    span.style.opacity = at.faint ? String(FAINT_LABEL) : ''
  }, [])
  // A span placed as it arrives: positions that came in between the render
  // and its arrival are not lost.
  const attach = useMemo(() => {
    const one = (axis: LabelPosition['axis']) => (span: HTMLSpanElement | null): void => {
      spans.current[axis] = span
      place(axis)
    }
    return { x: one('x'), y: one('y'), z: one('z') }
  }, [place])

  const handleLabelsUpdate = useCallback((newLabels: LabelPosition[]) => {
    const prev = placed.current
    if (
      prev.length === newLabels.length &&
      prev.every((p, i) =>
        Math.abs(p.screen.x - newLabels[i].screen.x) < 0.5 &&
        Math.abs(p.screen.y - newLabels[i].screen.y) < 0.5 &&
        !p.faint === !newLabels[i].faint
      )
    ) {
      return
    }
    placed.current = newLabels
    if (prev.length === 0) {
      setShown(true)
      return
    }
    for (const { axis } of newLabels) place(axis)
  }, [place])

  return (
    <div
      className={`compass-3d${onTap ? ' compass-3d--tappable' : ''}${bench ? ' compass-3d--bench' : ''}${hidden ? ' compass-3d--hidden' : ''}`}
      onPointerDown={onTap && !hidden ? (e) => { e.preventDefault(); e.stopPropagation(); onTap() } : undefined}
      role={onTap && !hidden ? 'button' : undefined}
      aria-label={onTap && !hidden ? viewLabel : undefined}
      aria-hidden={hidden || undefined}
    >
      <Canvas
        frameloop={hidden ? 'never' : 'always'}
        camera={{ position: [0, 0, CAMERA_DISTANCE], fov: 40 }}
        gl={{ antialias: true, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <ambientLight intensity={0.6} />
        <pointLight position={[5, 5, 5]} intensity={0.8} />
        <CompassScene onLabelsUpdate={handleLabelsUpdate} onSun={handleSun} pose={pose} given={dirs} sun={sun} chunk={chunk && !bench} />
      </Canvas>
      {shown && AXES.map((axis) => (
        <span key={axis} ref={attach[axis]} className={`compass-label compass-label--${axis}`}>
          {axis.toUpperCase()}
        </span>
      ))}
    </div>
  )
}
