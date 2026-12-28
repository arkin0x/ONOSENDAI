/**
 * tvTerrainCamera.ts: how Cyberspace TV's camera takes a TERRAIN shot
 * (lib/tv/terrainShot.ts), for scene/TvLayer.tsx's TvCamera.
 *
 * What the owner ruled (2026-11-28, A), worked out in lib/tv/terrainCamera.ts:
 * a short establishing orbit that swings round to behind the avatar, then
 * an over-the-shoulder chase 1 to 6 blocks behind as space allows, first
 * person as a variation on long runs, and an "ant farm" cutaway that fades
 * the blocks between the camera and the avatar out and back in. The
 * cutaway is the TV terrain material's own (scene/TvTerrain.tsx makes it
 * with `tvCutaway`), so the viewer's field never wears it.
 *
 * Every phase is one shape, so going from one to the next is a glide, never
 * a jump: a look point (the avatar plus an offset, eased), the camera's
 * direction from it (turned toward the phase's, eased), and the arm's
 * length (eased, in fast when blocks close in, out slowly).
 *
 * Per frame: a few short rays through the blocks and uniform writes, with
 * nothing allocated; the voxel frame (BigInt sums) is worked out again only
 * when the avatar steps into another cell or the scene re-anchors.
 */

import { Vector3 } from 'three'
import type { Framing } from '../lib/tv/director'
import type { TerrainCamera } from '../lib/tv/terrainShot'
import {
  ARM_IN_TAU, ARM_MARGIN, ARM_OUT_TAU, CHASE_FAR, CHASE_NEAR, CHASE_PITCH, CUT_END, CUT_FLOOR, CUT_KEEP, CUT_RADIUS, CUT_SOFT,
  CutawayFade, ESTABLISH_S, ESTABLISH_TURN, FIRST_AHEAD, FIRST_CLEAR, FIRST_LOOK, FIRST_UP, SHOULDER_SIDE, SHOULDER_UP, TURN_TAU,
  RAY, RAY_HIT, RAY_MAX, armInto, azimuthOf, cast, chaseDirection, moveHeading, newVoxelFrame, setVoxelFrame, sightBlocked, turnBy, TURN,
  type TerrainPhase, type TvVoxels,
} from '../lib/tv/terrainCamera'
import { cellCentre, type Position, type ViewAxes } from '../lib/space'
import { alignedOrigin } from '../store/useCyberspace'
import type { CutawayUniforms } from '../terrain/terrainMaterial'

/** How quickly the look point moves between phases (over the shoulder, ahead in first person), seconds. */
const OFFSET_TAU = 0.8

/** A TERRAIN orbit's turn, radians a second ('orbit' mode): a circle in under a minute. */
export const TERRAIN_ORBIT_SPEED = 0.12

/** The camera's direction from the avatar for an orbit at angle `theta` and the framing's angle down, into `out` (unit). */
export function terrainCameraDirection(_cam: TerrainCamera, f: Framing, theta: number, out: Vector3): Vector3 {
  return orbitDirection(f.polar, theta, out)
}

function orbitDirection(polar: number, theta: number, out: Vector3): Vector3 {
  return out.set(Math.sin(polar) * Math.sin(theta), Math.cos(polar), Math.sin(polar) * Math.cos(theta)).normalize()
}

/**
 * The cutaway's uniforms, shared by every TV terrain material
 * (scene/TvTerrain.tsx) and written by TvTerrainRig each frame. Level 0
 * (nothing cut) whenever TV is not on a TERRAIN shot.
 */
export const tvCutaway: CutawayUniforms = {
  uCutEye: { value: new Vector3() },
  uCutTarget: { value: new Vector3() },
  uCutParams: { value: new Vector3(0, Infinity, 0) },
  uCutRadius: { value: CUT_RADIUS },
  uCutSoft: { value: CUT_SOFT },
  uCutKeep: { value: CUT_KEEP },
  uCutLine: { value: 0 },
}

/** One frame's reading for TvTerrainRig.frame. */
export interface TerrainRigInput {
  cam: TerrainCamera
  /** Seconds into the shot (store/useTv.ts shotElapsed). */
  elapsed: number
  /** How far through its framing (store/useTv.ts framingProgress), for the chase's slow push-in. */
  progress: number
  framing: Framing
  /** A cut: the camera starts again. */
  cut: boolean
  /** The eased point TvCamera follows, and the avatar's mesh where it is drawn now (render frame). */
  smooth: Vector3
  subject: Vector3
  /** The avatar on tape: its cell, the one before it, and its plane. */
  avatar: { position: Position; from?: Position; plane: number } | undefined
  /** The anchor and zoom the scene on screen is drawn at. */
  drawn: Position
  scaleExp: number
  axes: ViewAxes
  voxels: TvVoxels
  /** The shot's first move across the ground (from, to), for where the establishing orbit ends; null when it has none. */
  opening: readonly [Position, Position] | null
  /** An angle to open on when the avatar has no heading yet: from the shot's id (TvLayer), read on a cut. */
  seed: number
  dt: number
  now: number
}

/**
 * TV's TERRAIN camera, kept from one frame to the next: `frame` places
 * `target` and `eye` and writes the cutaway; `idle` turns the cutaway off.
 */
export class TvTerrainRig {
  readonly target = new Vector3()
  readonly eye = new Vector3()
  phase: TerrainPhase = 'chase'
  /** The avatar's heading across the ground (unit, level). */
  readonly heading = new Vector3(0, 0, -1)
  /** The camera's direction from the look point (unit), the look point's offset from the avatar, and the arm. */
  readonly look = new Vector3(0, 1, 0)
  readonly offset = new Vector3()
  arm = CHASE_FAR
  readonly fade = new CutawayFade()
  private started = false
  private headingOf: { position: Position; from?: Position } | null = null
  private behind = 0
  /** The first-person stretch (its start, seconds) that gave way to the chase this shot, or null. */
  private firstGaveWay: number | null = null
  private readonly vf = newVoxelFrame()
  private vfKey: { position: Position | null; drawn: Position | null; axes: ViewAxes | null; corner: TvVoxels['corner']; scaleExp: number } = { position: null, drawn: null, axes: null, corner: null, scaleExp: NaN }
  private readonly want = new Vector3()
  private readonly wantOffset = new Vector3()
  private readonly lookAt = new Vector3()
  private readonly rel = new Vector3()
  private readonly eyeRel = new Vector3()

  frame(i: TerrainRigInput): void {
    // The share of the way each easing goes this frame (inline, so no number is boxed in a call).
    const dt = i.dt
    TURN[0] = 1 - Math.exp(-dt / TURN_TAU)
    const kOffset = 1 - Math.exp(-dt / OFFSET_TAU)
    this.voxelFrame(i)
    // The heading: from the avatar's last move across the ground, kept through a climb.
    const a = i.avatar
    if (a && a.from && (!this.headingOf || this.headingOf.position !== a.position || this.headingOf.from !== a.from)) {
      this.headingOf = { position: a.position, from: a.from }
      moveHeading(a.from, a.position, i.axes, this.heading)
    }
    if (i.cut || !this.started) {
      this.started = true
      this.fade.reset()
      this.firstGaveWay = null
      // Opening behind the way it is about to go: the shot's first move across the ground, else its last move, else the seed.
      const first = i.opening
      if (!(first && moveHeading(first[0], first[1], i.axes, this.heading)) && !a?.from) this.heading.set(-Math.sin(i.seed), 0, -Math.cos(i.seed))
      if (a) this.headingOf = { position: a.position, from: a.from }
      this.behind = azimuthOf(chaseDirection(this.heading, this.want))
      this.look.copy(this.want)
      this.offset.set(0, 0, 0)
      this.arm = i.framing.from
    }
    // terrainPhase, read off the input (a number passed to a call is boxed).
    const fp = i.cam.firstPerson
    let phase: TerrainPhase = i.cam.mode === 'orbit' ? 'orbit' : i.cam.establish && i.elapsed < ESTABLISH_S ? 'establish' : fp && i.elapsed >= fp[0] && i.elapsed < fp[1] ? 'first' : 'chase'
    // First person only where the way ahead is open; once it has given way
    // to the chase in a stretch, the chase keeps the rest of that stretch, so
    // a wall coming and going ahead never flips the camera back and forth.
    if (phase === 'first' && fp && this.firstGaveWay === fp[0]) phase = 'chase'
    if (phase === 'first' && fp && this.vf.ok) {
      this.rel.copy(i.subject).sub(this.vf.rc)
      RAY[0] = this.rel.x; RAY[1] = this.rel.y; RAY[2] = this.rel.z
      RAY[3] = this.heading.x; RAY[4] = 0; RAY[5] = this.heading.z; RAY[RAY_MAX] = FIRST_CLEAR
      cast(this.vf, i.voxels)
      if (RAY[RAY_HIT] < FIRST_CLEAR) { phase = 'chase'; this.firstGaveWay = fp[0] }
    }
    this.phase = phase
    let wantArm: number
    if (phase === 'establish') {
      // Swing round to behind the avatar, settling out of the framing's angle down into the chase's, from its distance to the chase's.
      const t = Math.min(1, i.elapsed / ESTABLISH_S)
      const e = 1 - (1 - t) ** 3
      const theta = this.behind - i.framing.spin * ESTABLISH_TURN * (1 - e)
      const polar = i.framing.polar + (Math.PI / 2 - CHASE_PITCH - i.framing.polar) * e
      orbitDirection(polar, theta, this.want)
      this.look.copy(this.want)
      this.wantOffset.x = 0; this.wantOffset.y = SHOULDER_UP * e; this.wantOffset.z = 0
      wantArm = i.framing.from + (CHASE_FAR - i.framing.from) * e
    } else if (phase === 'first') {
      // The eye just ahead of the avatar, looking the way it last moved: as the chase's shape, a look point ahead and the camera back from it.
      this.want.x = -this.heading.x; this.want.y = 0; this.want.z = -this.heading.z
      turnBy(this.look, this.want)
      this.wantOffset.x = this.heading.x * (FIRST_AHEAD + FIRST_LOOK); this.wantOffset.y = FIRST_UP; this.wantOffset.z = this.heading.z * (FIRST_AHEAD + FIRST_LOOK)
      wantArm = FIRST_LOOK
    } else {
      chaseDirection(this.heading, this.want)
      turnBy(this.look, this.want)
      // Over the right shoulder: the look point beside the avatar's, less so on a short arm.
      // Never into a wall beside it: only as far as the blocks there allow.
      const sl = Math.sqrt(this.look.z * this.look.z + this.look.x * this.look.x) || 1
      const sx = this.look.z / sl, sz = -this.look.x / sl
      let side = SHOULDER_SIDE * Math.min(1, this.arm / CHASE_NEAR)
      if (this.vf.ok) {
        this.rel.copy(i.smooth).sub(this.vf.rc)
        RAY[0] = this.rel.x; RAY[1] = this.rel.y + SHOULDER_UP; RAY[2] = this.rel.z
        RAY[3] = sx; RAY[4] = 0; RAY[5] = sz; RAY[RAY_MAX] = side + ARM_MARGIN
        cast(this.vf, i.voxels)
        side = Math.max(0, Math.min(side, RAY[RAY_HIT] - ARM_MARGIN))
      }
      this.wantOffset.x = sx * side; this.wantOffset.y = SHOULDER_UP; this.wantOffset.z = sz * side
      const p = 1 - (1 - i.progress) ** 2
      wantArm = CHASE_FAR + (CHASE_NEAR - CHASE_FAR) * p
    }
    // Vector arithmetic by hand here and below: a number passed to a three method V8 does not inline is boxed.
    const ko = phase === 'establish' ? 1 : kOffset
    const o = this.offset, wo = this.wantOffset
    o.x += (wo.x - o.x) * ko; o.y += (wo.y - o.y) * ko; o.z += (wo.z - o.z) * ko
    this.lookAt.copy(i.smooth).add(this.offset)
    // As space allows: the arm stops short of the first block behind, in fast, out slowly (not in first person, whose eye is ahead).
    if (phase !== 'first' && this.vf.ok) {
      this.rel.copy(this.lookAt).sub(this.vf.rc)
      RAY[RAY_MAX] = wantArm
      armInto(this.vf, i.voxels, this.rel, this.look)
      wantArm = RAY[RAY_HIT]
    }
    this.arm += (wantArm - this.arm) * (1 - Math.exp(-dt / (wantArm < this.arm ? ARM_IN_TAU : ARM_OUT_TAU)))
    this.target.copy(this.lookAt)
    const arm = this.arm, L = this.look, at = this.lookAt
    this.eye.x = at.x + L.x * arm; this.eye.y = at.y + L.y * arm; this.eye.z = at.z + L.z * arm
    this.cutaway(i)
  }

  /** Not on a TERRAIN shot: nothing cut, and the next shot starts again. */
  idle(): void {
    this.started = false
    this.fade.reset()
    tvCutaway.uCutParams.value.z = 0
    if (tvCutaway.uCutLine.value !== 0) tvCutaway.uCutLine.value = 0
  }

  /** The ant-farm cutaway: the cone from the eye to the avatar, faded in while blocks hide it. */
  private cutaway(i: TerrainRigInput): void {
    const u = tvCutaway
    let blocked = false
    if (this.vf.ok) {
      this.rel.copy(i.subject).sub(this.vf.rc)
      this.eyeRel.copy(this.eye).sub(this.vf.rc)
      blocked = sightBlocked(this.vf, i.voxels, this.rel, this.eyeRel)
    }
    this.fade.step(blocked, i)
    // Into the uniforms' own vectors, in place: a number put in a uniform's
    // `value` (a field shared with the vector uniforms) is a new box each time.
    const level = this.fade.level
    const params = u.uCutParams.value
    params.z = level
    // The line from the eye to the avatar, every frame: Mossweave's vines keep out of it with no block in the way (tvCutGlsl.ts).
    u.uCutEye.value.copy(this.eye)
    u.uCutTarget.value.copy(i.subject)
    if (u.uCutLine.value !== 1) u.uCutLine.value = 1
    if (level === 0) return
    const ex = this.eye.x - i.subject.x, ey = this.eye.y - i.subject.y, ez = this.eye.z - i.subject.z
    params.x = Math.max(0, Math.sqrt(ex * ex + ey * ey + ez * ez) - CUT_END)
    params.y = i.subject.y - CUT_FLOOR
  }

  /** The voxel frame for the avatar's cell, worked out again only when something it rests on changed. */
  private voxelFrame(i: TerrainRigInput): void {
    const key = this.vfKey
    const a = i.avatar
    const position = a?.position ?? null
    if (key.position === position && key.drawn === i.drawn && key.axes === i.axes && key.corner === i.voxels.corner && key.scaleExp === i.scaleExp) return
    key.position = position; key.drawn = i.drawn; key.axes = i.axes; key.corner = i.voxels.corner; key.scaleExp = i.scaleExp
    this.vf.ok = false
    // Blocks are a gibson a cell only at a gibson's zoom (lib/tv/terrainShot.ts TERRAIN_SCALE_EXP).
    if (!a || i.scaleExp !== 0) return
    const rc = cellCentre(a.position, alignedOrigin(i.drawn, 0), 0, i.axes)
    setVoxelFrame(this.vf, i.voxels, a.position, a.plane, rc, i.axes)
  }
}
