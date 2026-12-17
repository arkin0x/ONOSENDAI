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
 * What is held is now the fighter's stick (owner, 2026-12-17: "It would be
 * really cool to have it look like a fighter jet joystick"): HeldJoystick.tsx
 * and swarmJoystick.ts, on the same timeline, in the same hold (PodHold). The
 * plate below (LaunchPanelScene) is no longer mounted.
 *
 * Held as the Compiler is (owner, 2026-12-17: "make it behave exactly like the
 * hammer"): one rest pose low in the bottom right corner, about the carried
 * block's size, the same at every screen size; it comes up and turns toward you
 * while LAUNCH is held and goes back down when it is let go (PodHold, below;
 * lib/swarm/panelPose.ts has the poses). Its canvas is the whole screen, under
 * every control, as the Compiler's is, with the carried block's hiding rules
 * (.terrain-held). Its own canvas, as every held thing has, so the world's
 * bloom (scene/worldBloom.tsx) never reaches it: its glow is two small additive halos, kept small. Low on
 * triangles (about 1.4k), all of it made once; its materials compile when the
 * slot is first chosen (the canvas mounts then). It draws every frame only
 * while LAUNCH is held, the cover is moving or it is lifting; at rest, once.
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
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
import { HELD_FOV } from './HeldCharge'
import { JOYSTICK_SPOTS, JoystickScene } from './HeldJoystick'
import { POD_REST, liftAt, liftMoving, liftToward, newLift, podPlace, podPose } from '../lib/swarm/panelPose'

const FOV = HELD_FOV
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
/** The plate, model units: 1 wide, 1.36 tall. */
const W = 1, H = 1.36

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
  const out = useRef<PanelPose>({ state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0, trigger: 0, fill: 0 })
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

/** The camera the held view frames it with, as every held thing has (HeldCharge.tsx HELD_FOV). */
export const LAUNCH_PANEL_CAMERA = { fov: FOV, near: 0.05, far: 40, position: [0, 0, 0] as [number, number, number] }

/**
 * The panel's whole scene: its lights, its meshes and materials, its motion with LAUNCH and its glow, at the origin,
 * one unit wide, facing you (PodHold, below, puts it in the hand). Renders inside any R3F canvas (the owner's queued
 * follow-up puts every held thing in one shared canvas): nothing here knows which canvas it is in, nor where it is held.
 */
export function LaunchPanelScene({ still, lights = true }: { still: boolean; lights?: boolean }): JSX.Element {
  const parts = useMemo(makeParts, [])
  const motion = useMemo(() => new PanelMotion(), [])
  // The warm-up fetched while the panel is in hand, so the first hold has it.
  useEffect(() => { preloadWarmUp() }, [])
  useEffect(() => () => {
    for (const v of Object.values(parts)) (v as { dispose?: () => void }).dispose?.()
    parts.carbon.map?.dispose(); parts.haloRed.map?.dispose()
  }, [parts])
  return (
    <>
      {lights && <LaunchPanelLights />}
      <Panel parts={parts} motion={motion} still={still} />
    </>
  )
}

/** The panel's lights, in the camera's space: outside whatever holds the panel, so they do not turn with it. */
export function LaunchPanelLights(): JSX.Element {
  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[1.5, 3, 2.5]} intensity={2.4} />
      <directionalLight position={[-2, -1, 1]} intensity={0.6} color="#8fb4ff" />
    </>
  )
}

/** A named point of the held model, in its own units. */
export type PodSpot = readonly [string, readonly [number, number, number]]

/**
 * The points of the panel that must always show (owner, 2026-12-17: "make sure the light and switch aren't covered by
 * buttons"), in its own units: the light's lens and the switch's lever; and the button, for the shots. A dev build
 * reports where they land on the screen (window.__podSpots) for scripts/swarm-panel-layout.mjs, which checks the light
 * and the switch against JUMP, DOWN and LAUNCH.
 */
export const LAUNCH_PANEL_SPOTS: readonly PodSpot[] = [
  ['light', [LIGHT[0], LIGHT[1], FACE + 0.06]],
  ['switch', [TOGGLE[0], TOGGLE[1], FACE + 0.1]],
  ['button', [BUTTON[0], BUTTON[1], FACE + 0.06]],
]

/** The canvas reaches this far past every edge of the screen (styles.css .terrain-held--pod), so its sway never shows an edge. */
export const POD_BLEED = 16
/** How far in front of the eye the held thing is: near, as something in the hand. Its size on the screen is the pose's. */
const POD_DEPTH = 3

/**
 * Holds whatever it is given (a model one unit wide, facing you, its middle at the origin) in the hand, as the hammer
 * is held (lib/swarm/panelPose.ts has the poses): at rest low in the bottom right corner; lifted and turned toward you
 * while LAUNCH is held; back down when it is let go. It knows nothing of the model but `spots`, the points a dev build
 * reports on the screen for the layout check. It asks for frames only while it moves.
 */
export function PodHold({ still, spots = [], children }: { still: boolean; spots?: readonly PodSpot[]; children: ReactNode }): JSX.Element {
  const group = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const sim = useMemo(() => ({ lift: newLift(), pose: podPose(0, { ...POD_REST }), place: { x: 0, y: 0, z: 0, scale: 1 }, v: new THREE.Vector3() }), [])
  useFrame((state) => {
    const g = group.current
    if (!g) return
    const now = performance.now()
    liftToward(sim.lift, useSwarm.getState().phase === 'idle' ? 0 : 1, now, still)
    const lift = liftAt(sim.lift, now, still)
    const pose = podPose(lift, sim.pose)
    const w = state.size.width - 2 * POD_BLEED, h = state.size.height - 2 * POD_BLEED
    const p = podPlace(pose, w, h, POD_BLEED, HALF_TAN, POD_DEPTH, sim.place)
    g.position.set(p.x, p.y, p.z)
    g.rotation.set(pose.pitch, pose.yaw, pose.roll, 'XYZ')
    g.scale.setScalar(p.scale)
    if (liftMoving(sim.lift, now)) invalidate()
    if (import.meta.env.DEV && spots.length) {
      g.updateMatrixWorld(true)
      const out: Record<string, number | [number, number]> = { lift }
      for (const [name, at] of spots) {
        sim.v.set(at[0], at[1], at[2]).applyMatrix4(g.matrixWorld).project(state.camera)
        out[name] = [((sim.v.x + 1) / 2) * state.size.width - POD_BLEED, ((1 - sim.v.y) / 2) * state.size.height - POD_BLEED]
      }
      ;(window as unknown as { __podSpots?: unknown }).__podSpots = out
    }
  })
  // A hold starting or ending sets the lift going.
  useEffect(() => useSwarm.subscribe(() => invalidate()), [invalidate])
  return <group ref={group}>{children}</group>
}

/**
 * The held launch panel (TerrainView.tsx mounts it while the pod is owned): a thin wrapper, its own canvas the whole
 * screen wide under every control, as the held Compiler's is, the panel held in it by PodHold. It breathes at rest and
 * bobs with a walk, the page's own motion (styles.css), so a still panel draws no frames. The camera and the pixel
 * ratio are passed in.
 */
export function HeldLaunchPanel({ shown = true, camera = LAUNCH_PANEL_CAMERA, dpr = heldDpr() }: { shown?: boolean; camera?: typeof LAUNCH_PANEL_CAMERA; dpr?: number | [number, number] }): JSX.Element {
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const still = useReducedMotion()
  const kept = useCanvasKept(shown)
  const holding = useSwarm((s) => s.phase !== 'idle')
  return (
    <div className={`terrain-held terrain-held--pod${walking ? ' is-walking' : ''}${holding ? ' is-holding' : ''}`} aria-hidden style={shown ? undefined : { visibility: 'hidden' }}>
      <div className="terrain-held-pod__sway">
        {kept && (
          <Canvas dpr={dpr} frameloop="demand" gl={{ alpha: true, antialias: true, premultipliedAlpha: true }} camera={camera} style={{ pointerEvents: 'none' }}>
            <LaunchPanelLights />
            <PodHold still={still} spots={JOYSTICK_SPOTS}>
              <JoystickScene still={still} />
            </PodHold>
          </Canvas>
        )}
      </div>
    </div>
  )
}
