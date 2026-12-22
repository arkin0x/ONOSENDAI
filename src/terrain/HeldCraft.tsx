/**
 * HeldCraft.tsx - a crafted material in your hand: the loose piece itself (lib/materials/craft/one.ts), in the metal it
 * wears in the world (terrain/craftMaterial.ts), not a cube of pictures. Where a carried block is, tilted to show its
 * best side, and its mirror turns with your look: the view it is drawn in has a camera of its own that never turns, so
 * the world camera's turn is handed to the metal. It lives as the Genesis shard's does (HeldGenesis.tsx).
 */

import { useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Euler, Group, Quaternion, Vector3 } from 'three'
import { HeldView } from '../scene/heldStage'
import { cameraPose } from '../lib/cameraPose'
import { BenchBloom } from '../workshop/benchBloom'
import { crafted, CHROME, HULL } from '../lib/materials/craft/cells'
import { onePiece, pieceCorners } from '../lib/materials/craft/one'
import type { Inventory } from '../lib/terrain/terrainDb'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { craftMark, craftMaterials, craftMeshes } from './craftMaterial'
import { DIP_MS, useThrottledBump } from './heldDip'
import { HELD_CAMERA, HELD_REACH, heldChargeFit } from './HeldCharge'

/** The crafted material in hand, or null: the chosen slot is one and you have some of it. */
export function craftInHand(inv: Pick<Inventory, 'hotbar' | 'slot' | 'counts'>): number | null {
  const id = inv.hotbar[inv.slot]
  return typeof id === 'number' && crafted(id) && (inv.counts[id] ?? 0) > 0 ? id : null
}

/** The flat ones are held with their back to you, the tall ones nearly upright. */
const POSE_FLAT = new Euler(1.05, -0.9, 0), POSE_TALL = new Euler(0.42, -0.5, 0.12)
const DEPTH = heldChargeFit().depth

/** The held piece turned and sized for its view: as large as a carried block, its middle at the view's. */
export function heldCraftGroup(id: number): Group {
  const piece = onePiece(id)!, { centre, corners } = pieceCorners(piece)
  const turn = new Quaternion().setFromEuler(id === HULL || id === CHROME ? POSE_FLAT : POSE_TALL), v = new Vector3()
  let wide = 0.001
  for (const c of corners) { v.set(c[0] - centre[0], c[1] - centre[1], c[2] - centre[2]).applyQuaternion(turn); wide = Math.max(wide, 2 * Math.abs(v.x), 2 * Math.abs(v.y)) }
  const g = new Group()
  g.position.set(0, 0, -DEPTH)
  g.quaternion.copy(turn)
  g.scale.setScalar(HELD_REACH / wide)
  const inner = new Group()
  inner.position.set(-centre[0], -centre[1], -centre[2])
  g.add(inner)
  return g
}

/** Whether the box can be seen: not hidden by its own style or by the page's (the bag open, the pad put away). */
const seen = (el: unknown): boolean => typeof Element === 'undefined' || !(el instanceof Element) || getComputedStyle(el).visibility !== 'hidden'

function Held({ id, shown, box }: { id: number; shown: boolean; box: { current: unknown } }): JSX.Element {
  const invalidate = useThree((s) => s.invalidate)
  const wear = useMemo(() => craftMaterials(), [])
  useEffect(() => () => wear.dispose(), [wear])
  const group = useMemo(() => {
    const g = heldCraftGroup(id)
    for (const m of craftMeshes(onePiece(id)!, wear)) {
      if (craftMark(m)?.far) { m.geometry.dispose(); continue }
      m.onBeforeRender = () => wear.turnTo(m, cameraPose)
      g.children[0].add(m)
    }
    return g
  }, [id, wear])
  useEffect(() => () => { for (const m of group.children[0].children) (m as unknown as { geometry: { dispose: () => void } }).geometry.dispose() }, [group])
  // Drawn again only when it is seen and the world camera has turned, or the piece is another.
  useEffect(() => {
    if (!shown) return
    const pose = new Quaternion(0, 0, 0, 0)
    let raf = 0
    const loop = (): void => {
      if (!pose.equals(cameraPose) && seen(box.current)) { pose.copy(cameraPose); invalidate() }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [group, shown, invalidate, box])
  return (
    <>
      <primitive object={group} />
      <BenchBloom />
    </>
  )
}

/** The carried crafted piece (TerrainView.tsx mounts it while you own one; HeldBlock draws only its glow). */
export function HeldCraft({ id }: { id: number | null }): JSX.Element | null {
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const counts = useTerrain((s) => s.inventory.counts)
  // A dip each time what you carry changes by a mine or a place, as the carried block's (TerrainView.tsx HeldBlock).
  const dip = useThrottledBump(counts, DIP_MS)
  const box = useRef<unknown>(null)
  // The last one held stays in its place, hidden, for the next pass over its slot.
  const last = useRef(id)
  if (id !== null) last.current = id
  const shown = id !== null
  if (last.current === null) return null
  return (
    <div ref={box as never} className={`terrain-held terrain-held--craft${walking ? ' is-walking' : ''}`} aria-hidden style={shown ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <HeldView shown={shown} camera={HELD_CAMERA} className="terrain-held-charge__view">
            <Held id={last.current} shown={shown} box={box} />
          </HeldView>
        </div>
      </div>
    </div>
  )
}
