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
 * Its canvas sits where a Quarry Charge's does (HeldCharge.tsx: the carried block's box, the same tilt, sway and
 * dip). That canvas has a camera of its own that never turns, so the gold's sky frame is this material's own:
 * GOLD_SKY_FRAME times the world camera's turn (lib/cameraPose.ts), so the gold turns with your look as a placed
 * block's does and the black sun stands where it stands in the world. It draws when the world camera turns or the
 * layers change, never otherwise.
 */

import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Matrix3, Matrix4, Quaternion } from 'three'
import { heldDpr } from '../scene/renderBudget'
import { useCanvasKept } from '../scene/canvasKeep'
import { cameraPose } from '../lib/cameraPose'
import { GOLD_SKY_FRAME } from '../scene/goldEnv'
import { BenchBloom } from '../workshop/benchBloom'
import { FLOATS_PER_VERTEX, meshChunk } from '../lib/terrain/mesh'
import { tileTable } from '../lib/terrain/blocks'
import { useLayers } from '../store/useLayers'
import { GOLD_BLOCK_ID, makeTerrainMaterial, type TerrainMaterial } from './terrainMaterial'
import { HELD_FOV, LEAN, TILT, TURN, heldChargeFit } from './HeldCharge'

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
  made.material.uniforms.goldSkyFrame = { value: frame }
  heldSkyFrame(cameraPose, frame)
  return { ...made, frame }
}

const turn = new Matrix3()
const turn4 = new Matrix4()
/** The held block's sky frame now: GOLD_SKY_FRAME times the world camera's turn `pose`. */
export function heldSkyFrame(pose: Quaternion, out: Matrix3): Matrix3 {
  turn.setFromMatrix4(turn4.makeRotationFromQuaternion(pose))
  return out.multiplyMatrices(GOLD_SKY_FRAME, turn)
}

/** Draws again when the world camera turns, the sky's frame changes or the layers do; never otherwise. */
function Follow({ made }: { made: ReturnType<typeof heldGenesisMaterial> }): null {
  const invalidate = useThree((s) => s.invalidate)
  const glow = useLayers((l) => l.glow)
  const shading = useLayers((l) => l.blockShading)
  const headlamp = useLayers((l) => l.headlamp)
  useEffect(() => { made.setView(HELD_UNIT, glow, shading, headlamp); invalidate() }, [made, glow, shading, headlamp, invalidate])
  const was = useMemo(() => ({ pose: new Quaternion(0, 0, 0, 0), sky: new Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0) }), [])
  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      if (!was.pose.equals(cameraPose) || !was.sky.equals(GOLD_SKY_FRAME)) {
        was.pose.copy(cameraPose); was.sky.copy(GOLD_SKY_FRAME)
        heldSkyFrame(cameraPose, made.frame)
        invalidate()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [made, was, invalidate])
  return null
}

function Held(): JSX.Element {
  const made = useMemo(() => heldGenesisMaterial(), [])
  const geo = useMemo(() => heldGenesisGeometry(), [])
  useEffect(() => () => { geo.dispose(); made.dispose() }, [geo, made])
  return (
    <>
      <Follow made={made} />
      <group position={[0, 0, -FIT.depth]} rotation={[TILT, TURN, LEAN, 'XYZ']}>
        <group scale={FIT.scale}>
          <group position={[-FIT.centre[0], -FIT.centre[1], -FIT.centre[2]]}>
            <mesh geometry={geo} material={made.material} />
          </group>
        </group>
      </group>
      <BenchBloom />
    </>
  )
}

/** The carried Genesis shard, in the carried block's box: TerrainView.tsx HeldBlock draws it in place of the CSS cube. */
export function HeldGenesis({ walking, dip }: { walking: boolean; dip: number }): JSX.Element {
  const kept = useCanvasKept(true)
  return (
    <div className={`terrain-held terrain-held--genesis${walking ? ' is-walking' : ''}`} aria-hidden>
      <div className={`terrain-held-charge__dip${dip ? (dip % 2 ? ' is-dip-a' : ' is-dip-b') : ''}`}>
        <div className="terrain-held-charge__sway">
          <div className="terrain-held-charge__view">
            {kept && (
            <Canvas dpr={heldDpr()} frameloop="demand" gl={{ alpha: true, antialias: false, premultipliedAlpha: true, stencil: true }} camera={{ fov: HELD_FOV, near: 0.05, far: 40, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}>
              <Held />
            </Canvas>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
