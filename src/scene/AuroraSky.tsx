/**
 * AuroraSky.tsx - the Aurora's sky over the room you stand in, and the machine standing at each one's coordinate
 * (DECK-0010 §8.8.9; owner's rulings of 2026-12-15).
 *
 * THE SKY. A dome around the camera, drawn first and behind everything (no depth, no fog), turned with the scene as
 * the black sun is (lib/bearing.ts holdAtBearing): the colour you see (store/useAuroras.ts `sky`) at the zenith,
 * toward +Y in cyberspace, falling off to 1/16 of it at the horizon and below. Capped so its brightest, shimmer
 * included, is at most 0.10 luminance (lib/aurora/auroraSky.ts cappedZenith). The shimmer is a slow breath of at most
 * 8%, its quickest part 13 s; under reduced motion it holds still. A change fades over 60 s in OKLab from the colour
 * drawn at that moment; entering or leaving a room, and placing yours or picking it up, fades over 5 s. Out of the room (a VIEW, the
 * first-arrival tutorial) the sky goes back to the client's own black. Spectating, the room read is the one the person you
 * watch stands in, and the sky is theirs as they see it (owner, 2027-01-01: a spectator far away saw no Aurora over him).
 *
 * It writes alpha 0, the tag the shard faces carry (scene/worldBloom.tsx): the bloom reads it as dark, so a sky never
 * blooms, and the last pass shows it opaque. Its numbers are kept out of the scene's stamp (`userData.ambient`), so a
 * breathing sky never holds the view at full rate: it moves at the idle frame rate (scene/frameDriver.tsx).
 *
 * THE MACHINE. Each Aurora standing that you see the sky of or own: the Sky Projector (owner, 2026-12-18;
 * lib/aurora/auroraModel.ts) standing in its gibson, a lamp in the Aurora's own colour over its crystal, in this
 * plane and near, so PLACE can aim at yours to pick it up. Until the model is read, or if it cannot be, the lamp
 * stands in at the size of the cut stone an Aurora was before (lib/aurora/auroraStand.ts).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, Color, Group, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import type { ShardModel } from 'sno-core/shards'
import { useAuroraModel } from '../lib/aurora/auroraModel'
import { AURORA_LIFT, AURORA_SCALE, LAMP_RADIUS, lampLook } from '../lib/aurora/auroraStand'
import { ShardMesh } from './ShardMesh'
import { holdAtBearing } from '../lib/bearing'
import { renderDirection, type Position, type ViewAxes } from '../lib/space'
import { reducedMotionNow } from '../lib/reducedMotion'
import { useAuroras } from '../store/useAuroras'
import { useCyberspace } from '../store/useCyberspace'
import { useTutorial } from '../store/useTutorial'
import { useMutes } from '../store/useMutes'
import { auroraMuteKey } from '../lib/muteList'
import {
  BLACK, HORIZON, cappedZenith, fadeAt, fadeDone, fadeToward, shimmerAt, skyFadeMs, type Fade, type Lin, type LinOut,
} from '../lib/aurora/auroraSky'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'

/** The dome's radius: inside the camera's far plane (6000) and the sun's 4000, which draws over it anyway. */
const RADIUS = 3000
/** Drawn before everything. */
const SKY_ORDER = -1_000_000
/** After the camera has moved, as the sun. */
const SKY_PRIORITY = 0.9

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uUp;
uniform float uShimmer;
uniform float uHorizon;
varying vec3 vDir;
void main() {
  float s = dot(normalize(vDir), uUp);
  float f = s > 0.0 ? uHorizon + (1.0 - uHorizon) * s * s : uHorizon;
  gl_FragColor = vec4(uZenith * f * uShimmer, 0.0);
  #include <colorspace_fragment>
  gl_FragColor.a = 0.0;
}`

const isBlack = (c: Lin): boolean => c[0] <= 0 && c[1] <= 0 && c[2] <= 0

/** The sky over the room you stand in. */
export function AuroraSky({ axes }: { axes: ViewAxes }): JSX.Element {
  const group = useRef<Group>(null)
  const sky = useAuroras((s) => s.sky)
  const entered = useAuroras((s) => s.entered)
  const room = useAuroras((s) => s.room?.lookupId ?? null)
  const acted = useAuroras((s) => s.acted)
  // Out of the room: a VIEW of your own. Spectating, the room is theirs (store/useAuroras.ts roomFocus), and so is the sky.
  const viewing = useCyberspace((s) => s.focus?.view === true && s.spectate === null)
  const tutorial = useTutorial((s) => s.active)
  const up = useMemo(() => new Vector3(...renderDirection(axes, 'y')), [axes])
  const made = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uZenith: { value: new Color(0, 0, 0) }, uUp: { value: new Vector3(0, 1, 0) }, uShimmer: { value: 1 }, uHorizon: { value: HORIZON } },
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    })
    // Its numbers out of the scene's stamp (lib/frameGate.ts): the breath moves at the idle rate.
    material.userData.ambient = true
    const mesh = new Mesh(new SphereGeometry(RADIUS, 48, 24), material)
    mesh.renderOrder = SKY_ORDER
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    mesh.visible = false
    return { mesh, material }
  }, [])
  useEffect(() => () => { made.mesh.geometry.dispose(); made.material.dispose() }, [made])
  useEffect(() => { made.material.uniforms.uUp.value.copy(up) }, [made, up])

  // Where the sky is headed, and how fast: 60 s for a change in the room, 5 s for a room entered or left.
  // A room's first read lands a moment after it is entered: what it finds then fades in as the entering does.
  const fade = useRef<Fade | null>(null)
  const last = useRef<{ entered: number; room: string | null; viewing: boolean; acted: number; at: number }>({ entered, room, viewing, acted, at: -Infinity })
  const target: Lin = sky && !viewing && !tutorial ? cappedZenith(sky) : BLACK
  const now = performance.now()
  // Your own Aurora placed or picked up is answered as quickly as a room entered; another's change never is
  // (lib/aurora/auroraSky.ts skyFadeMs).
  const { ms, at } = skyFadeMs(last.current, { entered, room, viewing, acted }, now)
  fade.current = fadeToward(fade.current, target, now, ms)
  last.current = { entered, room, viewing, acted, at }

  const offset = useMemo(() => new Vector3(), [])
  // The colour drawn this frame, written in place (lib/aurora/auroraSky.ts mixOklab): a fade allocates nothing per frame.
  const drawn = useMemo<LinOut>(() => [0, 0, 0], [])
  useFrame((state) => {
    const g = group.current
    const f = fade.current
    if (!g || !f) return
    const t = performance.now()
    const c = fadeAt(f, t, drawn)
    const on = !(fadeDone(f, t) && isBlack(c))
    if (made.mesh.visible !== on) made.mesh.visible = on
    if (!on) return
    made.material.uniforms.uZenith.value.setRGB(c[0], c[1], c[2])
    made.material.uniforms.uShimmer.value = shimmerAt(t / 1000, reducedMotionNow())
    const cam = state.camera.position
    g.position.set(cam.x, cam.y, cam.z)
    holdAtBearing(g, offset)
  }, SKY_PRIORITY)

  return (
    <group ref={group}>
      <primitive object={made.mesh} />
    </group>
  )
}

/** How near the drawn anchor a stone is drawn, gibsons on each axis. */
const STONE_NEAR = 256n
const near = (a: Position, b: Position): boolean => {
  const d = (x: bigint, y: bigint): bigint => (x > y ? x - y : y - x)
  return d(a.x, b.x) < STONE_NEAR && d(a.y, b.y) < STONE_NEAR && d(a.z, b.z) < STONE_NEAR
}

/** The lamp: a small cut light in the Aurora's own colour, over the dish; the whole stone while the model is missing (lib/aurora/auroraStand.ts). */
const LAMP_GEOMETRY = new OctahedronGeometry(LAMP_RADIUS, 0)

/** One machine: the Sky Projector standing in its gibson, its lamp in the Aurora's colour. */
function Stone({ at, color, axes, model }: { at: Position; color: string; axes: ViewAxes; model: ShardModel | null }): JSX.Element {
  const group = useRef<Group>(null)
  const material = useMemo(() => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(0.8), toneMapped: false, fog: false }), [color])
  useEffect(() => () => material.dispose(), [material])
  const m = useMemo(() => new Matrix4(), [])
  const lamp = useMemo(() => lampLook(!!model), [model])
  useFrame(() => {
    const g = group.current
    if (!g) return
    originMatrix(at, axes, drawnScale(), m)
    g.matrix.copy(m)
    g.matrixWorldNeedsUpdate = true
  })
  return (
    <group ref={group} matrixAutoUpdate={false}>
      {model && (
        <group position={[0.5, AURORA_LIFT, 0.5]} scale={AURORA_SCALE}>
          <ShardMesh shard={model} world lit />
        </group>
      )}
      <mesh geometry={LAMP_GEOMETRY} material={material} position={lamp.at} scale={lamp.scale} raycast={() => {}} />
    </group>
  )
}

/** The stones of the Auroras standing near, in this plane: yours, and every other you have not muted or set aside. */
export function AuroraStones({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const standing = useAuroras((s) => s.standing)
  const off = useAuroras((s) => s.off)
  const lookupId = useAuroras((s) => s.room?.lookupId ?? '')
  const me = useCyberspace((s) => s.identity.pubkey)
  const plane = useCyberspace((s) => s.anchorPlane)
  const muted = useMutes((s) => s.muted)
  const tutorial = useTutorial((s) => s.active)
  // The machine's model, read once any Aurora stands here.
  const model = useAuroraModel(standing.length > 0 && !tutorial)
  if (tutorial) return null
  const anchor = drawnAnchor()
  const shown = standing.filter((a) => a.plane === plane && near(a.at, anchor) && (a.owner === me || (!off.has(a.owner) && !muted.pubkeys.has(a.owner) && !muted.auroras?.has(auroraMuteKey(a.owner, lookupId)))))
  if (shown.length === 0) return null
  return <>{shown.map((a) => <Stone key={a.owner} at={a.at} color={a.color} axes={axes} model={model} />)}</>
}
