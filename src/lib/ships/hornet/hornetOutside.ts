/**
 * hornetOutside.ts - the Cyber Hornet seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx places and
 * leans it): the approved bike in its colour, built about the rider's eye, its heat sink fans opening with the speed
 * (shipFlight.fans), and its light trail laid on the ground behind it.
 *
 * | Part | What |
 * |---|---|
 * | the bike | body.ts, its glass hoops on the ground under you |
 * | the fans | folded under 32 g/s, open in full at 128 (lib/ships/ground/ride.ts fanOpen) |
 * | the trail | HORNET_TRAIL_G gibsons of light standing up off the surface from the rear hoop's contact, as tall as the wheel, in the world (kept in cyberspace's axes, so over an edge it bends round it), so it follows the line you rode: in the bike's colour, fading to nothing at its end, laid TRAIL_LIFT_G over the surface; it stays after you stop; a dark trail for the Singularity core |
 *
 * The model must have come (data.ts loadHornet): until then it is empty.
 */

import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, NormalBlending, Vector3, type CubeTexture, type Material, type Object3D, type Texture } from 'three'
import { cellDelta, type Position, type ViewAxes } from '../../space'
import { alignedOrigin, useCyberspace } from '../../../store/useCyberspace'
import { committedAnchor } from '../../renderFrame'
import { shipFlight } from '../flight'
import { hornetColourNow } from './colour'
import type { HornetColour } from './palette'
import { hornetLogo, hornetModule } from './data'
import { HORNET_EYE, HORNET_SCALE, HORNET_TRAIL_G } from './look'
import { wheelStepper } from './wheels'

/** How many points the trail keeps, and how far apart they are at least, gibsons. */
const TRAIL_POINTS = 160
const TRAIL_STEP = HORNET_TRAIL_G / (TRAIL_POINTS - 8)
/**
 * How far over the surface the trail is laid, gibsons, along the up it was laid on: never under a deck or a face it was
 * laid on, upside down too (the coordinator, 2026-12-30: the owner saw it only leaving a ramp, drawn under the deck).
 */
export const TRAIL_LIFT_G = 0.08

/**
 * The bike seen from outside is kept from the saddle with its body hidden (scene/ships/ShipOutside.tsx shown), so its
 * trail goes on being laid in first person and the way there and back never cuts it (owner, 2026-12-31). Joining the
 * last point laid to where the bike is now after a while unlaid drew one straight beam across the track at an angle
 * never ridden (owner, 2026-12-31: "my light trail veers off in this odd direction"), so it is cut after this many
 * seconds without a sample (the hull taken down some other way), or by `cut`. A slow frame never cuts it. What was laid
 * stays where it was ridden.
 */
export const TRAIL_GAP_S = 2

/**
 * Farther than this from the last point laid in one frame, gibsons, and the bike was put somewhere (a respawn, the course
 * placing it), never ridden there: cut, never joined. 128 g/s is about 6 a frame at 20 frames a second.
 */
export const TRAIL_JUMP_G = 24

export interface HornetTrail { mesh: Mesh; reset(): void; cut(): void; dispose(): void }

/**
 * Render space to the view's own axes and back (lib/space.ts renderDirection): render x, y, z are the view's right, up
 * and out, each a cyberspace axis one way or the other. Kept in cyberspace's axes, the trail stays on the faces it was
 * laid on when the view turns onto a new face: in render space it would turn with the view (slice 1's "yellow beam":
 * the trail laid along the top of a block stood straight up off the side the bike had gone over onto).
 */
const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const
export function renderToAxes(v: Vector3, axes: ViewAxes, out: Vector3): Vector3 {
  const r = [v.x, v.y, v.z], o = [0, 0, 0]
  const basis = [axes.right, axes.up, axes.out]
  for (let i = 0; i < 3; i++) o[AXIS_INDEX[basis[i].axis]] = basis[i].dir * r[i]
  return out.set(o[0], o[1], o[2])
}
export function axesToRender(v: Vector3, axes: ViewAxes, out: Vector3): Vector3 {
  const c = [v.x, v.y, v.z]
  const basis = [axes.right, axes.up, axes.out]
  return out.set(basis[0].dir * c[AXIS_INDEX[basis[0].axis]], basis[1].dir * c[AXIS_INDEX[basis[1].axis]], basis[2].dir * c[AXIS_INDEX[basis[2].axis]])
}

/**
 * The light trail: points where the rear hoop touched, each with the up it was laid on, kept in cyberspace's axes (the
 * view's `axes()`, renderToAxes) so a turn of the view onto another face leaves them on the faces they were laid on;
 * drawn in render space as an upright wall of light `tall` gibsons high up the surface's up from just over it, brightest
 * at its foot and its top edge, seen from both sides (owner, 2026-12-30: "I think the light trail shouldn't be flat on the
 * ground but be a vertical column left from the back tire"). `tail` says where the hoop touches now, the bike's up and its
 * nose (render space), and returns how many render units a gibson is (0: nothing to lay). The scene is drawn in a frame
 * placed on a render origin (`frameNow`, the scene's own: lib/renderFrame.ts) that moves as you go: when it moves, every
 * point laid moves the other way by exactly as much, so each stays where it was laid in the world whatever carries the
 * bike (the ground, the track's own ride, a jump). Before (slice 2) the frame's move was guessed from the speed along
 * the nose, and where the bike was carried some other way the trail was dragged with it: one beam from the bike to a
 * point left far behind (owner, 2026-12-30: "the light line changes its position when I change the position of my bike").
 */
export function buildHornetTrail(colour: HornetColour, tall: number, tail: (out: Vector3, up: Vector3, nose: Vector3) => number, axesNow: () => ViewAxes = () => useCyberspace.getState().axes(), frameNow: () => { origin: Position; scaleExp: number } = sceneFrame): HornetTrail {
  const dark = colour.chrome === true
  const pts: Vector3[] = [], ups: Vector3[] = []
  // Points that only carry a cut: unlit, so the stretch between two of them is never drawn.
  const off: boolean[] = []
  let lastLaid = -Infinity, away = false
  const pos = new Float32Array(TRAIL_POINTS * 3 * 3), col = new Float32Array(TRAIL_POINTS * 3 * 4)
  const idx: number[] = []
  for (let i = 0; i < TRAIL_POINTS - 1; i++) {
    const a = i * 3, b = a + 3
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
  }
  const g = new BufferGeometry()
  const pa = new BufferAttribute(pos, 3), ca = new BufferAttribute(col, 4)
  g.setAttribute('position', pa); g.setAttribute('color', ca); g.setIndex(idx); g.setDrawRange(0, 0)
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, blending: dark ? NormalBlending : AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
  const mesh = new Mesh(g, mat)
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.renderOrder = 2
  const c = (() => { const n = parseInt(colour.main.replace('#', ''), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] })()
  const now = new Vector3(), up = new Vector3(), nose = new Vector3(), d = new Vector3(), r = new Vector3(), ru = new Vector3()
  let unit = 1
  let frame = -1
  let at: { origin: Position; scaleExp: number } | null = null
  const sample = (renderFrame: number): void => {
    if (renderFrame === frame) return
    frame = renderFrame
    // Off the bike (got off, parked), nothing more is laid, and what was laid stays where it was in the world: stopping
    // never shrinks or hides it, only riding on fades its oldest end (owner, 2026-12-30: "the light trails should stay
    // after I stop. I want to see them").
    const u = tail(now, up, nose)
    const live = u > 0
    if (live) unit = u
    else if (!pts.length) return
    // Into the view's own axes, where the points are kept.
    const axes = axesNow()
    if (live) { renderToAxes(now, axes, now); renderToAxes(up, axes, up); renderToAxes(nose, axes, nose) }
    const f = frameNow()
    if (pts.length && at && at.scaleExp !== f.scaleExp) { pts.length = 0; ups.length = 0; off.length = 0 }
    else if (pts.length && at) {
      // The render origin's move, by cyberspace axis, in cells: every point laid goes the other way by as much.
      d.set(cellDelta(f.origin.x, at.origin.x, f.scaleExp), cellDelta(f.origin.y, at.origin.y, f.scaleExp), cellDelta(f.origin.z, at.origin.z, f.scaleExp))
      if (d.lengthSq() > 1e-12) for (const p of pts) p.sub(d)
    }
    at = f
    const t = performance.now() / 1000
    if (live && pts.length && (away || t - lastLaid > TRAIL_GAP_S || pts[0].distanceTo(now) > TRAIL_JUMP_G * unit)) {
      // Not laid for a while (ridden from the saddle): cut. An unlit point where it was left and one where the bike is,
      // so the stretch between is never drawn, then two lit ones to start again from (it goes on from there as ever).
      const was = pts[0].clone(), wasUp = ups[0].clone()
      pts.unshift(now.clone(), now.clone(), now.clone(), was); ups.unshift(up.clone(), up.clone(), up.clone(), wasUp); off.unshift(false, false, true, true)
    }
    if (live) { lastLaid = t; away = false }
    const head = pts[0]
    if (!live) { /* nothing laid */ } else if (!head || pts.length < 2 || head.distanceTo(pts[1]) >= TRAIL_STEP * unit) {
      pts.unshift(now.clone()); ups.unshift(up.clone()); off.unshift(false)
      while (pts.length > TRAIL_POINTS) { pts.pop(); ups.pop(); off.pop() }
    } else { head.copy(now); ups[0].copy(up) }
    // Laid out: the length so far, faded along it, a wall standing up off the surface along the way it went.
    let run = 0
    const n = pts.length
    for (let i = 0; i < n; i++) {
      // the cut's own stretch isn't ridden: it doesn't count toward the fade
      if (i > 0 && !(off[i] && off[i - 1])) run += pts[i].distanceTo(pts[i - 1])
      const k = off[i] ? 0 : Math.pow(Math.max(0, 1 - run / unit / HORNET_TRAIL_G), 1.3)
      // Back into render space, as the view's axes are now.
      axesToRender(pts[i], axes, r); axesToRender(ups[i], axes, ru)
      // Upright: its foot just over the surface, its top `tall` up the surface's up, a middle line between.
      for (let j = 0; j < 3; j++) {
        const h = (TRAIL_LIFT_G + (tall * j) / 2) * unit, o = (i * 3 + j) * 3
        pos[o] = r.x + ru.x * h
        pos[o + 1] = r.y + ru.y * h
        pos[o + 2] = r.z + ru.z * h
        const e = j === 1 ? 0.35 : 1, q = (i * 3 + j) * 4
        if (dark) { col[q] = col[q + 1] = col[q + 2] = 0.02; col[q + 3] = 0.75 * k * e }
        else { col[q] = c[0] * k * e * 1.6; col[q + 1] = c[1] * k * e * 1.6; col[q + 2] = c[2] * k * e * 1.6; col[q + 3] = k }
      }
    }
    pa.needsUpdate = true; ca.needsUpdate = true
    g.setDrawRange(0, Math.max(0, n - 1) * 12)
  }
  mesh.onBeforeRender = (renderer) => {
    // Drawn in the scene's own space, wherever the bike is.
    mesh.matrixWorld.identity()
    sample(renderer.info.render.frame)
  }
  return {
    mesh,
    reset() { pts.length = 0; ups.length = 0; off.length = 0; lastLaid = -Infinity; away = false; g.setDrawRange(0, 0); at = null },
    cut() { away = true },
    dispose() { g.dispose(); mat.dispose() },
  }
}

/** The scene's render origin and zoom now (Scene.tsx Rig: the anchor the meshes on screen were placed against). */
function sceneFrame(): { origin: Position; scaleExp: number } {
  const s = useCyberspace.getState()
  return { origin: alignedOrigin(committedAnchor() ?? s.anchor, s.scaleExp), scaleExp: s.scaleExp }
}

/** Free the geometries, materials and their own pictures of `meshes`; a cube picture (the shared studio light) is kept. */
function freeMeshes(meshes: readonly Mesh[]): void {
  const textures = new Set<Texture>()
  for (const m of meshes) {
    m.geometry.dispose()
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(x)) if (v && (v as Texture).isTexture && !(v as CubeTexture).isCubeTexture) textures.add(v as Texture)
      for (const u of Object.values((x as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {})) if (u?.value && (u.value as Texture).isTexture && !(u.value as CubeTexture).isCubeTexture) textures.add(u.value as Texture)
      x.dispose()
    }
  }
  for (const t of textures) t.dispose()
}

/**
 * Coming and going: every material drawn see-through at `opacity` times its own, and whole again exactly as it was made
 * (the bike's glass and glows keep their own blending; look/outsideKit.ts shipFade would leave them opaque).
 */
export function materialsFade(materials: () => readonly Material[]): (opacity: number) => void {
  let shown = 1
  const made = new Map<Material, { transparent: boolean; opacity: number }>()
  return (opacity) => {
    const o = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 0
    if (o === shown) return
    const whole = o >= 0.999
    shown = o
    for (const m of materials()) {
      let was = made.get(m)
      if (!was) { was = { transparent: m.transparent, opacity: m.opacity }; made.set(m, was) }
      const see = whole ? was.transparent : true
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true }
      m.opacity = whole ? was.opacity : was.opacity * o
    }
  }
}

/** Build the bike seen from outside. `lite`: the light bike, as other people's and a well's reflection are drawn: no fans, no trail. */
export function buildHornetOutside(opts: { lite?: boolean; colour?: HornetColour } = {}): { object: Object3D; fade: (opacity: number) => void; dispose: () => void } {
  const mod = hornetModule()
  const object = new Group()
  if (!mod) return { object, fade: () => undefined, dispose: () => undefined }
  const colour = opts.colour ?? hornetColourNow()
  const body = mod.buildHornetBody(colour, { logo: opts.lite ? null : hornetLogo(), lite: opts.lite })
  body.group.position.set(-HORNET_EYE[0], -HORNET_EYE[1], -HORNET_EYE[2])
  object.add(body.group)
  let trail: HornetTrail | null = null
  if (!opts.lite) {
    // Where the rear hoop touches the ground, from the bike's own matrix as it is drawn.
    const at = new Vector3(0, 0, body.tailZ - 0.35)
    // As tall as the rear wheel: its top 1.53 over the ground (model.ts: R 0.9 round a centre LIFT under R).
    trail = buildHornetTrail(colour, 1.53 * HORNET_SCALE, (out, up, nose) => {
      if (!body.group.parent || !shipFlight.seated) return 0
      const m = body.group.matrixWorld
      out.copy(at).applyMatrix4(m)
      up.setFromMatrixColumn(m, 1).normalize()
      nose.setFromMatrixColumn(m, 2).normalize().negate()
      // A gibson in render units: the scene's cells at this zoom, whatever scale the bike is drawn at.
      return 1 / 2 ** useCyberspace.getState().scaleExp
    })
    // Kept drawn, and laid, while the bike is kept from the saddle with its body hidden (scene/ships/ShipOutside.tsx
    // shown): the way to the saddle and back never cuts it (owner, 2026-12-31: "the light trail must not cut or flash").
    trail.mesh.userData.stays = true
    object.add(trail.mesh)
    // The fans follow the flight: asked once a frame, from the bike's first part drawn.
    const first = body.group.children[0]?.children[0] as Mesh | undefined
    if (first) {
      const was = first.onBeforeRender
      const wheels = wheelStepper(body.wheels)
      first.onBeforeRender = (...a) => {
        body.fans(shipFlight.fans ?? 0)
        wheels()
        was.apply(first, a)
      }
    }
  }
  // Coming and going, as another's bike is drawn live (scene/live/shipBodies.ts): each of its materials by its own opacity.
  const fade = materialsFade(() => body.materials)
  // What it is made of, held now: one drawing it in pieces (scene/live/ShipBody.tsx) takes its meshes out of the group
  // body.dispose walks, and they are freed all the same.
  const meshes: Mesh[] = []
  body.group.traverse((c) => { if ((c as Mesh).isMesh) meshes.push(c as Mesh) })
  return { object, fade, dispose: () => { trail?.dispose(); body.dispose(); freeMeshes(meshes) } }
}
