/**
 * PracticePage.tsx - `?live=practice` on a preview: two practice people move
 * past you, and one button swaps how they are drawn, TODAY's way or the NEW
 * one, on the same movement, clock and network (practice.ts). Nobody on it is
 * real and nothing it makes leaves the page.
 *
 * The camera stays where it is and turns as you drag it. Swapping never
 * restarts anything: both are always drawn, and one of them is hidden.
 */

import './noConnections'
// Before anything compiles a material, as the app does it.
import '../scene/radialFog'
import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import ReactDOM from 'react-dom/client'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, type Group, type PerspectiveCamera } from 'three'
import '../styles.css'
import './practice.css'
import { DOING_WORDS } from './words'
import { placeCentre } from '../lib/space'
import type { ShipState } from '../lib/live/message'
import { drawnAvatars } from '../lib/targets'
import { BlackSun } from '../scene/BlackSun'
import { OtherAvatar } from '../scene/OtherAvatar'
import { HeldThing, drawsItem } from '../scene/live/HeldThing'
import { ShipBody } from '../scene/live/ShipBody'
import { liveTurn } from '../scene/live/livePlace'
import { useAvatars } from '../store/useAvatars'
import { useCyberspace } from '../store/useCyberspace'
import { BOXES, STAGE, type Box } from './course'
import type { Quality } from './link'
import { Practice, type Practised } from './practice'
import { practiceAvatar } from './practiceAvatar'

const COLORS = ['#38e1ff', '#ffb84d'] as const
const RGB: ReadonlyArray<[number, number, number]> = [[0.22, 0.88, 1], [1, 0.68, 0.24]]
const key = (n: number, side: 'today' | 'live'): string => `practice-${side}-${n}`

/** The practice people wear their own shape, and nobody asks a relay for another. */
function dress(): void {
  const shards = { ...useAvatars.getState().shards }, asked = { ...useAvatars.getState().asked }
  RGB.forEach((c, n) => {
    for (const side of ['today', 'live'] as const) { shards[key(n, side)] = practiceAvatar(key(n, side), c); asked[key(n, side)] = Number.MAX_SAFE_INTEGER }
  })
  useAvatars.setState({ shards, asked })
}

// ---------- The stage ----------

const FLOOR = { x: [-120, 120], z: [-60, 240], step: 4 } as const

function floorLines(): BufferGeometry {
  const p: number[] = []
  // In short pieces: fog is worked out at a line's ends, and one long line has both of its ends deep in it.
  const { x: [x0, x1], z: [z0, z1], step } = FLOOR
  for (let x = x0; x <= x1; x += step) for (let z = z0; z < z1; z += step) p.push(x, 0, -z, x, 0, -z - step)
  for (let z = z0; z <= z1; z += step) for (let x = x0; x < x1; x += step) p.push(x, 0, -z, x + step, 0, -z)
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
  return g
}

function Block({ box }: { box: Box }): JSX.Element {
  const [w, h, d] = [0, 1, 2].map((k) => box.max[k] - box.min[k])
  const solid = useMemo(() => new BoxGeometry(w, h, d), [w, h, d])
  const edges = useMemo(() => new EdgesGeometry(solid), [solid])
  return (
    <group position={[(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, -(box.min[2] + box.max[2]) / 2]}>
      <mesh geometry={solid}><meshBasicMaterial color="#0a1a26" polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} /></mesh>
      <lineSegments geometry={edges}><lineBasicMaterial color="#2c8fae" toneMapped={false} /></lineSegments>
    </group>
  )
}

/** Gibsons from the stage's corner, x right, y up and z ahead, in the scene: a render cell is a gibson, drawn about its middle. */
function Stage(): JSX.Element {
  const lines = useMemo(floorLines, [])
  return (
    <group position={[-0.5, -0.5, 0.5]}>
      <lineSegments geometry={lines}><lineBasicMaterial color="#12384a" toneMapped={false} /></lineSegments>
      {BOXES.map((b, i) => <Block key={i} box={b} />)}
    </group>
  )
}

// ---------- The camera ----------

/** Where you stand: behind the start, a little above, and looking down the stage. */
const EYE: [number, number, number] = [-0.5, 9.5, 17.5]
const look = { yaw: 0, pitch: -0.27 }

function Eye(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  useEffect(() => {
    // An upright phone sees as far to each side as it can without the edges stretching.
    camera.fov = size.width < size.height ? 74 : 52
    camera.updateProjectionMatrix()
  }, [camera, size])
  useFrame(() => {
    camera.position.set(...EYE)
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ')
  }, -1)
  return null
}

/** Draws the frame, last of all. The black sun is placed late in it (a frame hook past 0), and with one of those three draws nothing by itself. */
function Draw(): null {
  useFrame(({ gl, scene, camera }) => { gl.render(scene, camera) }, 1)
  return null
}

function useLookDrag(): { onPointerDown: (e: Press) => void; onPointerMove: (e: Press) => void; onPointerUp: (e: Press) => void; onPointerCancel: (e: Press) => void } {
  const from = useRef<{ id: number; x: number; y: number } | null>(null)
  const end = (e: Press): void => { if (from.current?.id === e.pointerId) from.current = null }
  return {
    onPointerDown: (e) => { if (!from.current) { from.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) } },
    onPointerMove: (e) => {
      const f = from.current
      if (!f || f.id !== e.pointerId) return
      const k = 2.2 / Math.min(window.innerWidth, window.innerHeight)
      look.yaw += (e.clientX - f.x) * k
      look.pitch = Math.min(1.2, Math.max(-1.3, look.pitch + (e.clientY - f.y) * k))
      f.x = e.clientX; f.y = e.clientY
    },
    onPointerUp: end,
    onPointerCancel: end,
  }
}

// ---------- The people ----------

/** The ship, and what is held, of a drawn avatar: they go where it goes. */
function Carried({ n, side, one }: { n: number; side: 'today' | 'live'; one: Practised }): JSX.Element {
  const group = useRef<Group>(null)
  const seat = useRef(0)
  const ship = useRef<ShipState | null>(null)
  useFrame((_, delta) => {
    const g = group.current, body = drawnAvatars[key(n, side)]
    if (!g || !body?.parent) return
    g.position.copy(body.parent.position)
    if (side === 'live') { liveTurn(one.viewer.drawn.turn, useCyberspace.getState().axes(), 'path', g.quaternion); return }
    g.quaternion.copy(body.quaternion)
    // TODAY nothing says somebody is in a ship. It is drawn here as if their last movement action did.
    seat.current = Math.min(1, Math.max(0, seat.current + (one.today.ship ? delta : -delta) / 0.4))
    if (one.today.ship) ship.current = one.today.ship
    seats[n] = seat.current
  })
  return (
    <group ref={group}>
      <ShipBody kind="skiff" read={() => (side === 'live' ? { ship: one.viewer.drawn.ship, size: one.viewer.drawn.shipSize, opacity: one.viewer.drawn.opacity } : { ship: ship.current, size: seat.current, opacity: 1 })} />
      {side === 'live' && <HeldThing read={() => ({ item: one.viewer.drawn.size > 0.5 ? one.viewer.drawn.item : '', size: one.viewer.drawn.itemSize * one.viewer.drawn.size * (one.viewer.drawn.opacity > 0.5 ? 1 : 0) })} />}
    </group>
  )
}
/** How far into the ship TODAY's drawing has each of them, 0 to 1. */
const seats = [0, 0]

function Person({ n, one, fresh }: { n: number; one: Practised; fresh: boolean }): JSX.Element {
  const axes = useCyberspace((s) => s.axes())
  const place = useMemo(() => (p: Parameters<typeof placeCentre>[0]) => placeCentre(p, STAGE, 0, axes), [axes])
  const t = one.today
  const common = { color: COLORS[n], place, center: place(t.position), position: t.position, label: '', labelOpacity: 0, tappable: false } as const
  return (
    <>
      <group visible={!fresh}>
        <OtherAvatar {...common} pubkey={key(n, 'today')} movedAt={t.at} movedKind={t.kind} spawned={t.kind === 'spawn'} size={() => 1 - seats[n]} />
        <Carried n={n} side="today" one={one} />
      </group>
      <group visible={fresh}>
        <OtherAvatar {...common} pubkey={key(n, 'live')} live={one.viewer.drawn} />
        <Carried n={n} side="live" one={one} />
      </group>
    </>
  )
}

function People({ practice, fresh, onDoing }: { practice: Practice; fresh: boolean; onDoing: (words: string[]) => void }): JSX.Element {
  // Drawn again when a chain event arrives, as presence does: that is what TODAY moves by.
  const [, again] = useState(0)
  const seen = useRef({ at: 0, todays: 0, words: '' })
  useFrame(() => {
    const now = performance.now(), s = seen.current
    const dt = s.at === 0 ? 0 : now - s.at
    s.at = now
    // A page that was away takes up where it was: the practice stood still with it.
    practice.step(dt > 1_500 ? 16 : dt)
    const todays = practice.people.reduce((sum, p) => sum + p.todays, 0)
    if (todays !== s.todays) { s.todays = todays; again((v) => v + 1) }
    const words = practice.people.map((_, n) => DOING_WORDS[practice.doing(n).doing])
    if (words.join() !== s.words) { s.words = words.join(); onDoing(words) }
  }, -2)
  return <>{practice.people.map((p, n) => <Person key={n} n={n} one={p} fresh={fresh} />)}</>
}

// ---------- The page ----------

function Choice<T extends string>({ name, big, options, value, onPick }: { name: string; big?: boolean; options: ReadonlyArray<readonly [T, string]>; value: T; onPick: (v: T) => void }): JSX.Element {
  return (
    <div className={`practice-choice hudplate chamfered${big ? ' practice-choice--big' : ''}`} role="radiogroup" aria-label={name}>
      {!big && <span className="practice-choice__name">{name}</span>}
      {options.map(([v, words]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={`practice-choice__one chamfer-clip${v === value ? ' is-on' : ''}`} onClick={() => onPick(v)}>{words}</button>
      ))}
    </div>
  )
}

function PracticePage(): JSX.Element {
  const practice = useMemo(() => new Practice({ knows: drawsItem }), [])
  const [drawing, setDrawing] = useState<'today' | 'new'>('new')
  const [quality, setQuality] = useState<Quality>('good')
  const [doing, setDoing] = useState<string[]>([])
  const axes = useCyberspace((s) => s.axes())
  const drag = useLookDrag()
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __practice?: unknown }).__practice = practice }, [practice])
  return (
    <div className="practice">
      <div className="practice__view" {...drag}>
        <Canvas dpr={[1, 1.75]} camera={{ fov: 60, near: 0.1, far: 6_000, position: EYE }} gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}>
          <color attach="background" args={['#05070d']} />
          <fog attach="fog" args={['#05070d', 30, 170]} />
          <Eye />
          <BlackSun axes={axes} />
          <Stage />
          <People practice={practice} fresh={drawing === 'new'} onDoing={setDoing} />
          <Draw />
        </Canvas>
      </div>
      <div className="practice__who hudplate chamfered" aria-live="off">
        {doing.map((words, n) => <span key={n} className="practice__doing"><i style={{ background: COLORS[n] }} />{words}</span>)}
      </div>
      <div className="practice__controls">
        <Choice name="NETWORK" options={[['good', 'GOOD'], ['bad', 'BAD']]} value={quality} onPick={(q) => { practice.setQuality(q); setQuality(q) }} />
        <Choice name="How others are drawn" big options={[['today', 'TODAY'], ['new', 'NEW']]} value={drawing} onPick={setDrawing} />
      </div>
    </div>
  )
}

dress()
ReactDOM.createRoot(document.getElementById('root')!).render(<PracticePage />)
