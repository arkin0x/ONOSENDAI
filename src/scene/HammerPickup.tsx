/**
 * HammerPickup.tsx - the Hammer lying in the world until you pick it up (owner, 2026-12-26; store/hammerFind.ts has
 * when it falls out and where). Drawn in the TERRAIN field's frame (TerrainLayer fieldMatrix), from its own model.
 *
 * It comes out of the block just taken, as if it had been inside (or, on a visit when it is due, a little ahead of
 * you), at its true size: it pops out of the cell, tumbles down and a little away from you as a thing falls, and comes
 * to rest on the block below, where the block was (with nothing below, hovering just under the cell). So it is off the
 * cursor ring within about a quarter second (coordinator, 2026-12-26, after the look review of #1609). No line is
 * said: the moment shows itself. Once it has settled
 * (SHOW_MS) and you are within reach of it (REACH cells of your body's middle), it flies into you and is yours
 * (collectHammer: on the bar, kept for good), with the pickup sound.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Vector3 } from 'three'
import type { ShardModel } from 'sno-core/shards'
import { ShardMesh } from './ShardMesh'
import { defaultHammerModel } from '../lib/blueprint/defaultHammerModel'
import { pickupSound } from '../lib/blueprint/smashSound'
import { terrainSession, type TerrainSession } from '../store/useTerrain'
import { EMPTY } from '../lib/terrain/blocks'
import { useCyberspace } from '../store/useCyberspace'
import { collectHammer, dropHammer, dueOnVisit, forgetStaleDrop, useHammerDrop } from '../store/hammerFind'
import { readBody } from '../store/quarryHoming'
import { fxNow } from '../store/useLooseFx'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'

/** How long it shows itself where it fell before it may fly to you. */
export const SHOW_MS = 1500
/** How near your body's middle must be for it to fly to you, in cells (the drops' reach: lib/terrain/quarry.ts HOME_RADIUS). */
export const REACH = 7
/** Its flight into you. */
export const FLY_MS = 420
/** How far ahead of you it appears on a visit, in cells. */
const AHEAD = 2.5
/**
 * Its size in the world: about two thirds of a block long (the model is 10.9 units). The owner, having played it
 * (2026-12-26): "the toy version is too small. double its size or thereabouts", from a third of a block. Not a whole
 * block (look review of #1609: at a block long it filled half a phone's screen and sat on the cursor ring). The Hammer
 * in hand and on the hotbar are drawn on their own and stay as they were.
 */
export const SCALE = 0.064
/** Its length in cells, drawn at SCALE. */
export const LENGTH = 10.9 * SCALE
/**
 * How far its ends reach from the point it turns about, in cells: the head's end (the way it fell, lying) and the
 * pommel's (toward you); and lying, how far its striking face (the lowest of it) is under that point. From the model
 * drawn below (its haft from -5.73 to 5.2 along Y, drawn 1.5 down; its face at -2.19 along X, which lying is down).
 */
export const HEAD_END = (5.2 - 1.5) * SCALE
export const POMMEL_END = (5.73 + 1.5) * SCALE
export const FACE_BELOW = 2.2 * SCALE

const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t)

/** Out of the cell it pops up a little (cells a second) and falls as a thing does (cells a second squared, a cell being about half a metre). */
const UP = 0.5
const FALL = 4.9
/**
 * Where it comes to rest, from the middle of its cell: lying on the block below (the cell's floor, its face on it and
 * never in it), or with nothing below, hovering just under the cell.
 */
export const REST_ON_GROUND = -0.5 + FACE_BELOW
export const REST_HOVERING = -0.68
/**
 * How far it falls away from you while it tumbles, in cells: a little, staying in the cell where the block was. Lying,
 * its haft points the way it fell, so even looked down on from straight above its nearer end is off the aim.
 */
export const DRIFT = 0.25
const BOUNCE_S = 0.16
const BOUNCE = 0.03

/** When it comes to rest `rest` below its cell's middle, in seconds: UP u - FALL u^2 = rest. */
export const landS = (rest: number): number => (UP + Math.sqrt(UP * UP - 4 * FALL * rest)) / (2 * FALL)

/**
 * Where it is and how it is turned `e` ms after it fell out, from the middle of its cell: a little up, then down as a
 * thing falls, a turn and a half end over end, coming to rest `rest` below (lying flat, its haft level, with one small
 * bounce on the ground; hovering, it bobs a little and turns slowly). The turn eases to its end, so it settles with no
 * snap.
 */
export function tumble(e: number, rest: number = REST_ON_GROUND, yaw = 0.4, ground = rest > -0.5, sink = false): { y: number; drift: number; rx: number; ry: number; rz: number } {
  const u = Math.max(0, e) / 1000
  const land = landS(rest)
  const p = clamp01(u / land)
  const ease = 1 - (1 - p) ** 2
  let y: number
  // Sinking (from a cell above your eye): no pop, it eases down to its rest as it eases aside, so it only ever goes farther from you.
  if (u < land) y = sink ? rest * ease : UP * u - FALL * u * u
  // Sinking, it eases to a stop on what is below (no speed left to bounce), so it never comes back toward you.
  else if (ground) y = rest + (!sink && u < land + BOUNCE_S ? BOUNCE * Math.sin((Math.PI * (u - land)) / BOUNCE_S) : 0)
  else y = rest + 0.03 * Math.sin((u - land) * 2.2) * clamp01((u - land) / 0.5)
  const after = Math.max(0, u - land)
  return {
    y,
    drift: DRIFT * ease,
    // End over end, to lying flat (haft level: rz a quarter turn) with a whole turn on the way.
    rx: 0.5 + (2 * Math.PI - 0.5) * ease,
    ry: yaw + (ground ? 0 : after * 0.9),
    rz: 0.25 + (Math.PI / 2 - 0.25) * ease,
  }
}

/**
 * Which way it falls aside from the cell at `at` (its middle), seen from your eye at `body`: level and away from you; looked down on
 * (or up at) from nearly straight above, toward one of the cell's corners, as level away would not move it off your aim.
 * With the yaw that lays its haft along that way (tumble's `ry` at rest, its haft rz a quarter turn).
 */
export function awayOf(at: readonly [number, number, number], body: { x: number; y: number; z: number }): { x: number; z: number; yaw: number } {
  const dx = at[0] - body.x, dz = at[2] - body.z, level = Math.hypot(dx, dz)
  let x: number, z: number
  if (level < 0.3 || level < 0.6 * Math.abs(at[1] - body.y)) { x = (Math.sign(dx) || 1) * Math.SQRT1_2; z = (Math.sign(dz) || 1) * Math.SQRT1_2 }
  else { x = dx / level; z = dz / level }
  return { x, z, yaw: Math.atan2(z, -x) }
}

/**
 * Where it rests, kept from coming nearer your eye than it fell out. From a cell above your eye (a block taken over
 * your head) a pop and a full fall would bring it back down toward your face, so it sinks instead (tumble's `sink`):
 * no pop, easing down and aside together, to a rest no lower than keeps its distance from your eye growing all the way
 * (the distance squared along the ease is a parabola that opens upward, so growing at the start it grows throughout)
 * and ends a little farther than it began; there it hovers unless that is restOf's on-ground rest. `rest` is restOf's;
 * `at` the cell's middle; `eye` your eye; all in the field's cells. With the rest it comes to, whether that is lying
 * on the ground, and whether it sinks.
 */
/** How much the distance squared must be growing (over 2, per unit of the ease) as a sinking Hammer starts. */
export const GROW_MARGIN = 0.01

export function restFromEye(rest: number, at: readonly [number, number, number], eye: { x: number; y: number; z: number }, away: { x: number; z: number }, drift: number = DRIFT): { rest: number; ground: boolean; sink: boolean } {
  const hx = at[0] - eye.x, hz = at[2] - eye.z, v = at[1] - eye.y
  if (v <= 0) return { rest, ground: rest > -0.5, sink: false }
  // Growing at the start: d/ds of |h + a*drift*s|^2 + (v + rest*s)^2 at s = 0, over 2, is (a.h)*drift + rest*v; kept at no
  // less than a small margin, so rest >= (margin - (a.h)*drift) / v (and never above the cell's middle).
  const along = away.x * hx + away.z * hz
  const growing = Math.min(0, (GROW_MARGIN - along * drift) / v)
  // A little farther at the end than at the start.
  const start = (Math.hypot(hx, hz, v) + 0.06) ** 2
  const ex = hx + away.x * drift, ez = hz + away.z * drift
  const room = start - (ex * ex + ez * ez)
  const farther = room <= 0 ? rest : Math.min(0, Math.sqrt(room) - v)
  const low = Math.max(rest, growing, farther)
  return { rest: low, ground: low === rest && rest > -0.5, sink: true }
}

/** Where it rests below its cell (the middle of a cell at `at`): on the block below, or with none, hovering just under. */
export function restOf(s: Pick<TerrainSession, 'world'>, at: readonly [number, number, number]): number {
  return s.world.blockCs(Math.floor(at[0]), Math.floor(at[1]) - 1, Math.floor(at[2])) !== EMPTY ? REST_ON_GROUND : REST_HOVERING
}

export function HammerPickup({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const drop = useHammerDrop((s) => s.drop)
  const [shard, setShard] = useState<ShardModel | null>(null)
  const frame = useRef<Group>(null)
  const item = useRef<Group>(null)
  const m = useMemo(() => new Matrix4(), [])
  const sim = useMemo(() => ({ body: { x: 0, y: 0, z: 0 }, flyAt: null as number | null, from: new Vector3(), at: new Vector3(), cam: new Vector3(), ahead: new Vector3(), inv: new Matrix4(), lastCheck: 0, toward: null as Vector3 | null, rest: REST_ON_GROUND, ground: true, sink: false, yaw: 0.4 }), [])
  useEffect(() => {
    if (!drop || shard) return
    let live = true
    void defaultHammerModel().then((x) => { if (live) setShard(x) })
    return () => { live = false }
  }, [drop, shard])
  useEffect(() => { sim.flyAt = null; sim.toward = null }, [drop, sim])

  useFrame((state) => {
    const f = frame.current
    const s = terrainSession
    const now = fxNow()
    // On a visit, once the saved inventory is read: due, it appears a little ahead of you (asked twice a second at most).
    if (!drop && s && now - sim.lastCheck > 500) {
      sim.lastCheck = now
      if (dueOnVisit(s) && f) {
        fieldMatrix(s, axes, drawnScale(), m)
        readBody(s, sim.body)
        // Ahead: where the camera looks, in the field's cells, flattened to no more than a little up or down.
        sim.inv.copy(m).invert()
        state.camera.getWorldPosition(sim.cam)
        state.camera.getWorldDirection(sim.ahead)
        sim.ahead.add(sim.cam).applyMatrix4(sim.inv)
        sim.cam.applyMatrix4(sim.inv)
        sim.ahead.sub(sim.cam)
        const len = sim.ahead.length()
        if (len > 1e-6) sim.ahead.multiplyScalar(AHEAD / len)
        else sim.ahead.set(AHEAD, 0, 0)
        dropHammer(s, [sim.body.x + sim.ahead.x, sim.body.y - 0.5 + sim.ahead.y * 0.3, sim.body.z + sim.ahead.z], now)
      }
    }
    if (drop) forgetStaleDrop(s)
    if (!f) return
    const on = !!drop && !!s && drop.field === s && s.plane === useCyberspace.getState().plane && drawnScale() <= MAX_SCALE
    f.visible = on
    if (!on || !drop || !s || !item.current) return
    fieldMatrix(s, axes, drawnScale(), m)
    f.matrix.copy(m)
    f.matrixWorldNeedsUpdate = true
    readBody(s, sim.body)
    const g = item.current
    const e = now - drop.t
    // A dev build's pictures read how far it is from the eye, how it came to rest, and how near the camera's near cut it
    // comes (scripts/tutorial-walk-shots.mjs, scripts/hammer-hover-shots.mjs).
    const measure = (): void => {
      if (!import.meta.env.DEV) return
      const w = window as unknown as { __hammerFar?: number; __hammerRest?: unknown; __hammerNear?: { drop: number; gap: number; least: number; near: number } }
      // The eye in the field's cells (the frame's matrix takes cells to the world).
      state.camera.getWorldPosition(sim.cam)
      const eyeWorld = sim.cam.clone()
      sim.cam.applyMatrix4(sim.inv.copy(f.matrix).invert())
      w.__hammerFar = sim.cam.distanceTo(g.position)
      w.__hammerRest = { rest: sim.rest, ground: sim.ground, sink: sim.sink, at: [...drop.at] }
      // In the world: from the eye to the nearest point of a ball round the model's pivot that holds all of it (its
      // pommel's end, POMMEL_END, the farthest of it from the pivot), against the camera's near cut.
      const cell = f.matrix.getMaxScaleOnAxis()
      const gap = eyeWorld.distanceTo(g.getWorldPosition(sim.ahead)) - (POMMEL_END / SCALE) * g.scale.x * cell
      const near = state.camera.near
      const prev = w.__hammerNear
      const least = prev && prev.drop === drop.t ? Math.min(prev.least, gap) : gap
      w.__hammerNear = { drop: drop.t, gap, least: g.visible ? least : prev?.least ?? least, near }
    }
    // Out of its cell, falling a little away from you on the level, to rest on what is below (or hovering under the cell).
    if (!sim.toward) {
      // Away from the eye, not the body: the view may stand off the body's middle (look review of #1609, where a
      // fall away from the body came toward the camera on a phone). The eye in the field's cells.
      state.camera.getWorldPosition(sim.cam).applyMatrix4(sim.inv.copy(m).invert())
      const w = awayOf(drop.at, sim.cam)
      sim.toward = new Vector3(w.x, 0, w.z)
      sim.yaw = w.yaw
      const r = restFromEye(restOf(s, drop.at), drop.at, sim.cam, w)
      sim.rest = r.rest
      sim.ground = r.ground
      sim.sink = r.sink
    }
    const k = tumble(e, sim.rest, sim.yaw, sim.ground, sim.sink)
    sim.at.set(drop.at[0] + sim.toward.x * k.drift, drop.at[1] + k.y, drop.at[2] + sim.toward.z * k.drift)
    g.rotation.set(k.rx, k.ry, k.rz)
    g.scale.setScalar(SCALE)
    const dx = sim.body.x - sim.at.x, dy = sim.body.y - sim.at.y, dz = sim.body.z - sim.at.z
    if (sim.flyAt === null && e >= SHOW_MS && dx * dx + dy * dy + dz * dz <= REACH * REACH) { sim.flyAt = now; sim.from.copy(sim.at) }
    if (sim.flyAt !== null) {
      const k = clamp01((now - sim.flyAt) / FLY_MS)
      // Most of the way into you, a little under your middle, shrinking, and gone before it could fill the screen.
      const kk = 0.85 * k * k
      const toY = sim.body.y - 0.3
      g.position.set(sim.from.x + (sim.body.x - sim.from.x) * kk, sim.from.y + (toY - sim.from.y) * kk + 0.4 * Math.sin(k * Math.PI), sim.from.z + (sim.body.z - sim.from.z) * kk)
      g.scale.setScalar(SCALE * (1 - 0.8 * k * k))
      g.visible = k < 0.9
      f.updateMatrixWorld(true)
      measure()
      if (k >= 1) { sim.flyAt = null; pickupSound(); collectHammer() }
      return
    }
    g.visible = true
    g.position.copy(sim.at)
    f.updateMatrixWorld(true)
    measure()
  })

  if (!drop || !shard) return null
  return (
    <group ref={frame} name="hammer-pickup" visible={false} matrixAutoUpdate={false}>
      <group ref={item}>
        {/* About its middle: the model's haft along Y, from its pommel near -5.4 to its head near 5.5. */}
        <group position={[0, -1.5, 0]}>
          <ShardMesh shard={shard} world lit />
        </group>
      </group>
    </group>
  )
}
