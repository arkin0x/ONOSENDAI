/**
 * HammerPickup.tsx - the Hammer lying in the world until you pick it up (owner, 2026-12-26; store/hammerFind.ts has
 * when it falls out and where). Drawn in the TERRAIN field's frame (TerrainLayer fieldMatrix), from its own model.
 *
 * It comes out of the block just taken, as if it had been inside (or, on a visit when it is due, a little ahead of
 * you): it pops up out of the cell, tumbling end over end, drops back, lands with a small bounce, and floats there
 * turning slowly, as the game's other pickups do. No line is said: the moment shows itself. Once it has settled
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
import { terrainSession } from '../store/useTerrain'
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
/** The model is 10.9 units long; drawn this size it is about a block long, as if it had been inside the block. */
const SCALE = 0.095

const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t)

/** Its tumble out of the cell: up at UP cells a second, falling at FALL, landing REST below the middle of the cell. */
const UP = 1.7
const FALL = 3.6
const REST = -0.2
/** When it lands, in seconds: UP u - FALL u^2 = REST. */
const LAND_S = (UP + Math.sqrt(UP * UP - 4 * FALL * REST)) / (2 * FALL)
const BOUNCE_S = 0.2
const BOUNCE = 0.06
/** How far it drifts toward you while it tumbles, in cells. */
const DRIFT = 0.35

/**
 * Where it is and how it is turned `e` ms after it fell out, from the middle of its cell: up, tumbling, down, a small
 * bounce, then floating and turning slowly. Its turn ends a whole turn on from where it began, so the tumble eases into
 * the slow turn with no snap.
 */
export function tumble(e: number): { y: number; drift: number; rx: number; ry: number; rz: number } {
  const u = Math.max(0, e) / 1000
  let y: number
  if (u < LAND_S) y = UP * u - FALL * u * u
  else if (u < LAND_S + BOUNCE_S) y = REST + BOUNCE * Math.sin((Math.PI * (u - LAND_S)) / BOUNCE_S)
  else y = REST + 0.06 * Math.sin((e - (LAND_S + BOUNCE_S) * 1000) / 520) * clamp01((u - LAND_S - BOUNCE_S) / 0.5)
  const drift = DRIFT * (1 - (1 - clamp01(u / LAND_S)) ** 2)
  const spin = 1 - Math.exp(-u / 0.2)
  return { y, drift, rx: 0.35 + 2 * Math.PI * spin, ry: e / 900, rz: 0.5 - 2 * Math.PI * (1 - Math.exp(-u / 0.26)) }
}

export function HammerPickup({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const drop = useHammerDrop((s) => s.drop)
  const [shard, setShard] = useState<ShardModel | null>(null)
  const frame = useRef<Group>(null)
  const item = useRef<Group>(null)
  const m = useMemo(() => new Matrix4(), [])
  const sim = useMemo(() => ({ body: { x: 0, y: 0, z: 0 }, flyAt: null as number | null, from: new Vector3(), at: new Vector3(), cam: new Vector3(), ahead: new Vector3(), inv: new Matrix4(), lastCheck: 0, toward: null as Vector3 | null }), [])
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
        dropHammer(s, [sim.body.x + sim.ahead.x, sim.body.y + sim.ahead.y * 0.3, sim.body.z + sim.ahead.z], now)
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
    // Out of its cell, tumbling, toward you on the level; landed, it floats, turning.
    if (!sim.toward) {
      const d = new Vector3(sim.body.x - drop.at[0], 0, sim.body.z - drop.at[2])
      sim.toward = d.lengthSq() > 1e-6 ? d.normalize() : new Vector3(0, 0, 0)
    }
    const k = tumble(e)
    sim.at.set(drop.at[0] + sim.toward.x * k.drift, drop.at[1] + k.y, drop.at[2] + sim.toward.z * k.drift)
    g.rotation.set(k.rx, k.ry, k.rz)
    g.scale.setScalar(SCALE * (0.5 + 0.5 * (1 - (1 - clamp01(e / 220)) ** 3)))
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
      if (k >= 1) { sim.flyAt = null; pickupSound(); collectHammer() }
      return
    }
    g.visible = true
    g.position.copy(sim.at)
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
