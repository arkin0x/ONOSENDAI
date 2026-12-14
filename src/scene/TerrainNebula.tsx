/**
 * TerrainNebula.tsx - the terrain's nebulas: a cloud wherever terrain K is
 * extreme, blue at low K and red at high K (arkinox, 2026-12-14), drawn from
 * the same volume of K the terrain dots draw (ShaderPointField), at every
 * zoom, with no surveying. The tiers, the puffs and the shaders are in
 * scene/nebulaPuffs.ts; this draws them, behind the Settings switch
 * Nebulas (store/useLayers.ts).
 *
 * Two steps a frame, and nothing at all while the volume holds no extreme
 * cell:
 *
 * 1. Just before the composer draws the frame (NEBULA_PRIORITY), the puffs
 *    are added into a small buffer, a quarter of the view's width and height,
 *    from the frame's own camera. The puffs live in the scene where the dots
 *    do, on a layer of their own (NEBULA_LAYER) that the main view never
 *    draws, so they move with the window exactly as the dots do.
 * 2. In the frame itself, before anything else is drawn (NEBULA_ORDER, first
 *    in the opaque queue), that buffer is laid over the part of the screen
 *    the volume covers. Everything else then draws over it: shards, avatars,
 *    the cursor, the hX boxes and the dots all keep their own colours, and
 *    the cloud is never in front of any of them. Its alpha is a mark too
 *    small for the bloom to see (worldBloom.tsx), so the cloud is the colour
 *    it was made as on every screen and the bloom stays as it was.
 *
 * Measured against the other ways (puffs drawn at full size; a raymarch of
 * the volume) in the PR: at a phone's 390x844 the buffer keeps the worst
 * cloud found, a whole view of it, to about a sixteenth of the pixels.
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { InstancedBufferAttribute, InstancedBufferGeometry, type Camera, type Mesh, type ShaderMaterial } from 'three'
import { VOLUME_RADIUS, VOLUME_SIZE, type TerrainVolume } from '../hooks/useTerrainVolume'
import type { ViewWindow } from '../hooks/useViewWindow'
import { UNKNOWN } from '../lib/terrainUnknown'
import { stepFor, type Position, type ViewAxes } from '../lib/space'
import { bornAt } from './ShaderPointField'
import { useCyberspace } from '../store/useCyberspace'
import { buildNebulaPuffs, PUFF_STRIDE, type NebulaBirths } from './nebulaPuffs'
import { disposeNebulaRig, drawNebulaBuffer, NEBULA_LAYER, NEBULA_ORDER, NEBULA_PRIORITY, newNebulaRig, QUAD } from './nebulaDraw'

/** Births by cell, kept across rebuilds and landings exactly as the dots keep theirs (ShaderPointField). */
let births: NebulaBirths | null = null
let spareBirths: Float32Array | null = null
let birthRef: { origin: Position; scaleExp: number; axes: ViewAxes } | null = null

/** A volume with everything the puffs are built from. */
function wholeVolume(v: Partial<TerrainVolume> | null | undefined): v is TerrainVolume {
  return !!v && typeof v.scaleExp === 'number' && !!v.values && v.values.length === VOLUME_SIZE ** 3 && !!v.centre && !!v.axes
}

/** The puffs of a volume as instanced geometry, with each cell's birth carried over from the last volume. */
export function nebulaGeometry(volume: TerrainVolume): { geometry: InstancedBufferGeometry; count: number } | null {
  // Not a whole volume (one still being made, or a test's stand-in): nothing to draw rather than a throw.
  if (!wholeVolume(volume)) return null
  const N = VOLUME_SIZE
  const { values } = volume
  const now = performance.now() / 1000
  if (!birthRef || birthRef.scaleExp !== volume.scaleExp || birthRef.axes !== volume.axes) {
    birthRef = { origin: volume.centre, scaleExp: volume.scaleExp, axes: volume.axes }
  }
  const step = stepFor(volume.scaleExp)
  const at = [volume.axes.right, volume.axes.up, volume.axes.out].map(
    (a) => Number((volume.centre[a.axis] - birthRef!.origin[a.axis]) / step) * a.dir,
  ) as [number, number, number]
  const last = births
  const next = spareBirths && spareBirths.length === N * N * N && spareBirths !== last?.birth ? spareBirths : new Float32Array(N * N * N)
  next.fill(NaN)
  for (let depth = 0; depth < N; depth++) {
    for (let row = 0; row < N; row++) {
      for (let col = 0; col < N; col++) {
        const i = (depth * N + row) * N + col
        if (values[i] === UNKNOWN) continue
        const was = bornAt(last, at, col, row, depth, N)
        next[i] = Number.isNaN(was) ? now : was
      }
    }
  }
  spareBirths = last?.birth ?? null
  births = { at, birth: next }

  const built = buildNebulaPuffs(volume, (i) => next[i])
  const geometry = new InstancedBufferGeometry()
  // Its own copy of the quad: disposing a geometry deletes its attributes' buffers, and the composite keeps QUAD.
  geometry.setAttribute('position', QUAD.getAttribute('position').clone())
  geometry.setIndex(QUAD.getIndex()!.clone())
  geometry.setAttribute('aPuff', new InstancedBufferAttribute(built.puff.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  geometry.setAttribute('aLook', new InstancedBufferAttribute(built.look.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  geometry.instanceCount = built.count

  // Lets the browser verifier read what was built.
  if (import.meta.env.DEV) {
    ;(window as unknown as { __nebula?: unknown }).__nebula = { puffs: built.count, merged: built.merged, cells: built.cells.slice() }
  }
  return { geometry, count: built.count }
}

interface Props {
  volume: TerrainVolume
  win: ViewWindow
}

export function TerrainNebula({ volume, win }: Props): JSX.Element | null {
  const puffsRef = useRef<Mesh>(null)
  const compositeRef = useRef<Mesh>(null)

  const built = useMemo(() => nebulaGeometry(volume), [volume])
  useEffect(() => () => built?.geometry.dispose(), [built])

  const rig = useMemo(() => newNebulaRig(VOLUME_RADIUS), [])
  useEffect(() => () => disposeNebulaRig(rig), [rig])

  // On their own layer, which only the nebula's own draw turns on.
  useLayoutEffect(() => { puffsRef.current?.layers.set(NEBULA_LAYER) }, [built])

  useFrame((state) => {
    const puffs = puffsRef.current
    const composite = compositeRef.current
    if (!puffs || !composite || !built) return
    drawNebulaBuffer(rig, state.gl, state.camera, state.clock.elapsedTime, puffs, composite, built.count, useCyberspace.getState().walking)
  }, NEBULA_PRIORITY)

  // Shown in the view the buffer was drawn for and nowhere else (a portal's camera sees nothing of it).
  const onBeforeRender = useMemo(() => (_r: unknown, _s: unknown, camera: Camera): void => {
    const m = compositeRef.current?.material as ShaderMaterial | undefined
    if (m?.uniforms?.uOn) m.uniforms.uOn.value = camera === rig.drawnFor ? 1 : 0
  }, [rig])

  if (!built) return null
  return (
    <group position={[win.right, win.up, win.out]}>
      <mesh
        ref={puffsRef}
        geometry={built.geometry}
        frustumCulled={false}
        raycast={() => {}}
        name="terrain-nebula-puffs"
      />
      <mesh
        ref={compositeRef}
        geometry={QUAD}
        frustumCulled={false}
        renderOrder={NEBULA_ORDER}
        visible={false}
        raycast={() => {}}
        onBeforeRender={onBeforeRender}
        name="terrain-nebula"
      />
    </group>
  )
}

/** For the tests: what the module keeps between builds. */
export function resetNebulaBirths(): void {
  births = null
  spareBirths = null
  birthRef = null
}
