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
 * In TERRAIN the compass is your chunk (arkinox, 2026-11-29: "could the 3D
 * compass in terrain mode have a green cube in the center ... inside the cube
 * you see a small red dot indicating where you are in relation to the cube's
 * volume"; then "the new green cube is good but too small to be useful. maybe
 * we should make the box much bigger, ditch the arrows, put the letters
 * directly on their respective faces, and make the black sun get bigger if it
 * would go out of frame on the left or right of the box"). The cube is the
 * chunk you are in (an aligned h5, 32 cubed: lib/terrain/coords.ts), in
 * TERRAIN's mint, laid along the cyberspace axes, so it turns with the view. It fills most of the panel, which is
 * larger in TERRAIN (styles.css). It is drawn as its mint edges alone, no
 * fill (arkinox, 2026-11-29: "The faces should not be green. Just keep the
 * green box outline"). There are no arrows: each axis label, the same X, Y
 * and Z as every other mode's, sits at the centre of its + face ("keep the
 * letters it had before centered in their faces"), always upright and at
 * full strength, as before, near face or far. The red dot is your
 * head's cell in that chunk (0 to 31 on each axis), small, dark-rimmed and
 * inside the cube (the edges in front of it cross it), moved only when the
 * cell changes. The sun keeps
 * its bearing, out past the cube along +Z; where that would put it off the
 * panel, it rests on the panel's edge instead, and off the left or right it
 * grows the further out it would be (sunFrame), so its side still reads.
 * Every other mode keeps the arrows, the labels and the white centre dot.
 *
 * Inside a gravity well's pull the compass becomes the well (scene/compassWell.ts; owner, 2026-12-27: "changes
 * entirely"), the plain compass and TERRAIN's cube alike: a dark gray ball at the centre, its six faces tinted by the
 * axis each lies on, your red dot on it where you stand, the arrows (on the plain compass), the letters and the sun
 * where they always are. The cube's edges and its dot fade out as the ball grows, and come back as it goes.
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackSide, BufferGeometry, Color, Float32BufferAttribute, Quaternion, ShaderMaterial, Vector3, type Group, type Mesh, type MeshBasicMaterial, type MeshPhongMaterial } from 'three'
import { useCyberspace, ownStand } from '../store/useCyberspace'
import { cameraPose } from '../lib/cameraPose'
import type { AxisName, Position, ViewAxes } from '../lib/space'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { outlineMaterial, sizeOutline } from './hiddenParts'
import { N } from '../lib/terrain/coords'
import { compassDpr } from './renderBudget'
import { BALLS_MAX, wellChunk, flowFrameDue, noCompassGravity, readCompassGravity, type CompassGravity } from './compassGravity'
import { WELL_DOT_R, WELL_DOT_RIM, WELL_GLOBE_FRAGMENT, WELL_GLOBE_R, WELL_GLOBE_R_CHUNK, WELL_GLOBE_VERTEX, noWellGlobe, stepWellGlobe, wellCompassOn, wellDotAt, wellSeedOf } from './compassWell'
import { useWellPull } from '../store/wellPull'
import { wellField } from '../store/wellHold'

export interface LabelPosition {
  axis: 'x' | 'y' | 'z'
  screen: { x: number; y: number }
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
 * half side. A corner swung square to the view lands about 0.9 of the way to
 * the panel's edge, so the cube fills most of the panel from any side and
 * never leaves it.
 */
const CHUNK_HALF = 0.9
/** TERRAIN's mint (styles.css --terrain-mode). */
const CHUNK_MINT = '#7cffc4'
const CHUNK_EDGE_PX = 1.5
const CHUNK_EDGE_OPACITY = 0.95
/**
 * The red dot: your cell in the chunk, inside the cube (arkinox, 2026-11-29:
 * "why is the red dot on top of the green box line? is it just overpowering
 * it?"). Smaller than it was, with a thin dark rim (DOT_RIM, its outer
 * radius), and depth tested against the edges, which write depth: an edge in
 * front of it crosses over it, one behind it passes behind.
 */
const DOT_RADIUS = CHUNK_HALF * 0.13
const DOT_RIM = DOT_RADIUS * 1.3
const DOT_RED = '#ff2d3c'
const DOT_RIM_DARK = '#02060a'
/**
 * How far from the centre the dot's centre goes along an axis: the corner
 * cells put it in the cube's corners, its rim just touching the faces from inside.
 */
const DOT_SPAN = CHUNK_HALF - DOT_RIM

/** The axis colours, the arrows' and the labels' (styles.css .compass-label--x/y/z). */
const AXIS_COLOR = { x: '#ff4444', y: '#44ff44', z: '#4488ff' } as const
/** Local-frame direction that a cyberspace axis currently points along. */
export function localDir(axes: ViewAxes, axis: AxisName): Vector3 {
  const screen = [axes.right, axes.up, axes.out]
  const v = new Vector3()
  const comp: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z']
  for (let i = 0; i < 3; i++) if (screen[i].axis === axis) v[comp[i]] = screen[i].dir
  return v
}

const UP = new Vector3(0, 1, 0)

/** One arrow along `dir`: its shaft from the centre out to `length`, its head centred at `length`. */
function Arrow({ dir, color, length }: { dir: Vector3; color: string; length: number }): JSX.Element {
  const q = useMemo(
    () => new Quaternion().setFromUnitVectors(UP, dir.clone().normalize()),
    [dir],
  )
  return (
    <group quaternion={q} name={`compass-arrow-${color}`}>
      <mesh name="compass-shaft" position={[0, length / 2, 0]}>
        <cylinderGeometry args={[ARROW_THICKNESS, ARROW_THICKNESS, length, 8]} />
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
  /** 0 to 31 on x, y and z: the offset of your cell from the chunk's low corner (a little past either end at a well whose chunk is shown and is not yours, compassGravity.ts wellChunk). NaN before the first look. */
  cell: [number, number, number]
  /** Where you are in that cell while a well holds you, gibsons from its middle (scene/compassGravity.ts point). */
  off: [number, number, number]
  /** The low corner of the chunk shown. */
  low: Position | null
  /** The position last looked at: the same one again is no change, read with no work at all. */
  seen: Position | null
}

export function nowhere(): Here {
  return { cell: [NaN, NaN, NaN], off: [0, 0, 0], low: null, seen: null }
}

/**
 * Brings `here` up to the cell `p` is in, within its chunk (an aligned h5,
 * so the low five bits of each axis), and says whether that cell changed.
 * The store hands out a new position only when you move, so the same one
 * again returns at once, allocating nothing; a move works out the three
 * offsets once. `chunkAt`: the low corner of the chunk to show for `p`,
 * given the one shown now, or null for the one you are in
 * (compassGravity.ts wellChunk: at a well, that well's).
 */
export function seeHere(here: Here, p: Position, chunkAt: ((p: Position, was: Position | null) => Position | null) | null = null): boolean {
  if (p === here.seen) return false
  here.seen = p
  return lookAgain(here, p, chunkAt === null ? null : chunkAt(p, here.low))
}

/** seeHere for a position not seen before: the work a move does. */
function lookAgain(here: Here, p: Position, low: Position | null): boolean {
  let x = Number(p.x & 31n), y = Number(p.y & 31n), z = Number(p.z & 31n)
  if (low) {
    x = Number(p.x - low.x); y = Number(p.y - low.y); z = Number(p.z - low.z)
    here.low = low
  } else {
    const was = here.low
    if (!was || was.x !== p.x - BigInt(x) || was.y !== p.y - BigInt(y) || was.z !== p.z - BigInt(z)) here.low = { x: p.x - BigInt(x), y: p.y - BigInt(y), z: p.z - BigInt(z) }
  }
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
  // Written to depth, so the dot (drawn after, depth tested) passes behind an edge in front of it.
  material.depthWrite = true
  const edges = new LineSegments2(geometry, material)
  edges.name = 'compass-chunk-edges'
  edges.frustumCulled = false
  edges.renderOrder = 1
  return { edges, dispose: () => { geometry.dispose(); material.dispose() } }
}

/** The layout the tests check the chunk cube against. */
export const CHUNK_LAYOUT = { half: CHUNK_HALF, dotRadius: DOT_RIM, dotSpan: DOT_SPAN } as const

/**
 * Where an axis label goes, in the compass's frame, written to `out`: out
 * past its arrow in every other mode, at its + face's centre in TERRAIN.
 */
export function labelAt(dir: Vector3, chunk: boolean, arrowLength: number, out: Vector3): Vector3 {
  return out.copy(dir).multiplyScalar(chunk ? CHUNK_HALF : arrowLength + LABEL_OFFSET)
}

const LABEL_AT = new Vector3()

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

/** The sun's distance off the view's line, in the camera's frame. Math.hypot boxes its arguments on every call (a heap allocation a drawn frame), so it is written out. */
const lateralOf = (v: Vector3): number => Math.sqrt(v.x * v.x + v.y * v.y)

/**
 * How far out along the Z arrow the sun stands, for a sun seen at `inView`
 * (sunInView): SUN_AT, or less where SUN_AT would put its centre more than
 * SUN_EDGE of the way to the panel's edge. A point L out along the axis
 * lands L * lateral / ((CAMERA_DISTANCE - L * z) * tan) from the centre in
 * the camera's normalised units, so the reach that lands exactly on SUN_EDGE
 * solves directly. End on (no lateral) it never reaches the edge.
 */
export function sunReach(inView: Vector3): number {
  const lateral = lateralOf(inView)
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
  const t = Math.min(1, lateralOf(inView) / 0.5)
  return 1 - t * t * (3 - 2 * t)
}

/** How far from the centre, in the camera's normalised units (1 is the panel's edge), a point `reach` out along the axis lands. */
export function sunOnScreen(inView: Vector3, reach: number): number {
  return (reach * lateralOf(inView)) / ((CAMERA_DISTANCE - reach * inView.z) * HALF_FOV_TAN)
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
 * TERRAIN's sun (arkinox, 2026-11-29: "make the black sun get bigger if it
 * would go out of frame on the left or right of the box so you can still
 * sense where it is even if you cant see the whole thing"). Its bearing is
 * the one placeSun gives it, +Z_cs, but it lies TERRAIN_SUN_AT out along
 * the axis, past the cube's corners, and is never pulled in toward the
 * centre: where that puts it off the panel it rests on the edge instead,
 * TERRAIN_SUN_EDGE of the way out. Off the left or the right it also grows,
 * by TERRAIN_SUN_GROW for each panel half-width it would have been past the
 * edge, up to TERRAIN_SUN_MAX; above and below it rests on the edge at its
 * own size. It is drawn TERRAIN_SUN_SIZE larger than the plain compass's,
 * to suit the larger cube, and keeps the plain compass's ring round the
 * centre when it is seen end on.
 */
const TERRAIN_SUN_AT = 2.4
const TERRAIN_SUN_EDGE = 0.84
const TERRAIN_SUN_GROW = 2.6
const TERRAIN_SUN_MAX = 2.4
const TERRAIN_SUN_SIZE = 1.3

/**
 * Where TERRAIN's sun lands on the panel: x and y from -1 to 1 (the panel's
 * edges, +y up), its depth from the camera, and how much it grows. A class,
 * its fields doubles from the start, so writing a new place into one stores
 * it where it is: an object literal of small integers had its fields boxed,
 * a heap number for every write on every drawn frame.
 */
export class SunFrame { x = NaN; y = NaN; depth = NaN; grow = NaN }

/**
 * Where TERRAIN's sun lands for a sun seen at `inView` (sunInView) on a panel
 * `aspect` wide for each unit tall, written to `out`: TERRAIN_SUN_AT out along
 * the axis, projected; then held on the panel's edge (TERRAIN_SUN_EDGE) where
 * it would land past it, growing with the distance past the left or right
 * edge, capped. Continuous: at the edge the held place and the size are the
 * free ones. No allocation.
 */
export function sunFrame(inView: Vector3, aspect: number, out: SunFrame): SunFrame {
  const depth = CAMERA_DISTANCE - TERRAIN_SUN_AT * inView.z
  const x = (TERRAIN_SUN_AT * inView.x) / (depth * HALF_FOV_TAN * aspect)
  const y = (TERRAIN_SUN_AT * inView.y) / (depth * HALF_FOV_TAN)
  const past = Math.abs(x) - TERRAIN_SUN_EDGE
  out.x = Math.max(-TERRAIN_SUN_EDGE, Math.min(TERRAIN_SUN_EDGE, x))
  out.y = Math.max(-TERRAIN_SUN_EDGE, Math.min(TERRAIN_SUN_EDGE, y))
  out.depth = depth
  out.grow = past > 0 ? Math.min(TERRAIN_SUN_MAX, 1 + TERRAIN_SUN_GROW * past) : 1
  return out
}

/** The layout the tests check TERRAIN's sun against. */
export const TERRAIN_SUN = { at: TERRAIN_SUN_AT, edge: TERRAIN_SUN_EDGE, grow: TERRAIN_SUN_GROW, max: TERRAIN_SUN_MAX, size: TERRAIN_SUN_SIZE } as const

const FRAME = new SunFrame()

/**
 * placeSun for TERRAIN: the same bearing, dimming and ring round the centre,
 * but placed where sunFrame lands it (at its own depth, so the size on screen
 * holds as it swings) and grown as sunFrame says. Returns the bearing.
 */
export function placeTerrainSun(parts: SunParts, sunDir: Vector3, pose: Quaternion, aspect: number): SunBearing {
  const seen = sunInView(sunDir, pose, SUN_SEEN)
  // sunNearness, sunEndOn and sunOpacity written out, the same formulas: a helper the optimiser leaves out of line
  // boxes the fraction it returns, a heap allocation on every drawn frame (seen on a loaded machine).
  const t = Math.min(1, Math.max(0, (seen.z + 0.25) / 0.5))
  const near = t * t * (3 - 2 * t)
  const u = Math.min(1, Math.sqrt(seen.x * seen.x + seen.y * seen.y) / 0.5)
  const endOn = 1 - u * u * (3 - 2 * u)
  if (parts.group) {
    const f = sunFrame(seen, aspect, FRAME)
    // The point at panel (x, y), `depth` in front of the camera, which sits CAMERA_DISTANCE out along the view.
    parts.group.position.set(f.x * f.depth * HALF_FOV_TAN * aspect, f.y * f.depth * HALF_FOV_TAN, CAMERA_DISTANCE - f.depth).applyQuaternion(pose)
    parts.group.quaternion.copy(pose)
    parts.group.scale.setScalar((f.depth / CAMERA_DISTANCE) * (1 + (SUN_RETICLE - 1) * endOn) * f.grow * TERRAIN_SUN_SIZE)
  }
  if (parts.disc) parts.disc.opacity = (SUN_FAR[0] + (SUN_NEAR[0] - SUN_FAR[0]) * near) * (seen.z > 0 ? 1 - endOn : 1)
  if (parts.ring) { parts.ring.opacity = SUN_FAR[1] + (SUN_NEAR[1] - SUN_FAR[1]) * near; parts.ring.depthTest = seen.z >= 0 }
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

/**
 * Gravity in the compass (scene/compassGravity.ts; owner, 2026-12-18): a few faint dashes drifting through it the way
 * gravity pulls you, and a silver ball for each well whose field reaches you (the nearest BALLS_MAX), where that well is
 * (ballPlace: as the arrows turn, and in TERRAIN's cube as the red dot is placed). No text: the dashes are a
 * pale blue-white at most FLOW_ALPHA, easing in and out along their path. While they show the compass draws at most
 * FLOW_FPS (compassGravity.ts) frames a second (it otherwise draws only on a change), and not at all for them when gravity is off, the page
 * is hidden or the compass is off screen (flowFrameDue): the dashes then rest where they were.
 */
const FLOW_DASHES = 6
const FLOW_ALPHA = 0.5
/** How fast the dashes drift, in compass units a second, and how long a dash is. */
const FLOW_SPEED = 0.55
const FLOW_DASH = 0.2
const FLOW_COLOR = '#cfe0ff'
/** The path's half length and the dashes' distance off the axis, plain compass and TERRAIN's cube. */
const FLOW_HALF = { plain: 1.0, chunk: 0.8 } as const
const FLOW_SPREAD = { plain: 0.32, chunk: 0.42 } as const
/**
 * The silver balls (owner, 2026-12-18: "it needs to be brighter"): bright silver-white, lit from within (emissive) so
 * they read on the dark panel, with the compass light's highlight on top; radius, how far out toward its well a ball
 * stands round the centre on the plain compass, and how its strength (0 to 1) sets its glow and a little of its size.
 */
const BALL_RADIUS = { plain: 0.1, chunk: 0.1 } as const
const BALL_AT = 0.78
const BALL_SILVER = '#f2f5f9'
const BALL_GLOW = '#9aa3b0'
const BALL_GLOW_RANGE = [0.45, 1.15] as const
const BALL_SIZE_RANGE = [0.8, 1.1] as const

/** Each dash's place round the axis (angle, share of the spread) and along its path (a share of one trip), fixed. */
const DASH_SEEDS: ReadonlyArray<readonly [number, number, number]> = Array.from({ length: FLOW_DASHES }, (_, i) => [
  (i / FLOW_DASHES) * Math.PI * 2 + (i % 2) * 0.4, 0.45 + 0.55 * (((i * 7) % FLOW_DASHES) / FLOW_DASHES), (i * 0.37) % 1,
] as const)

const FLOW_DIR = new Vector3()
const FLOW_P = new Vector3()
const FLOW_Q = new Vector3()
const FLOW_TURN = new Quaternion()
const BALL_CLEAR = 3
const BALL_CELL = [0, 0, 0]
const DOT_CELL = [0, 0, 0]

/**
 * Where ball `k` goes in the compass's frame, written to `out`: on the plain compass, out from the centre (you) toward
 * its well (compassLocal, as the arrows turn); in TERRAIN's chunk cube, at the well's own place in your chunk, as the
 * red dot is at yours (dotAt: `here` your cell, you `point` from its middle, the well's centre `ballAt`), pulled in along
 * the line from you to the cube's faces when the well is outside the chunk, but never nearer you than BALL_CLEAR cells
 * (or the well itself): at a face you stand at, it would lie on your dot. Nothing allocated.
 */
export function ballPlace(g: CompassGravity, k: number, dirs: Dirs, chunk: boolean, here: readonly number[], out: Vector3): Vector3 {
  if (!chunk || Number.isNaN(here[0])) {
    return compassLocal(dirs, g.ballDir, out, 3 * k).multiplyScalar(BALL_AT)
  }
  let t = 1
  let far = 0
  for (let c = 0; c < 3; c++) {
    const from = here[c] + g.point[c]
    const r = g.ballAt[3 * k + c] - g.point[c]
    far += r * r
    const to = from + r
    if (to > N - 1 && r > 0) t = Math.min(t, Math.max(0, N - 1 - from) / r)
    else if (to < 0 && r < 0) t = Math.min(t, Math.max(0, from) / -r)
  }
  if (t < 1) t = Math.max(t, Math.min(1, BALL_CLEAR / Math.sqrt(far)))
  for (let c = 0; c < 3; c++) {
    const from = here[c] + g.point[c]
    BALL_CELL[c] = from + (g.ballAt[3 * k + c] - g.point[c]) * t
  }
  return dotAt(BALL_CELL, dirs, out)
}
/**
 * A cyberspace direction (x, y, z components, from `v[at]` on) in the compass's own frame, as the arrows are turned:
 * written to `out`.
 */
export function compassLocal(dirs: Dirs, v: ArrayLike<number>, out: Vector3, at = 0): Vector3 {
  return out.set(0, 0, 0).addScaledVector(dirs.x, v[at]).addScaledVector(dirs.y, v[at + 1]).addScaledVector(dirs.z, v[at + 2]).normalize()
}

/** The well compass's ball (scene/compassWell.ts), its material made once per compass. */
function makeWellGlobe(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: WELL_GLOBE_VERTEX,
    fragmentShader: WELL_GLOBE_FRAGMENT,
    uniforms: { uX: { value: new Vector3(1, 0, 0) }, uY: { value: new Vector3(0, 1, 0) }, uZ: { value: new Vector3(0, 0, 1) }, uWild: { value: 0 }, uSeed: { value: 0 }, uFade: { value: 0 } },
    transparent: true,
    toneMapped: false,
  })
}

const WELL_SEEN = new Vector3()
const WELL_INVERSE = new Quaternion()
/** Your dot's opacity: facing you, and turned away behind the ball (drawn through it, dimmer). */
const WELL_DOT_NEAR = 1
const WELL_DOT_FAR = 0.4
/** A field slot's well: its key, and whether it is wild. */
const WELL_KINDS = { keyOf: (slot: number): string => wellField.keyOf(slot), wild: (slot: number): boolean => wellField.isMoving(slot) }

/** The flow and the ball (see above), and the well compass: read and moved on the compass's own frames, before it draws. */
function GravityFlow({ dirs, chunk, drawn, here, pose, centre, wellShare }: { dirs: Dirs; chunk: boolean; drawn: { current: Drawn }; here: { current: Here }; pose: Quaternion; centre: { current: Mesh | null }; wellShare: { current: number } }): JSX.Element {
  const kind = chunk ? 'chunk' : 'plain'
  const globeR = chunk ? WELL_GLOBE_R_CHUNK : WELL_GLOBE_R
  const state = useMemo(noCompassGravity, [])
  const dashes = useRef<Array<Mesh | null>>([])
  const balls = useRef<Array<Mesh | null>>([])
  const group = useRef<Group>(null)
  const last = useRef({ at: -Infinity, flow: false, balls: 0, frameAt: -Infinity })
  // The well compass: the ball, your dot on it and its rim, and what they show.
  const globe = useMemo(noWellGlobe, [])
  const globeMaterial = useMemo(makeWellGlobe, [])
  useEffect(() => () => globeMaterial.dispose(), [globeMaterial])
  const globeGroup = useRef<Group>(null)
  const globeBall = useRef<Mesh>(null)
  const globeDot = useRef<Mesh>(null)
  const globeKey = useRef<string | null>(null)
  // Whether the compass's canvas is on screen, kept by the browser (IntersectionObserver), never measured in a frame.
  const gl = useThree((s) => s.gl)
  const seen = useRef(true)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => { for (const e of entries) seen.current = e.isIntersecting })
    io.observe(gl.domElement)
    return () => io.disconnect()
  }, [gl])
  useFrame(() => {
    const g = readCompassGravity(state)
    const was = last.current
    const now = performance.now()
    const dt = Number.isFinite(was.frameAt) ? Math.min(0.1, Math.max(0, (now - was.frameAt) / 1000)) : 0
    was.frameAt = now
    // The well compass: eased in and out with the pull.
    if (stepWellGlobe(globe, wellCompassOn(useWellPull.getState(), g.flow), g, dt, WELL_KINDS)) drawn.current.again = true
    const m = globe.shown
    wellShare.current = m
    const plainShare = 1 - m
    if (globeGroup.current && globeGroup.current.visible !== m > 0) globeGroup.current.visible = m > 0
    if (centre.current) {
      const on = plainShare > 0.001
      if (centre.current.visible !== on) centre.current.visible = on
      centre.current.scale.setScalar(Math.max(0.001, plainShare))
    }
    if (m > 0) {
      const u = globeMaterial.uniforms
      u.uX.value.copy(dirs.x); u.uY.value.copy(dirs.y); u.uZ.value.copy(dirs.z)
      u.uFade.value = m
      u.uWild.value = globe.wild ? 1 : 0
      if (globe.key !== globeKey.current) {
        globeKey.current = globe.key
        u.uSeed.value = globe.key !== '' ? wellSeedOf(globe.key) : 0
      }
      globeBall.current?.scale.setScalar(Math.max(0.001, globeR * m))
      const d = globeDot.current
      if (d) {
        if (d.visible !== globe.has) d.visible = globe.has
        wellDotAt(dirs, globe.at, globeR * m, d.position)
        d.scale.setScalar(Math.max(0.001, m))
        // Turned away behind the ball: drawn through it, dimmer.
        WELL_INVERSE.copy(pose).invert()
        const z = WELL_SEEN.copy(d.position).applyQuaternion(WELL_INVERSE).z / Math.max(1e-6, globeR * m)
        const t = Math.min(1, Math.max(0, (z + 0.25) / 0.5))
        const near = t * t * (3 - 2 * t)
        ;(d.material as MeshBasicMaterial).opacity = WELL_DOT_FAR + (WELL_DOT_NEAR - WELL_DOT_FAR) * near
      }
    }
    // Shown or hidden: one frame more, at once.
    if (g.flow !== was.flow || g.balls !== was.balls) { was.flow = g.flow; was.balls = g.balls; drawn.current.again = true }
    const flowShown = g.flow && plainShare > 0
    if (group.current && group.current.visible !== flowShown) group.current.visible = flowShown
    // You and the wells, on every frame the compass may draw (a turn draws it between the flow's own frames), so a new cell
    // is never drawn with the place in the old one.
    const off = here.current.off
    for (let c = 0; c < 3; c++) off[c] = g.point[c]
    for (let k = 0; k < BALLS_MAX; k++) {
      const b = balls.current[k]
      if (!b) continue
      const on = k < g.balls
      if (b.visible !== on) b.visible = on
      if (!on) continue
      ballPlace(g, k, dirs, chunk, here.current.cell, b.position)
      const w = g.ballWeight[k]
      // The well compass's ball takes the silver balls' place: they shrink away as it grows.
      b.scale.setScalar(Math.max(0.001, (BALL_SIZE_RANGE[0] + (BALL_SIZE_RANGE[1] - BALL_SIZE_RANGE[0]) * w) * plainShare))
      ;(b.material as MeshPhongMaterial).emissiveIntensity = BALL_GLOW_RANGE[0] + (BALL_GLOW_RANGE[1] - BALL_GLOW_RANGE[0]) * w
    }
    if (!flowShown) return
    if (!flowFrameDue(now, was.at, typeof document !== 'undefined' && document.hidden, seen.current)) return
    was.at = now
    drawn.current.again = true
    const L = compassLocal(dirs, g.dir, FLOW_DIR)
    // Two ways square to the flow, for the dashes' places round it.
    FLOW_P.set(Math.abs(L.y) < 0.9 ? 0 : 1, Math.abs(L.y) < 0.9 ? 1 : 0, 0).cross(L).normalize()
    FLOW_Q.copy(L).cross(FLOW_P)
    FLOW_TURN.setFromUnitVectors(UP, L)
    const half = FLOW_HALF[kind]
    const trip = (now / 1000) * FLOW_SPEED / (2 * half)
    for (let i = 0; i < FLOW_DASHES; i++) {
      const m = dashes.current[i]
      if (!m) continue
      const [angle, share, phase] = DASH_SEEDS[i]
      const t = (trip + phase) % 1
      const r = FLOW_SPREAD[kind] * share
      m.position.copy(L).multiplyScalar(-half + 2 * half * t)
        .addScaledVector(FLOW_P, Math.cos(angle) * r).addScaledVector(FLOW_Q, Math.sin(angle) * r)
      m.quaternion.copy(FLOW_TURN)
      ;(m.material as MeshBasicMaterial).opacity = FLOW_ALPHA * Math.sin(Math.PI * t) * plainShare
    }
  })
  const flow = (
    <group ref={group} name="compass-gravity" visible={false}>
      {DASH_SEEDS.map((_, i) => (
        <mesh key={i} ref={(m) => { dashes.current[i] = m }} name="compass-flow" renderOrder={3}>
          <cylinderGeometry args={[0.016, 0.016, FLOW_DASH, 6]} />
          <meshBasicMaterial color={FLOW_COLOR} transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      {Array.from({ length: BALLS_MAX }, (_, k) => (
        <mesh key={k} ref={(m) => { balls.current[k] = m }} name="compass-well" visible={false} renderOrder={6}>
          <sphereGeometry args={[BALL_RADIUS[kind], 20, 14]} />
          <meshPhongMaterial color={BALL_SILVER} specular="#ffffff" shininess={90} emissive={BALL_GLOW} emissiveIntensity={1} />
        </mesh>
      ))}
    </group>
  )
  const well = (
    // The well compass (scene/compassWell.ts): the ball, written to depth so the arrows' shafts go into it and their
    // heads stand out; your dot drawn over it (dimmer from behind), with TERRAIN's dark rim.
    <group ref={globeGroup} name="compass-well-globe" visible={false}>
      <mesh ref={globeBall} name="compass-well-ball" material={globeMaterial} scale={0.001}>
        <sphereGeometry args={[1, 48, 32]} />
      </mesh>
      <mesh ref={globeDot} name="compass-well-here" renderOrder={8} visible={false}>
        <sphereGeometry args={[WELL_DOT_R, 16, 12]} />
        <meshBasicMaterial color={DOT_RED} depthTest={false} depthWrite={false} transparent toneMapped={false} />
        <mesh name="compass-well-here-rim" renderOrder={7}>
          <sphereGeometry args={[WELL_DOT_RIM, 16, 12]} />
          <meshBasicMaterial color={DOT_RIM_DARK} side={BackSide} depthTest={false} depthWrite={false} transparent opacity={0.85} toneMapped={false} />
        </mesh>
      </mesh>
    </group>
  )
  return <>{flow}{well}</>
}

/** Where the dot finds you: the walk's gibson while walking, your head otherwise (store/useTerrain.ts headNow, the field's own rule). */
const headOf = (s: Parameters<typeof ownStand>[0]): Position => ownStand(s)

export function CompassScene({ onLabelsUpdate, onSun, pose, given, sun, chunk = false, gravity = false }: { onLabelsUpdate: (labels: LabelPosition[], width: number, height: number) => void; onSun: (bearing: SunBearing) => void; pose: Quaternion; given?: Dirs; sun: boolean; chunk?: boolean; gravity?: boolean }): JSX.Element {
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
  const cube = useMemo(() => (chunk ? makeChunkCube() : null), [chunk])
  useEffect(() => () => cube?.dispose(), [cube])
  // The labels' places, written over on each drawn frame and handed up: made once.
  const labels = useRef<LabelPosition[]>(AXES.map((axis) => ({ axis, screen: { x: 0, y: 0 } })))
  const dot = useRef<Mesh>(null)
  const centre = useRef<Mesh>(null)
  // How far the well compass has taken over (scene/compassWell.ts), 0 to 1: the cube and its dot fade by it.
  const wellShare = useRef(0)
  const here = useRef(nowhere())
  // Your cell, looked at on each store change and acted on only when it
  // changes: a new cell asks for one more frame, which places the dot.
  useEffect(() => {
    // The cube came or went: one frame more shows it, whatever else held still.
    drawn.current.again = true
    if (!chunk) return
    here.current = nowhere()
    const look = (s: Parameters<typeof headOf>[0]): void => {
      if (seeHere(here.current, headOf(s), wellChunk)) drawn.current.again = true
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
      camera.position.set(0, 0, CAMERA_DISTANCE).applyQuaternion(pose)
      if (sun) onSun(chunk ? placeTerrainSun(sunParts.current, dirs.z, pose, (size.width || 1) / (size.height || 1)) : placeSun(sunParts.current, dirs.z, pose))
      const plainShare = 1 - wellShare.current
      if (cube) {
        sizeOutline(cube.edges.material, size)
        cube.edges.visible = plainShare > 0.001
        cube.edges.material.opacity = CHUNK_EDGE_OPACITY * plainShare
      }
      const d = dot.current
      if (d) {
        d.visible = !Number.isNaN(here.current.cell[0]) && plainShare > 0.001
        d.scale.setScalar(Math.max(0.001, plainShare))
        const { cell, off } = here.current
        for (let c = 0; c < 3; c++) DOT_CELL[c] = cell[c] + off[c]
        dotAt(DOT_CELL, dirs, d.position)
      }
    }

    for (const l of labels.current) {
      const projected = labelAt(dirs[l.axis], chunk, arrowLength, LABEL_AT).project(camera)
      l.screen.x = (projected.x * 0.5 + 0.5) * size.width
      l.screen.y = (-projected.y * 0.5 + 0.5) * size.height
    }
    onLabelsUpdate(labels.current, size.width, size.height)
    if (step === 'draw') gl.render(scene, camera)
  }, 1)

  return (
    <group>
      {/* Gravity's flow and the well's silver ball (scene/compassGravity.ts): the main view's compass only, never the bench. */}
      {gravity && <GravityFlow dirs={dirs} chunk={chunk} drawn={drawn} here={here} pose={pose} centre={centre} wellShare={wellShare} />}
      {!chunk && (
        <>
          <Arrow dir={dirs.x} color={AXIS_COLOR.x} length={arrowLength} />
          <Arrow dir={dirs.y} color={AXIS_COLOR.y} length={arrowLength} />
          <Arrow dir={dirs.z} color={AXIS_COLOR.z} length={arrowLength} />
        </>
      )}
      {cube ? (
        // The chunk: its mint edges alone, no fill, writing depth. The cube
        // is the same from any quarter turn, so it needs no turning of its
        // own: the camera's pose turns it. The dot draws after the edges,
        // depth tested, so it reads as inside: crossed by the edges in front
        // of it, over the ones behind. Its rim is a larger dark ball seen from
        // inside (its back faces), round the red.
        <group name="compass-chunk">
          <primitive object={cube.edges} />
          <mesh ref={dot} name="compass-here" renderOrder={5} visible={false}>
            <sphereGeometry args={[DOT_RADIUS, 16, 12]} />
            <meshBasicMaterial color={DOT_RED} depthWrite={false} transparent toneMapped={false} />
            <mesh name="compass-here-rim" renderOrder={4}>
              <sphereGeometry args={[DOT_RIM, 16, 12]} />
              <meshBasicMaterial color={DOT_RIM_DARK} side={BackSide} depthWrite={false} transparent opacity={0.85} toneMapped={false} />
            </mesh>
          </mesh>
        </group>
      ) : (
        <mesh ref={centre} name="compass-centre">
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
  // TERRAIN's chunk compass: never on the bench, which is a shard's own frame and has no chunk.
  const terrain = chunk && !bench
  const viewLabel = sun && sunWord ? `View controls. ${SUN_WORDS[sunWord]}.` : 'View controls'

  // The size the labels' places were measured in (the canvas as R3F last measured it, CSS pixels).
  const drawnAt = useRef({ width: 0, height: 0 })
  /**
   * Puts one label where the arrows last were, if its span is there: as a share of the compass's box, so while the box
   * eases to another size (a top chip opening shrinks MAIN's compass, styles.css) and the canvas stretches with it
   * before R3F measures it again, the label moves with the drawing instead of standing where the old size put it.
   */
  const place = useCallback((axis: LabelPosition['axis']): void => {
    const span = spans.current[axis]
    const at = placed.current.find((l) => l.axis === axis)
    if (!span || !at) return
    const { width, height } = drawnAt.current
    span.style.left = width > 0 ? `${(at.screen.x / width) * 100}%` : `${at.screen.x}px`
    span.style.top = height > 0 ? `${(at.screen.y / height) * 100}%` : `${at.screen.y}px`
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

  // The scene hands the same three places over on each drawn frame, written
  // over in place; they are copied here, in place too, so a turn allocates
  // nothing, and a span moves only when its label moved half a pixel or more.
  const handleLabelsUpdate = useCallback((newLabels: LabelPosition[], width: number, height: number) => {
    const prev = placed.current
    const resized = drawnAt.current.width !== width || drawnAt.current.height !== height
    drawnAt.current = { width, height }
    if (prev.length === 0) {
      placed.current = newLabels.map((l) => ({ axis: l.axis, screen: { x: l.screen.x, y: l.screen.y } }))
      setShown(true)
      return
    }
    for (let i = 0; i < newLabels.length; i++) {
      const p = prev[i], n = newLabels[i]
      if (!resized && Math.abs(p.screen.x - n.screen.x) < 0.5 && Math.abs(p.screen.y - n.screen.y) < 0.5) continue
      p.screen.x = n.screen.x; p.screen.y = n.screen.y
      place(p.axis)
    }
  }, [place])

  return (
    <div
      className={`compass-3d${onTap ? ' compass-3d--tappable' : ''}${bench ? ' compass-3d--bench' : ''}${terrain ? ' compass-3d--terrain' : ''}${hidden ? ' compass-3d--hidden' : ''}`}
      onPointerDown={onTap && !hidden ? (e) => { e.preventDefault(); e.stopPropagation(); onTap() } : undefined}
      role={onTap && !hidden ? 'button' : undefined}
      aria-label={onTap && !hidden ? viewLabel : undefined}
      aria-hidden={hidden || undefined}
    >
      {/* The HUD plate behind the compass (styles.css .hudplate), its own element so the chamfer never clips the axes' labels. */}
      {onTap && !bench && <span className="compass-3d__plate hudplate chamfered" aria-hidden="true" />}
      <Canvas
        frameloop={hidden ? 'never' : 'always'}
        // A 128 px plate: a phone's at no more than 1.5, not its own 2 or more (renderBudget.ts compassDpr).
        dpr={compassDpr()}
        camera={{ position: [0, 0, CAMERA_DISTANCE], fov: 40 }}
        gl={{ antialias: true, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <ambientLight intensity={0.6} />
        <pointLight position={[5, 5, 5]} intensity={0.8} />
        <CompassScene onLabelsUpdate={handleLabelsUpdate} onSun={handleSun} pose={pose} given={dirs} sun={sun} chunk={terrain} gravity={!bench && !dirs} />
      </Canvas>
      {shown && AXES.map((axis) => (
        <span key={axis} ref={attach[axis]} className={`compass-label compass-label--${axis}`}>
          {axis.toUpperCase()}
        </span>
      ))}
    </div>
  )
}
