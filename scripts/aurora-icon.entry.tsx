/**
 * aurora-icon.entry.tsx - the page side of scripts/aurora-icon.mjs: draws the Aurora's hotbar picture
 * (src/assets/aurora.png) from the Aurora's own model, the Sky Projector (src/lib/aurora/auroraModel.ts; owner,
 * 2026-12-18), the way the Swarm Pod's is drawn (scripts/swarm-pod-icon.entry.tsx: ThumbStage's light and framing,
 * ShardMesh lit), on nothing. A three-quarter view from above, close on the dish and its crystal, so the machine fills
 * the slot as the Hex Hive does; its ribbons of light run up to the picture's top edge. Drawn four times over and
 * brought down, so its edges are smooth. Served by the dev server as /scripts/aurora-icon.entry.tsx; nothing in the
 * app loads it.
 */
import '../src/store/useMutes'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { ShardModel } from 'sno-core/shards'
import { auroraModel } from '../src/lib/aurora/auroraModel'
import { prizeGeometry } from '../src/lib/blueprint/prizeViews'
import { ShardMesh } from '../src/scene/ShardMesh'
import { ShardLights } from '../src/scene/shardLight'
import { framedDistance, holdInClip } from '../src/scene/ThumbStage'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
const W = window as unknown as { __icon?: string; __err?: string }
/** The picture's side, px, as the Compiler's head is; and how many times over it is drawn. */
const SIZE = num('size', 192), OVER = 4
/** Where the eye is from the model's middle (a direction), how close (1: the whole model framed), and the picture's middle moved (model units, right and up on the screen). */
const DIR = (q.get('dir') ?? '0.8,0.42,0.6').split(',').map(Number) as [number, number, number]
const CLOSE = num('k', 0.66)
/** How far the machine is lifted in the picture, in its own units: its feet just inside the bottom edge, its ribbons of light running out of the top. */
const RAISE = num('up', 0.45)
const FOV = 30

interface Bounds { centre: [number, number, number]; reach: number }

async function bounds(m: ShardModel): Promise<Bounds> {
  const p = (await prizeGeometry(m)).positions
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[i + k]!); hi[k] = Math.max(hi[k]!, p[i + k]!) }
  const centre = [0, 1, 2].map((k) => (lo[k]! + hi[k]!) / 2) as [number, number, number]
  let reach = 0
  for (let i = 0; i < p.length; i += 3) reach = Math.max(reach, Math.hypot(p[i]! - centre[0], p[i + 1]! - centre[1], p[i + 2]! - centre[2]))
  return { centre, reach }
}

/** Brought down by halves, so every pixel of the big drawing counts. */
function small(big: HTMLCanvasElement): string {
  let from = big
  for (let s = big.width / 2; s >= SIZE; s /= 2) {
    const c = document.createElement('canvas')
    c.width = c.height = s
    const g = c.getContext('2d')!
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(from, 0, 0, s, s)
    from = c
  }
  return from.toDataURL('image/png')
}

function Stage({ m, b }: { m: ShardModel; b: Bounds }): JSX.Element {
  const { camera, gl } = useThree()
  const frames = useRef(0)
  useEffect(() => {
    const d = framedDistance(b.reach, FOV) * CLOSE
    const l = Math.hypot(DIR[0], DIR[1], DIR[2])
    camera.position.set((d * DIR[0]) / l, (d * DIR[1]) / l, (d * DIR[2]) / l)
    camera.lookAt(0, 0, 0)
    holdInClip(camera as never, d, b.reach)
    camera.updateProjectionMatrix()
  }, [camera, b])
  // Its parts are in after a few frames; the picture is taken then.
  useFrame(() => { if (++frames.current === 40) W.__icon = small(gl.domElement) })
  return <group position={[-b.centre[0], -b.centre[1] + RAISE, -b.centre[2]]}><ShardMesh shard={m} world={false} lit still /></group>
}

async function main(): Promise<void> {
  const m = await auroraModel()
  if (!m) throw new Error('the Aurora\'s model did not read')
  const b = await bounds(m)
  const root = document.createElement('div')
  root.style.cssText = `width:${SIZE * OVER}px;height:${SIZE * OVER}px`
  document.body.appendChild(root)
  createRoot(root).render(
    <Canvas dpr={1} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }} camera={{ fov: FOV, near: 0.01, far: 1000 }}>
      <ShardLights />
      <Stage m={m} b={b} />
    </Canvas>,
  )
}
main().catch((e: unknown) => { W.__err = String((e as Error)?.stack ?? e) })
