/**
 * HeldGhost.tsx - a typed hotbar slot's ghost in MAIN (the hotbar takes
 * anything: lib/terrain/hotbarSlots.ts, store/hotbarPlace.ts).
 *
 * With a shard, an item, a seed or a blueprint in hand in MAIN (TERRAIN, first
 * person), the thing ghosts where PLACE would put it: on the face of the block
 * the cross meets within HELD_REACH gibsons, or at arm's length in open air
 * (scene/TerrainLayer.tsx aimHeld). Past HELD_REACH nothing is drawn: the
 * crosshair rings amber and the line over the hotbar says why
 * (terrain/TerrainView.tsx).
 *
 * A shard ghosts as itself, see-through with thin edges and no bloom, at the
 * size its deploy starts at (its own unit), drawn where the deploy will put it
 * once PLACE puts the build cursor on that gibson (ShardGhost's rule: the
 * centre of the cell, lib/space.ts itemCentre). Anything else ghosts as a
 * small outlined gibson with its name over it, as BUILD's ghost names a key,
 * a sound or a seed. Nothing is drawn while a deploy is lined up: BUILD's own
 * ghost (ShardGhost) takes over there.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial } from 'three'
import { useTerrain } from '../store/useTerrain'
import { useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { heldAim, resolveHeld, useHeldAim } from '../store/hotbarPlace'
import { heldInHand } from '../lib/terrain/hotbarSlots'
import { itemCentre, type ViewAxes } from '../lib/space'
import { ShardMesh } from './ShardMesh'
import { WorldLabel } from './WorldLabel'
import { NO_BLOOM_BLEND } from './shardFaces'

/** The ghost's line colour: the deploy ghost's gold, as BUILD names what it places. */
const GHOST_GOLD = '#ffd27d'

const CUBE = new EdgesGeometry(new BoxGeometry(1, 1, 1))

export function HeldGhost({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const terrain = useTerrain((s) => s.active)
  const entry = useTerrain((s) => heldInHand(s.inventory))
  const aiming = useHeldAim((s) => s.state === 'ok')
  const lined = useShards((s) => s.pending !== null)
  const shard = useWorkshop((s) => (entry?.kind === 'shard' ? s.shards.find((x) => x.id === entry.id) ?? null : null))
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const group = useRef<Group>(null)
  const line = useMemo(() => Object.assign(new LineBasicMaterial({ color: GHOST_GOLD, transparent: true, opacity: 0.85, depthWrite: false }), NO_BLOOM_BLEND), [])
  const scale = useMemo(() => {
    if (!shard) return 1
    const exp = (shard.unit ?? 0) - scaleExp
    return exp >= 0 ? Number(1n << BigInt(exp)) : 1 / Number(1n << BigInt(-exp))
  }, [shard, scaleExp])

  // Where it lands, read from the aim each frame, as the cursor cube rides the cursor: no React commit per step.
  const landingAt = (): [number, number, number] => {
    const at = heldAim.at
    const st = useCyberspace.getState()
    return at ? itemCentre(at, alignedOrigin(st.anchor, st.scaleExp), st.scaleExp, axes) : [0, 0, 0]
  }
  useFrame(() => {
    const g = group.current
    if (!g) return
    const b = landingAt()
    g.position.set(b[0], b[1], b[2])
  })

  if (!terrain || !entry || !aiming || lined) return null
  const name = resolveHeld(entry).name
  return (
    <>
      <group ref={group}>
        {shard && Number.isFinite(scale)
          ? <ShardMesh shard={shard} scale={scale} ghost headlamp world noBloom edges />
          : <lineSegments geometry={CUBE} material={line} renderOrder={6} />}
      </group>
      <WorldLabel text={name} color={GHOST_GOLD} follow={landingAt} align="center" px={12} opacity={0.6} offsetPx={[0, -18]} />
    </>
  )
}
