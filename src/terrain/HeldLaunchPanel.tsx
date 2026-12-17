/**
 * HeldLaunchPanel.tsx - the swarm pod in your hand while it is the chosen
 * slot: a covered launch panel (owner, 2026-12-16: "something like a covered
 * launch button"; his references held-ref-ignition-panel, held-ref-toggle-
 * cover-red and -open, style only, no lettering). A dark carbon plate with
 * chamfered corners and four bolts, a red translucent flip cover hinged over a
 * toggle, a small round arming light, a big red button in a glowing bezel.
 *
 * It moves with LAUNCH on the owner's timeline (lib/swarm/panelMotion.ts,
 * 2026-12-17): the lid flips open over half a second, at 1 s the toggle flips
 * on and the yellow light comes on, at 2 s the red button blinks, at 3 s the
 * salvo with the button pushed in and flashing with each missile; letting go
 * brings the lid down from wherever it was, the toggle off with it, the light
 * off and the button up. Its sounds are lib/swarm/swarmSound.ts's coverOpen,
 * armClick with the warm-up recording, and coverClose, played by
 * store/useSwarm.ts.
 *
 * Held where the carried block is (.terrain-held: the same corner, size, sway,
 * dip and hiding rules as the Quarry Charge's, HeldCharge.tsx). Its own canvas,
 * as every held thing has, so the world's bloom (scene/worldBloom.tsx) never
 * reaches it: its glow is two small additive halos, kept small. Low on
 * triangles (about 1.4k), all of it made once; its materials compile when the
 * slot is first chosen (the canvas mounts then). It draws every frame only
 * while LAUNCH is held or the cover is moving; at rest, once.
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { heldDpr } from '../scene/renderBudget'
import { useCanvasKept } from '../scene/canvasKeep'
import { missilesInHand } from '../store/useTerrain'
import { useSwarm } from '../store/useSwarm'
import { useWalk } from '../store/useWalk'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { PANEL_TIMING, PanelMotion, type PanelInput, type PanelPose } from '../lib/swarm/panelMotion'
import { panelTimingNow } from '../lib/swarm/swarmTuning'
import { preloadWarmUp } from '../lib/swarm/swarmSound'
import { HELD_FOV, VIEW_SHARE } from './HeldCharge'
import { placeCorner, placeHeld, placePanel, type Box } from '../lib/swarm/panelPlace'
import { HUD_LINE_UNDER } from './HudLine'

const FOV = HELD_FOV
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
const DEPTH = 4
/** Its tallest reach, in carried-block boxes, and its tilt toward you, turn and lean. */
const SHARE = 1.0
const TILT = -0.62
const TURN = -0.42
const LEAN = 0.1
/** The plate, model units: 1 wide, 1.36 tall. */
const W = 1, H = 1.36
const SCALE = (2 * DEPTH * HALF_TAN * SHARE) / VIEW_SHARE / H
/** Raised by about a third of the carried block's box, so the button and the cover clear the screen's bottom edge. */
const LIFT = (2 * DEPTH * HALF_TAN * 0.38) / VIEW_SHARE

/** A carbon weave, drawn once: a 2 by 2 twill of dark grey tows with a faint sheen. */
function carbonTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  if (!g) return null
  g.fillStyle = '#0b0c0e'
  g.fillRect(0, 0, 64, 64)
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const across = (x + y) % 2 === 0
    const grad = across ? g.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : g.createLinearGradient(0, y * 16, 0, y * 16 + 16)
    grad.addColorStop(0, '#15171a'); grad.addColorStop(0.5, '#2c3035'); grad.addColorStop(1, '#121417')
    g.fillStyle = grad
    g.fillRect(x * 16 + 1, y * 16 + 1, 14, 14)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(5, 7)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** A soft round glow, drawn once, for the halos. */
function haloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  if (!g) return null
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

/** A rectangle with its corners cut, centred, `w` by `h`, cut `k`. */
function chamfered(w: number, h: number, k: number): THREE.Shape {
  const s = new THREE.Shape()
  const x = w / 2, y = h / 2
  s.moveTo(-x + k, -y); s.lineTo(x - k, -y); s.lineTo(x, -y + k); s.lineTo(x, y - k)
  s.lineTo(x - k, y); s.lineTo(-x + k, y); s.lineTo(-x, y - k); s.lineTo(-x, -y + k); s.closePath()
  return s
}

/** The cover's outline, seen from above when shut: a tab, wide at the hinge, narrowing to a rounded lip. */
function coverShape(): THREE.Shape {
  const s = new THREE.Shape()
  s.moveTo(-0.14, 0); s.lineTo(0.14, 0); s.lineTo(0.12, -0.3)
  s.quadraticCurveTo(0.1, -0.38, 0.04, -0.39); s.lineTo(-0.04, -0.39)
  s.quadraticCurveTo(-0.1, -0.38, -0.12, -0.3); s.closePath()
  return s
}

interface Parts {
  plate: THREE.ExtrudeGeometry; carbon: THREE.MeshStandardMaterial; edge: THREE.MeshStandardMaterial
  steel: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial
  cover: THREE.ExtrudeGeometry; coverMat: THREE.MeshPhysicalMaterial
  buttonMat: THREE.MeshStandardMaterial; rimMat: THREE.MeshStandardMaterial; lightMat: THREE.MeshStandardMaterial
  haloRed: THREE.SpriteMaterial; haloAmber: THREE.SpriteMaterial
}

function makeParts(): Parts {
  const plate = new THREE.ExtrudeGeometry(chamfered(W, H, 0.12), { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, curveSegments: 1 })
  const cover = new THREE.ExtrudeGeometry(coverShape(), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 4 })
  const halo = haloTexture()
  return {
    plate,
    carbon: new THREE.MeshStandardMaterial({ map: carbonTexture(), color: '#ffffff', roughness: 0.38, metalness: 0.25 }),
    edge: new THREE.MeshStandardMaterial({ color: '#202327', roughness: 0.45, metalness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.28, metalness: 0.95 }),
    dark: new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.6, metalness: 0.4 }),
    cover,
    coverMat: new THREE.MeshPhysicalMaterial({ color: '#c0121b', roughness: 0.18, metalness: 0, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0.15, depthWrite: false }),
    buttonMat: new THREE.MeshStandardMaterial({ color: '#5a0508', emissive: '#ff2418', emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 }),
    rimMat: new THREE.MeshStandardMaterial({ color: '#3a3d42', emissive: '#ff3a24', emissiveIntensity: 0.1, roughness: 0.3, metalness: 0.85 }),
    lightMat: new THREE.MeshStandardMaterial({ color: '#4a2a08', emissive: '#ffb020', emissiveIntensity: 0, roughness: 0.2, toneMapped: false }),
    haloRed: new THREE.SpriteMaterial({ map: halo, color: '#ff3020', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }),
    haloAmber: new THREE.SpriteMaterial({ map: halo, color: '#ffa830', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }),
  }
}

/** Where things sit on the plate's face (z up out of it), model units. */
const FACE = 0.065
const TOGGLE: [number, number] = [0.14, 0.3]
const LIGHT: [number, number] = [-0.26, 0.36]
const BUTTON: [number, number] = [0, -0.27]
const BOLTS: Array<[number, number]> = [[-0.38, 0.56], [0.38, 0.56], [-0.38, -0.56], [0.38, -0.56]]

/** The cover's hinge, over the toggle, and its open swing (radians). */
const HINGE: [number, number] = [TOGGLE[0], TOGGLE[1] + 0.2]
const COVER_OPEN = 1.95
/** How far the button's cap sinks when pushed in for the salvo, model units: its top down to the bezel's rim. */
const PRESS_DEPTH = 0.042

function Panel({ parts, motion, still }: { parts: Parts; motion: PanelMotion; still: boolean }): JSX.Element {
  const cover = useRef<THREE.Group>(null)
  const lever = useRef<THREE.Group>(null)
  const haloB = useRef<THREE.Sprite>(null)
  const haloL = useRef<THREE.Sprite>(null)
  const cap = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const pose = useRef<PanelPose | null>(null)
  // One input and one pose, written every frame: a frame makes no object (review of #1301).
  const input = useRef<PanelInput>({ phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 0, reduced: false, timing: PANEL_TIMING })
  const out = useRef<PanelPose>({ state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0 })
  useFrame(() => {
    const st = useSwarm.getState()
    const i = input.current
    i.phase = st.phase; i.since = st.since; i.firingAt = st.firingAt; i.lastLaunchAt = st.lastLaunchAt; i.ammo = missilesInHand(); i.reduced = still; i.timing = panelTimingNow()
    const p = motion.step(i, performance.now(), out.current)
    pose.current = p
    if (cover.current) cover.current.rotation.x = -p.cover * COVER_OPEN
    if (lever.current) lever.current.rotation.x = 0.5 - p.toggle
    // Pushed in for the salvo: the cap sinks to the bezel, clearly down in the panel.
    if (cap.current) cap.current.position.z = -p.press * PRESS_DEPTH
    parts.buttonMat.emissiveIntensity = p.button * 2.2
    parts.rimMat.emissiveIntensity = 0.1 + p.button * 1.4 + p.light * 0.25
    parts.lightMat.emissiveIntensity = p.light * 3.2
    parts.haloRed.opacity = p.button * 0.55
    parts.haloAmber.opacity = p.light * 0.7
    if (haloB.current) haloB.current.visible = p.button > 0.01
    if (haloL.current) haloL.current.visible = p.light > 0.01
    // Keep drawing while anything moves or glows; at rest the last frame stands.
    if (p.state !== 'idle') invalidate()
  })
  // A hold starting wakes it.
  useEffect(() => useSwarm.subscribe(() => invalidate()), [invalidate])
  return (
    <group>
      {/* The plate: carbon face, a steel-dark chamfered edge behind it. */}
      <mesh geometry={parts.plate} material={[parts.carbon, parts.edge]} />
      {BOLTS.map(([x, y], i) => (
        <mesh key={i} position={[x, y, FACE]} rotation={[Math.PI / 2, 0, 0]} material={parts.steel}>
          <cylinderGeometry args={[0.032, 0.032, 0.02, 6]} />
        </mesh>
      ))}
      {/* The arming light: a domed lens in a steel collar. */}
      <group position={[LIGHT[0], LIGHT[1], FACE]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={parts.steel}><cylinderGeometry args={[0.085, 0.09, 0.03, 16]} /></mesh>
        <mesh position={[0, 0, 0.018]} rotation={[Math.PI / 2, 0, 0]} material={parts.lightMat}><sphereGeometry args={[0.066, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <sprite ref={haloL} material={parts.haloAmber} position={[0, 0, 0.08]} scale={0.5} visible={false} />
      </group>
      {/* The toggle: a hex nut, a steel lever that flips. */}
      <group position={[TOGGLE[0], TOGGLE[1], FACE]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={parts.steel}><cylinderGeometry args={[0.06, 0.06, 0.04, 6]} /></mesh>
        <group ref={lever} rotation={[0.5, 0, 0]}>
          <mesh position={[0, 0.0, 0.1]} rotation={[Math.PI / 2, 0, 0]} material={parts.steel}><cylinderGeometry args={[0.02, 0.026, 0.18, 10]} /></mesh>
        </group>
      </group>
      {/* The cover's hinge block, and the cover, swinging up off the toggle. */}
      <mesh position={[HINGE[0], HINGE[1], FACE + 0.03]} material={parts.dark}><boxGeometry args={[0.3, 0.06, 0.06]} /></mesh>
      <group ref={cover} position={[HINGE[0], HINGE[1], FACE + 0.03]}>
        <mesh geometry={parts.cover} material={parts.coverMat} position={[0, 0, -0.01]} renderOrder={2} />
      </group>
      {/* The button: a steel bezel with a glowing rim, the red cap in it. */}
      <group position={[BUTTON[0], BUTTON[1], FACE]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={parts.edge}><cylinderGeometry args={[0.27, 0.29, 0.05, 24]} /></mesh>
        <mesh position={[0, 0, 0.03]} material={parts.rimMat}><torusGeometry args={[0.235, 0.022, 6, 32]} /></mesh>
        <group ref={cap}>
          <mesh position={[0, 0, 0.04]} rotation={[Math.PI / 2, 0, 0]} material={parts.buttonMat}><cylinderGeometry args={[0.2, 0.205, 0.06, 24]} /></mesh>
          <sprite ref={haloB} material={parts.haloRed} position={[0, 0, 0.1]} scale={0.9} visible={false} />
        </group>
      </group>
    </group>
  )
}

/** Where the panel sits in a held view: in front of the eye, tilted toward you, scaled to the carried block's footprint. */
export const LAUNCH_PANEL_FRAMING = { position: [-0.08, LIFT, -DEPTH] as [number, number, number], rotation: [TILT, TURN, LEAN, 'XYZ'] as [number, number, number, 'XYZ'], scale: SCALE }

/** The camera the held view frames it with, as every held thing has (HeldCharge.tsx HELD_FOV). */
export const LAUNCH_PANEL_CAMERA = { fov: FOV, near: 0.05, far: 40, position: [0, 0, 0] as [number, number, number] }

/**
 * The panel's whole scene: its lights, its meshes and materials, its motion with LAUNCH and its glow, at the origin
 * unless `framing` places it. Renders inside any R3F canvas (the owner's queued follow-up puts every held thing in one
 * shared canvas): nothing here knows which canvas it is in. With `framing` it sits where a held view puts it.
 */
export function LaunchPanelScene({ still, framing = LAUNCH_PANEL_FRAMING, lights = true }: { still: boolean; framing?: typeof LAUNCH_PANEL_FRAMING | null; lights?: boolean }): JSX.Element {
  const parts = useMemo(makeParts, [])
  const motion = useMemo(() => new PanelMotion(), [])
  // The warm-up fetched while the panel is in hand, so the first hold has it.
  useEffect(() => { preloadWarmUp() }, [])
  useEffect(() => () => {
    for (const v of Object.values(parts)) (v as { dispose?: () => void }).dispose?.()
    parts.carbon.map?.dispose(); parts.haloRed.map?.dispose()
  }, [parts])
  const panel = <Panel parts={parts} motion={motion} still={still} />
  return (
    <>
      {lights && (
        <>
          <ambientLight intensity={0.5} />
          <directionalLight position={[1.5, 3, 2.5]} intensity={2.4} />
          <directionalLight position={[-2, -1, 1]} intensity={0.6} color="#8fb4ff" />
        </>
      )}
      {framing ? (
        <group position={framing.position} rotation={framing.rotation}>
          <group scale={framing.scale}>{panel}</group>
        </group>
      ) : panel}
    </>
  )
}

/** Everything the panel must keep clear of: the HUD's controls, chips and the minimap (HudLine.tsx's list), never the held things. */
export const PANEL_AVOID = HUD_LINE_UNDER.replace(', .terrain-held', '')

/** A control drawn now: on the screen with a size, not hidden, not faded out. */
function drawn(e: Element): DOMRect | null {
  const r = e.getBoundingClientRect()
  if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return null
  const st = getComputedStyle(e)
  if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.05) return null
  return r
}

/**
 * Keeps the panel in the free space over the hotbar's right end, clear of every control (lib/swarm/panelPlace.ts): at
 * once, on a resize, and every PLACE_EVERY_MS while it is shown (chips come and go). Only the box moves; the canvas
 * inside it follows.
 */
const PLACE_EVERY_MS = 500
function usePanelPlace(ref: RefObject<HTMLDivElement>, shown: boolean): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !shown) return
    let last = ''
    let lastLayout = ''
    let lastTouch: Box | null = null
    const place = (): void => {
      const w = window.innerWidth, h = window.innerHeight
      // With a finger, in the bottom right corner below JUMP and DOWN (owner, 2026-12-17); with a mouse, over the hotbar.
      const touch = typeof matchMedia === 'function' && matchMedia('(hover: none), (pointer: coarse)').matches
      const bar = document.querySelector('.terrain-hotbar')
      const hb = bar ? drawn(bar) : null
      const controls: Box[] = []
      for (const e of document.querySelectorAll(PANEL_AVOID)) {
        if (el.contains(e) || e.closest('.terrain-held')) continue
        const r = drawn(e)
        if (r) controls.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
      }
      let b: Box
      if (touch) {
        // Placed again only when the controls round it moved (a search over the corner, not every half second).
        const layout = `${w}x${h}|${controls.map((c) => `${c.left | 0},${c.top | 0},${c.right | 0},${c.bottom | 0}`).join(';')}`
        if (layout === lastLayout && lastTouch) b = lastTouch
        else {
          let below: number | null = null
          for (const q of ['.touchpad__key--jump', '.touchpad__key--down']) {
            const k = document.querySelector(q)
            const r = k ? drawn(k) : null
            // Under JUMP's foot (DOWN, beside it and lower, is kept clear as every control is).
            if (r) below = Math.min(below ?? Infinity, r.bottom)
          }
          const held = placeHeld(w, h)
          b = placeCorner(w, h, controls, below, held.right - held.left) ?? held
          lastLayout = layout
          lastTouch = b
        }
      } else b = placePanel(w, h, hb ? { left: hb.left, top: hb.top, right: hb.right, bottom: hb.bottom } : null, controls)
      const key = `${b.left},${b.top},${b.right - b.left}`
      if (key === last) return
      last = key
      const side = b.right - b.left
      el.style.setProperty('--held', `${side}px`)
      el.style.left = `${b.left}px`
      el.style.top = `${b.top}px`
      el.style.right = 'auto'
      el.style.bottom = 'auto'
    }
    place()
    const timer = setInterval(place, PLACE_EVERY_MS)
    window.addEventListener('resize', place)
    return () => { clearInterval(timer); window.removeEventListener('resize', place) }
  }, [ref, shown])
}

/**
 * The held launch panel (TerrainView.tsx mounts it while the pod is owned): a thin wrapper, its own canvas in the
 * carried block's box, as the Quarry Charge's is. The camera and the pixel ratio are passed in.
 */
export function HeldLaunchPanel({ shown = true, camera = LAUNCH_PANEL_CAMERA, dpr = heldDpr() }: { shown?: boolean; camera?: typeof LAUNCH_PANEL_CAMERA; dpr?: number | [number, number] }): JSX.Element {
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const still = useReducedMotion()
  const kept = useCanvasKept(shown)
  const box = useRef<HTMLDivElement>(null)
  usePanelPlace(box, shown)
  return (
    <div ref={box} className={`terrain-held terrain-held--charge terrain-held--pod${walking ? ' is-walking' : ''}`} aria-hidden style={shown ? undefined : { visibility: 'hidden' }}>
      <div className="terrain-held-charge__dip">
        <div className="terrain-held-charge__sway">
          <div className="terrain-held-charge__view">
            {kept && (
              <Canvas dpr={dpr} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={camera} style={{ pointerEvents: 'none' }}>
                <LaunchPanelScene still={still} />
              </Canvas>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
