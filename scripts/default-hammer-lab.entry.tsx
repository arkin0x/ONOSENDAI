/**
 * default-hammer-lab.entry.tsx - the page side of scripts/default-hammer-shots.mjs: the default hammer (a design
 * study, src/lib/blueprint/defaultHammerModel.ts) drawn by the app's own code, alone or beside the Compiler at one
 * scale. job=scene: the world's ShardMesh with its headlamp, glow and bloom on a plain ground. job=thumb: the hotbar
 * picture's way (ShardMesh lit, ShardLights), on nothing. Served by the dev server; nothing in the app loads it.
 * job=ground: a sketch of it lying where it fell, laid over a screenshot of TERRAIN (see View).
 * Query: show=hammer|compiler|both, dir=x,y,z (where the eye is), k (how close), at=x,y,z (what it looks at, in the
 * model's units from its middle), roll (degrees, the model turned in the picture), px, py.
 */
import '../src/store/useMutes'
import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { EffectComposer } from '@react-three/postprocessing'
import type { ShardModel } from 'sno-core/shards'
import { defaultHammerModel } from '../src/lib/blueprint/defaultHammerModel'
import { compilerModel } from '../src/lib/blueprint/compilerModel'
import { ShardMesh } from '../src/scene/ShardMesh'
import { ShardLights } from '../src/scene/shardLight'
import { WorldBloom, resolveColourOnly } from '../src/scene/worldBloom'
import { GlowWorldCanvas } from '../src/scene/PointBillboards'
import { headlampUniforms } from '../src/scene/headlamp'
import { framedDistance, holdInClip } from '../src/scene/ThumbStage'

const q = new URLSearchParams(location.search)
const W = window as unknown as Record<string, unknown>
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
const vec = (k: string, d: string): number[] => (q.get(k) ?? d).split(',').map(Number)
const SHOW = q.get('show') ?? 'hammer'
const THUMB = q.get('job') === 'thumb'
const FOV = num('fov', 34)

/** Each model's box in its own units (the Compiler's from its payload, the hammer's from its build). */
const BOX = { hammer: { lo: [-3.4, -5.7, -0.8], hi: [2.2, 5.2, 0.8] }, compiler: { lo: [-3.45, -7.95, -1.4], hi: [3.45, 6.8, 1.4] } } as const

interface Placed { m: ShardModel; at: [number, number, number] }

function Stage({ items, reach }: { items: Placed[]; reach: number }): JSX.Element {
  const { camera, gl } = useThree()
  const n = useRef(0)
  const dirn = useMemo(() => vec('dir', '0.5,0.3,0.8'), [])
  const look = useMemo(() => vec('at', '0,0,0'), [])
  useEffect(() => {
    const d = framedDistance(reach, FOV) * num('k', 1)
    const l = Math.hypot(dirn[0]!, dirn[1]!, dirn[2]!)
    camera.position.set(look[0]! + (d * dirn[0]!) / l, look[1]! + (d * dirn[1]!) / l, look[2]! + (d * dirn[2]!) / l)
    camera.lookAt(look[0]!, look[1]!, look[2]!)
    holdInClip(camera as never, d, reach * 2)
    camera.updateProjectionMatrix()
    headlampUniforms.uHeadlamp.value = 1
    headlampUniforms.uHeadlampReach.value = d * 1.6
  }, [camera, dirn, look, reach])
  useFrame(() => {
    n.current += 1
    if (n.current === 40) { W.__ready = true; if (THUMB) W.__png = gl.domElement.toDataURL('image/png') }
  })
  return (
    <group rotation={[(num('rx', 0) * Math.PI) / 180, (num('ry', 0) * Math.PI) / 180, (num('roll', 0) * Math.PI) / 180, 'YXZ']}>
      {items.map((it, i) => (
        <group key={i} position={it.at}><ShardMesh shard={it.m} world={!THUMB} lit={THUMB} still /></group>
      ))}
    </group>
  )
}

function View({ items, reach }: { items: Placed[]; reach: number }): JSX.Element {
  const px = num('px', 900), py = num('py', px)
  const bloom = useMemo(() => <WorldBloom />, [])
  if (q.get('job') === 'ground') {
    // A sketch of the hammer lying where it fell: the world's own drawing of it laid over a picture of TERRAIN (bg, a
    // real screenshot the shot script serves). Not the game: nothing drops a hammer yet.
    const gs = num('gs', 220)
    return (
      <div style={{ position: 'relative', width: px, height: py, background: `#05070d url(${q.get('bg') ?? '/__bg.png'}) center / cover` }}>
        <div style={{ position: 'absolute', left: num('gx', px / 2) - gs / 2, top: num('gy', py * 0.7) - gs / 2, width: gs, height: gs }}>
          <div style={{ position: 'absolute', left: '8%', right: '8%', top: '52%', height: '34%', background: 'radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 68%)' }} />
          <Canvas dpr={num('dpr', 2)} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false }} camera={{ fov: FOV, near: 0.01, far: 1000 }} style={{ position: 'absolute', inset: 0 }}>
            <ambientLight intensity={0.8} /><directionalLight position={[10, 10, 10]} intensity={1.2} />
            <GlowWorldCanvas><Stage items={items} reach={reach} /></GlowWorldCanvas>
            <EffectComposer ref={resolveColourOnly} stencilBuffer multisampling={4}>{bloom}</EffectComposer>
          </Canvas>
        </div>
      </div>
    )
  }
  return (
    <div style={{ width: px, height: py, background: THUMB ? 'transparent' : (q.get('bg') ?? 'radial-gradient(circle at 50% 55%, #2a2f36 0%, #14171c 75%)') }}>
      <Canvas dpr={num('dpr', 1)} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false }} camera={{ fov: FOV, near: 0.01, far: 1000 }}>
        {THUMB ? <ShardLights /> : <><ambientLight intensity={0.8} /><directionalLight position={[10, 10, 10]} intensity={1.2} /></>}
        {THUMB
          ? <Stage items={items} reach={reach} />
          : <GlowWorldCanvas><Stage items={items} reach={reach} /></GlowWorldCanvas>}
        {!THUMB && !q.has('nobloom') && <EffectComposer ref={resolveColourOnly} stencilBuffer multisampling={4}>{bloom}</EffectComposer>}
      </Canvas>
    </div>
  )
}

async function main(): Promise<void> {
  const hammer = SHOW !== 'compiler' ? await defaultHammerModel() : null
  const compiler = SHOW !== 'hammer' ? await compilerModel() : null
  if ((SHOW !== 'compiler' && !hammer) || (SHOW !== 'hammer' && !compiler)) throw new Error('a model was refused')
  const items: Placed[] = []
  let reach = 0
  const mid = (b: { lo: readonly number[]; hi: readonly number[] }): number[] => [0, 1, 2].map((k) => (b.lo[k]! + b.hi[k]!) / 2)
  if (SHOW === 'both') {
    // Side by side, their pommels on one line, the Compiler on the left: one scale.
    const gap = num('gap', 1.2)
    const cw = BOX.compiler.hi[0] - BOX.compiler.lo[0], hw = BOX.hammer.hi[0] - BOX.hammer.lo[0]
    const total = cw + gap + hw
    const cy = -(BOX.compiler.hi[1] - BOX.compiler.lo[1]) / 2
    items.push({ m: compiler!, at: [-total / 2 - BOX.compiler.lo[0], cy - BOX.compiler.lo[1], 0] })
    items.push({ m: hammer!, at: [-total / 2 + cw + gap - BOX.hammer.lo[0], cy - BOX.hammer.lo[1], 0] })
    reach = Math.hypot(total / 2, (BOX.compiler.hi[1] - BOX.compiler.lo[1]) / 2, 1.4)
  } else {
    const b = SHOW === 'compiler' ? BOX.compiler : BOX.hammer
    const c = mid(b)
    items.push({ m: (SHOW === 'compiler' ? compiler : hammer)!, at: [-c[0]!, -c[1]!, -c[2]!] })
    reach = Math.hypot((b.hi[0] - b.lo[0]) / 2, (b.hi[1] - b.lo[1]) / 2, (b.hi[2] - b.lo[2]) / 2)
  }
  createRoot(document.getElementById('root')!).render(<View items={items} reach={reach} />)
}
main().catch((e) => { W.__err = String((e as Error)?.stack ?? e) })
