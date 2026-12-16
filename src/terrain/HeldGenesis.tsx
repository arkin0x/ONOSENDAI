/**
 * HeldGenesis.tsx - the Genesis shard in your hand in TERRAIN, drawn as the placed one is (owner, 2026-12-16, of the
 * preview: "a placed genesis shard block looks great but the one I'm holding doesn't look the same - please fix that").
 *
 * Every other carried block is a CSS cube of its tile pictures (TerrainView.tsx HeldBlock). The Genesis shard's gold
 * strips reflect the world's sky and the black sun, which a picture cannot, so in hand it is the placed block itself:
 * one block meshed as a chunk is (lib/terrain/mesh.ts meshChunk) and drawn with the terrain's own material
 * (terrain/terrainMaterial.ts makeTerrainMaterial), the white facets glowing, the strips gilded with the hyperspace
 * blocks' gold, pixel for pixel as placed, and the world's own bloom over it (workshop/benchBloom.tsx), so the facets
 * glow and the strips never bloom, as placed.
 *
 * Its canvas sits where a Quarry Charge's does, and lives as that one does (HeldCharge.tsx): the carried block's box,
 * the same tilt, sway and dip; mounted by TerrainView while you own one and only hidden for another slot, its canvas
 * kept a while hidden (scene/canvasKeep.ts), so a pass of the wheel over the slot makes no WebGL context again
 * (review of #1288). That canvas has a camera of its own that never turns, so the gold's sky frame is this
 * material's own: GOLD_SKY_FRAME times the world camera's turn (lib/cameraPose.ts), so the gold turns with your look
 * as a placed block's does and the black sun stands where it stands in the world. It draws only while shown, and
 * then only when the world camera turns, the sky's frame or a layer changes (heldFollow). Its gold sky is a texture
 * of its own (goldEnv.ts makeGoldEnv), disposed with it, so a renderer let go leaves nothing on the shared one.
 */

import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Matrix3, Matrix4, Quaternion } from 'three'
import { heldDpr } from '../scene/renderBudget'
import { useCanvasKept } from '../scene/canvasKeep'
import { cameraPose } from '../lib/cameraPose'
import { GOLD_SKY_FRAME, makeGoldEnv } from '../scene/goldEnv'
import { BenchBloom } from '../workshop/benchBloom'
import { FLOATS_PER_VERTEX, meshChunk } from '../lib/terrain/mesh'
import { tileTable } from '../lib/terrain/blocks'
import type { Inventory } from '../lib/terrain/terrainDb'
import { useLayers } from '../store/useLayers'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { DIP_MS, useThrottledBump } from './heldDip'
import { GOLD_BLOCK_ID, makeTerrainMaterial, type TerrainMaterial } from './terrainMaterial'
import { HELD_FOV, LEAN, TILT, TURN, heldChargeFit } from './HeldCharge'

/** Whether the chosen slot is a Genesis shard you have one of: then it is in hand. */
export function genesisInHand(inv: Pick<Inventory, 'hotbar' | 'slot' | 'counts'>): boolean {
  const id = inv.hotbar[inv.slot]
  return id === GOLD_BLOCK_ID && (inv.counts[id] ?? 0) > 0
}

/** One block, its corner at the origin. */
const BLOCK = { min: [0, 0, 0], max: [1, 1, 1] } as const
const FIT = heldChargeFit(BLOCK)
/** Render units per gibson for the material: the lamp and the fog read the eye's distance in blocks, so the held block is lit as one about this near. */
const HELD_UNIT = FIT.depth / 1.5

/** The Genesis shard as one block on its own, meshed as a chunk is: its six faces, each with the tile a placed one has. */
export function heldGenesisGeometry(): BufferGeometry {
  const blocks = new Uint8Array(32 * 32 * 32)
  blocks[0] = GOLD_BLOCK_ID
  const m = meshChunk(blocks, [null, null, null, null, null, null], tileTable())
  const geo = new BufferGeometry()
  const ib = new InterleavedBuffer(m.vertices, FLOATS_PER_VERTEX)
  geo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0))
  geo.setAttribute('tile', new InterleavedBufferAttribute(ib, 1, 3))
  geo.setAttribute('face', new InterleavedBufferAttribute(ib, 1, 4))
  geo.setIndex(new BufferAttribute(m.indices, 1))
  geo.computeBoundingSphere()
  return geo
}

/**
 * The terrain's material for the held block, its gold's sky frame its own (heldSkyFrame): the canvas's camera never
 * turns, so a ray in it is turned by the world camera's turn into the world's render space, then into cyberspace's
 * frame as every gold is (GOLD_SKY_FRAME).
 */
export function heldGenesisMaterial(): TerrainMaterial & { frame: Matrix3 } {
  const made = makeTerrainMaterial()
  const frame = new Matrix3()
  const sky = makeGoldEnv()
  for (const m of [made.material, made.clearMaterial]) {
    m.uniforms.goldSkyFrame = { value: frame }
    m.uniforms.goldEnvMap = { value: sky }
  }
  heldSkyFrame(cameraPose, frame)
  return { ...made, frame, dispose: () => { made.dispose(); sky.dispose() } }
}

const turn = new Matrix3()
const turn4 = new Matrix4()
/** The held block's sky frame now: GOLD_SKY_FRAME times the world camera's turn `pose`. */
export function heldSkyFrame(pose: Quaternion, out: Matrix3): Matrix3 {
  turn.setFromMatrix4(turn4.makeRotationFromQuaternion(pose))
  return out.multiplyMatrices(GOLD_SKY_FRAME, turn)
}

/**
 * The held canvas's redraws: tick() once a frame while shown. It draws (heldSkyFrame, then invalidate) only when
 * something changed (the world camera's turn, the sky's frame, or a layer: dirty()) and the canvas can be seen
 * (`visible`: the bag open or the pad put away hide it with CSS); a change while unseen waits until it is seen.
 */
export function heldFollow(frame: Matrix3, invalidate: () => void, visible: () => boolean): { tick: () => void; dirty: () => void } {
  const pose = new Quaternion(0, 0, 0, 0)
  const sky = new Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0)
  let stale = true
  return {
    dirty: () => { stale = true },
    tick: () => {
      if (!pose.equals(cameraPose) || !sky.equals(GOLD_SKY_FRAME)) { pose.copy(cameraPose); sky.copy(GOLD_SKY_FRAME); stale = true }
      if (!stale || !visible()) return
      stale = false
      heldSkyFrame(cameraPose, frame)
      invalidate()
    },
  }
}

/** Whether the box can be seen: not hidden by its own style or by the page's (the bag open, the pad put away). */
function seen(el: unknown): boolean {
  if (typeof Element === 'undefined' || !(el instanceof Element)) return true
  return getComputedStyle(el).visibility !== 'hidden'
}

/** Runs heldFollow while shown, never while hidden. */
function Follow({ made, shown, box }: { made: ReturnType<typeof heldGenesisMaterial>; shown: boolean; box: { current: unknown } }): null {
  const invalidate = useThree((s) => s.invalidate)
  const glow = useLayers((l) => l.glow)
  const shading = useLayers((l) => l.blockShading)
  const headlamp = useLayers((l) => l.headlamp)
  const follow = useMemo(() => heldFollow(made.frame, invalidate, () => seen(box.current)), [made, invalidate, box])
  useEffect(() => { made.setView(HELD_UNIT, glow, shading, headlamp); follow.dirty() }, [made, follow, glow, shading, headlamp])
  useEffect(() => {
    if (!shown) return
    follow.dirty()
    let raf = 0
    const loop = (): void => { follow.tick(); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [follow, shown])
  return null
}

function Held({ shown, box }: { shown: boolean; box: { current: unknown } }): JSX.Element {
  const made = useMemo(() => heldGenesisMaterial(), [])
  const geo = useMemo(() => heldGenesisGeometry(), [])
  useEffect(() => () => { geo.dispose(); made.dispose() }, [geo, made])
  return (
    <>
      <Follow made={made} shown={shown} box={box} />
      <group position={[0, 0, -FIT.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
        <group scale={FIT.scale}>
          <group position={[-FIT.centre[0], -FIT.centre[1], -FIT.centre[2]]}>
            <mesh geometry={geo} material={made.material} dispose={null} />
          </group>
        </group>
      </group>
      <BenchBloom />
    </>
  )
}

/**
 * The carried Genesis shard's canvas (TerrainView.tsx mounts it while you own one; HeldBlock draws only its glow).
 * Hidden in its place for another slot, its canvas kept (scene/canvasKeep.ts), as HeldCharge's is.
 */
export function HeldGenesis({ shown = true }: { shown?: boolean }): JSX.Element {
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const counts = useTerrain((s) => s.inventory.counts)
  // A dip each time what you carry changes by a mine or a place, as the carried block's (TerrainView.tsx HeldBlock).
  const dip = useThrottledBump(counts, DIP_MS)
  const kept = useCanvasKept(shown)
  const box = useRef<unknown>(null)
  return (
    <div ref={box as never} className={`terrain-held terrain-held--genesis${walking ? ' is-walking' : ''}`} aria-hidden style={shown ? undefined : { visibility: 'hidden' }}>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <div className="terrain-held-charge__view">
            {kept && (
            <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: false, premultipliedAlpha: true, stencil: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
              <Held shown={shown} box={box} />
            </Canvas>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
