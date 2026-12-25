/**
 * SkullMarks.tsx - a holographic skull where someone's chain broke (lib/chainSkulls.ts; the owner's D7, ruled 12-25).
 *
 * Each skull hovers over the cell where its chain last held (SKULL_LIFT_GIBSONS), drawn the way a Starred Place's star is (StarredMarks.tsx): placed with
 * itemCentre against the anchor's aligned origin, culled past the same reach, a size in the world (SKULL_GIBSONS
 * across at every zoom) that fades out with the fog, and a TapTarget over it while it shows clearly. A tap opens its
 * card (hud/SkullCard.tsx). It fades over a day from when the break was found (lib/chainSkulls.ts skullShare).
 *
 * The shape here is a stand-in until the skull model is designed: a facing, angular cranium, its outline and seams in
 * light over a faint fill crossed by drifting scan lines, a soft glow behind, and crossbones behind it in the same light.
 * It is lifeless (owner, 12-25: "lifeless and menacing", not alive): its sockets and nose are hollow and dark, only a dim
 * rim giving their shape, and its teeth are parted on two straight rows, the jaw a little dropped, neither grin nor snarl. Under
 * prefers-reduced-motion it holds still. Only skulls in the plane being looked at, and none of a muted player's.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard } from '@react-three/drei'
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Path, RepeatWrapping, Shape, ShapeGeometry, type Fog, type Group, type LineBasicMaterial, type MeshBasicMaterial } from 'three'
import type { Plane } from 'cyberspace-core'
import { GRID_RADIUS, itemCentre, type ViewAxes } from '../lib/space'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useDrawReach } from './buildZoom'
import { TapTarget } from './TapTarget'
import { ADDITIVE_OFF_FACES } from './shardFaces'
import { TAP_PX, starShareAt, starShownNext } from '../lib/starMark'
import { openSkull, skullShare, useChainSkulls, type ChainSkull } from '../lib/chainSkulls'

/** How wide a skull stands, in gibsons, at every zoom: about 60 px tall on a phone at VIEW SKULL's framing (hud/ownSkull.tsx SKULL_VIEW_DISTANCE; look review of #1582). */
export const SKULL_GIBSONS = 3
/** How far over the cell it stands, centre to centre, in gibsons: its own half and clear of the cursor's ring on that cell, as VIEW SKULL puts and frames it (look review of #1582). */
export const SKULL_LIFT_GIBSONS = 3.6
/** The skull's light: a pale hologram cyan. */
export const SKULL_LIGHT = '#9ef7ff'
const SKULL_REACH = GRID_RADIUS * 8
const FILL_OPACITY = 0.16
const EDGE_OPACITY = 0.95
const GLOW_OPACITY = 0.22
/** The bones' outlines: a little under the skull's, so the face leads. */
const BONE_EDGE_OPACITY = 0.75
/** The sockets' rims: just enough to give them their shape, never a gleam. */
const RIM_OPACITY = 0.3
/** The dark behind the face: whole, so nothing behind it (the bones, the glow) shows through the face or its sockets. */
const BACKING_OPACITY = 1
const SKULL_DARK = '#02080b'
const GLOW = 2.2

function skullSide(scaleExp: number): number {
  return SKULL_GIBSONS / 2 ** scaleExp
}

// Half an outline, right side, from the crown down to the chin; mirrored for the left.
const HALF: Array<[number, number]> = [
  [0, 0.5], [0.17, 0.47], [0.3, 0.39], [0.38, 0.27], [0.41, 0.12], [0.4, 0.0],
  [0.36, -0.07], [0.37, -0.15], [0.29, -0.2], [0.24, -0.28], [0.2, -0.4], [0.1, -0.48], [0, -0.5],
]
const EYE: Array<[number, number]> = [[0.05, 0.03], [0.17, 0.1], [0.29, 0.08], [0.31, -0.01], [0.21, -0.09], [0.08, -0.05]]
/** The gap between the parted teeth, the jaw dropped: straight and level, chamfered at its ends, hollow like the sockets. */
const MOUTH: Array<[number, number]> = [[-0.16, -0.3], [0.16, -0.3], [0.178, -0.35], [0.15, -0.4], [-0.15, -0.4], [-0.178, -0.35]]
const NOSE: Array<[number, number]> = [[0, -0.1], [0.055, -0.21], [0.02, -0.235], [0, -0.215], [-0.02, -0.235], [-0.055, -0.21]]

const mirror = (pts: Array<[number, number]>): Array<[number, number]> => pts.map(([x, y]) => [-x, y] as [number, number]).reverse()

function outline(): Array<[number, number]> {
  // Crown to chin on the right, then back up the left.
  return [...HALF, ...mirror(HALF).slice(1, -1)]
}

function pathOf(pts: Array<[number, number]>, into: Shape | Path): Shape | Path {
  pts.forEach(([x, y], i) => (i === 0 ? into.moveTo(x, y) : into.lineTo(x, y)))
  into.closePath()
  return into
}

const loopInto = (out: number[], pts: Array<[number, number]>, z = 0.001): void => {
  pts.forEach(([x, y], i) => { const [nx, ny] = pts[(i + 1) % pts.length]; out.push(x, y, z, nx, ny, z) })
}

/**
 * One bone, centred on the origin along x, then turned by `turn`: a slim shaft between two pointed knuckles at each
 * end, angular like a shard's facets, never rounded or blocky.
 */
function bone(turn: number): Array<[number, number]> {
  const L = 0.72
  const w = 0.028
  const end: Array<[number, number]> = [[L - 0.1, w], [L - 0.055, 0.074], [L + 0.005, 0.086], [L + 0.036, 0.046], [L + 0.012, 0], [L + 0.036, -0.046], [L + 0.005, -0.086], [L - 0.055, -0.074], [L - 0.1, -w]]
  const pts: Array<[number, number]> = [...end, ...end.map(([x, y]) => [-x, -y] as [number, number])]
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  // Crossed at about the skull's middle, behind the cheeks and jaw.
  return pts.map(([x, y]) => [x * c - y * s, x * s + y * c - 0.02] as [number, number])
}
const BONE_TURN = (32 * Math.PI) / 180
const BONES = [bone(BONE_TURN), bone(-BONE_TURN)]

/** Whether a point is inside a closed outline (even-odd). */
function inside(x: number, y: number, poly: Array<[number, number]>): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/**
 * The bones' outlines, as line segment pairs, cut away where they pass behind the face: the dark behind the face fades
 * with the skull, so a line drawn there would show through it as the skull fades.
 */
export function boneEdgePoints(): number[] {
  const face = outline()
  const out: number[] = []
  const STEP = 0.004
  for (const b of BONES) {
    b.forEach(([x, y], i) => {
      const [nx, ny] = b[(i + 1) % b.length]
      const n = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / STEP))
      for (let k = 0; k < n; k++) {
        const ax = x + ((nx - x) * k) / n
        const ay = y + ((ny - y) * k) / n
        const bx = x + ((nx - x) * (k + 1)) / n
        const by = y + ((ny - y) * (k + 1)) / n
        if (!inside((ax + bx) / 2, (ay + by) / 2, face)) out.push(ax, ay, -0.001, bx, by, -0.001)
      }
    })
  }
  return out
}

/** The sockets', the nose's and the open mouth's rims: dim, so the sockets read as hollow and dark, with no gleam (owner, 12-25: "lifeless"). */
function rimPoints(): number[] {
  const out: number[] = []
  loopInto(out, EYE)
  loopInto(out, mirror(EYE))
  loopInto(out, NOSE)
  loopInto(out, MOUTH)
  return out
}

/** Line segments, as pairs: the outline, then the seams, the parted teeth and the traces. */
function edgePoints(): number[] {
  const out: number[] = []
  const seg = (a: [number, number], b: [number, number]): void => { out.push(a[0], a[1], 0.001, b[0], b[1], 0.001) }
  loopInto(out, outline())
  // The crown's seam and two traces off it, like a circuit's.
  seg([0, 0.5], [0, 0.3])
  seg([0, 0.3], [0.09, 0.22]); seg([0.09, 0.22], [0.09, 0.15])
  seg([0, 0.3], [-0.09, 0.22]); seg([-0.09, 0.22], [-0.09, 0.15])
  seg([0.17, 0.47], [0.22, 0.32]); seg([-0.17, 0.47], [-0.22, 0.32])
  // Cheek ridges, from the sockets out to the cheekbones' points.
  seg([0.31, -0.01], [0.37, -0.15]); seg([-0.31, -0.01], [-0.37, -0.15])
  // The teeth, parted: two straight rows, the jaw a little dropped, no grin and no snarl (owner, 12-25: "open but
  // neutral"). Upper teeth hang to the gap, lower teeth rise to it, evenly spaced.
  // Each row: a gum line and the teeth between it and the gap, a parting between the front two. The gap's own rim is
  // dim (rimPoints), so no bright line glows into it and it stays as dark as the sockets.
  seg([-0.17, -0.258], [0.17, -0.258])
  for (const x of [-0.15, -0.09, -0.03, 0.03, 0.09, 0.15]) seg([x, -0.258], [x, -0.3])
  seg([-0.13, -0.443], [0.13, -0.443])
  for (const x of [-0.09, -0.03, 0.03, 0.09]) seg([x, -0.4], [x, -0.443])
  return out
}

// Shared by every skull: the fill, its edges, the scan lines and the glow.
let shared: { fill: ShapeGeometry; backing: ShapeGeometry; edge: BufferGeometry; rim: BufferGeometry; boneFill: ShapeGeometry; boneEdge: BufferGeometry; scan: CanvasTexture | null; glow: CanvasTexture | null } | null = null
function sharedGeometry(): NonNullable<typeof shared> {
  if (shared) return shared
  const shape = pathOf(outline(), new Shape()) as Shape
  shape.holes.push(pathOf(EYE, new Path()) as Path, pathOf(mirror(EYE), new Path()) as Path, pathOf(NOSE, new Path()) as Path, pathOf(MOUTH, new Path()) as Path)
  const edge = new BufferGeometry()
  edge.setAttribute('position', new Float32BufferAttribute(edgePoints(), 3))
  const rim = new BufferGeometry()
  rim.setAttribute('position', new Float32BufferAttribute(rimPoints(), 3))
  const boneEdge = new BufferGeometry()
  boneEdge.setAttribute('position', new Float32BufferAttribute(boneEdgePoints(), 3))
  const boneFill = new ShapeGeometry(BONES.map((b) => pathOf(b, new Shape()) as Shape))
  // The whole face, no holes: dark behind the light, so the bones stop at its edge and the sockets are hollow.
  const backing = new ShapeGeometry(pathOf(outline(), new Shape()) as Shape)
  let scan: CanvasTexture | null = null
  let glow: CanvasTexture | null = null
  try {
    const c = document.createElement('canvas')
    c.width = 4
    c.height = 32
    const g = c.getContext('2d')
    if (g) {
      for (let y = 0; y < 32; y++) {
        g.fillStyle = y % 4 < 2 ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.25)'
        g.fillRect(0, y, 4, 1)
      }
      scan = new CanvasTexture(c)
      scan.wrapS = scan.wrapT = RepeatWrapping
      scan.repeat.set(1, 3)
    }
    const d = document.createElement('canvas')
    d.width = d.height = 64
    const h = d.getContext('2d')
    if (h) {
      const grad = h.createRadialGradient(32, 32, 0, 32, 32, 32)
      grad.addColorStop(0, 'rgba(158, 247, 255, 0.8)')
      grad.addColorStop(0.4, 'rgba(158, 247, 255, 0.25)')
      grad.addColorStop(1, 'rgba(158, 247, 255, 0)')
      h.fillStyle = grad
      h.fillRect(0, 0, 64, 64)
      glow = new CanvasTexture(d)
    }
  } catch { /* no canvas: a plain fill and no glow */ }
  shared = { fill: new ShapeGeometry(shape), backing, edge, rim, boneFill, boneEdge, scan, glow }
  return shared
}

interface MarkProps {
  at: [number, number, number]
  scaleExp: number
  /** When the break was found: it fades over a day from then. */
  foundAt: number
  still: boolean
  onShown: (shown: boolean) => void
}

/** The stand-in skull: swapped for the designed model when it lands, placed and faded the same. */
export function SkullMark({ at, scaleExp, foundAt, still, onShown }: MarkProps): JSX.Element {
  const group = useRef<Group>(null)
  const fill = useRef<MeshBasicMaterial>(null)
  const edge = useRef<LineBasicMaterial>(null)
  const glow = useRef<MeshBasicMaterial>(null)
  const backing = useRef<MeshBasicMaterial>(null)
  const rim = useRef<LineBasicMaterial>(null)
  const boneFill = useRef<MeshBasicMaterial>(null)
  const boneEdge = useRef<LineBasicMaterial>(null)
  const shown = useRef(false)
  const geo = sharedGeometry()
  const side = skullSide(scaleExp)

  useFrame((state) => {
    const g = group.current
    if (!g) return
    const fog = state.scene.fog as Fog | null
    // The fog's share counts its distance as one gibson would (lib/starMark.ts), times what is left of its day.
    const near = fog && 'far' in fog ? starShareAt(state.camera.position.distanceTo(g.position), scaleExp, fog.near, fog.far) : 1
    const k = near * skullShare(foundAt)
    g.userData.skullShare = k
    g.visible = k > 0
    const now = starShownNext(shown.current, k)
    if (shown.current !== now) {
      shown.current = now
      onShown(now)
    }
    if (k <= 0) return
    const t = state.clock.elapsedTime
    // A hologram's unsteadiness: a slow breath and, now and then, a brief dip.
    const flicker = still ? 1 : 0.88 + 0.12 * Math.sin(t * 1.3) - (Math.sin(t * 7.1) > 0.985 ? 0.25 : 0)
    if (fill.current) fill.current.opacity = FILL_OPACITY * k * flicker
    if (edge.current) edge.current.opacity = EDGE_OPACITY * k * flicker
    if (boneFill.current) boneFill.current.opacity = FILL_OPACITY * k * flicker
    if (boneEdge.current) boneEdge.current.opacity = BONE_EDGE_OPACITY * k * flicker
    if (rim.current) rim.current.opacity = RIM_OPACITY * k * flicker
    if (backing.current) backing.current.opacity = BACKING_OPACITY * k
    if (glow.current) glow.current.opacity = GLOW_OPACITY * k
    if (geo.scan && !still) geo.scan.offset.y = (t * 0.25) % 1
  })

  return (
    <group ref={group} position={at} userData-skullMark>
      <Billboard>
        <group scale={side}>
          {geo.glow && (
            <mesh scale={GLOW} renderOrder={1}>
              <planeGeometry args={[1, 1]} />
              <meshBasicMaterial ref={glow} map={geo.glow} transparent opacity={GLOW_OPACITY} depthWrite={false} toneMapped={false} {...ADDITIVE_OFF_FACES} />
            </mesh>
          )}
          {/* The crossbones, behind the skull, in its light. */}
          <mesh geometry={geo.boneFill} renderOrder={2}>
            <meshBasicMaterial ref={boneFill} color={SKULL_LIGHT} map={geo.scan} transparent opacity={FILL_OPACITY} depthWrite={false} toneMapped={false} />
          </mesh>
          <lineSegments geometry={geo.boneEdge} renderOrder={3}>
            <lineBasicMaterial ref={boneEdge} color={SKULL_LIGHT} transparent opacity={BONE_EDGE_OPACITY} depthWrite={false} toneMapped={false} />
          </lineSegments>
          <mesh geometry={geo.backing} renderOrder={4}>
            <meshBasicMaterial ref={backing} color={SKULL_DARK} transparent opacity={BACKING_OPACITY} depthWrite={false} toneMapped={false} />
          </mesh>
          <mesh geometry={geo.fill} renderOrder={5}>
            <meshBasicMaterial ref={fill} color={SKULL_LIGHT} map={geo.scan} transparent opacity={FILL_OPACITY} depthWrite={false} toneMapped={false} />
          </mesh>
          <lineSegments geometry={geo.edge} renderOrder={6}>
            <lineBasicMaterial ref={edge} color={SKULL_LIGHT} transparent opacity={EDGE_OPACITY} depthWrite={false} toneMapped={false} />
          </lineSegments>
          <lineSegments geometry={geo.rim} renderOrder={6}>
            <lineBasicMaterial ref={rim} color={SKULL_LIGHT} transparent opacity={RIM_OPACITY} depthWrite={false} toneMapped={false} />
          </lineSegments>
        </group>
      </Billboard>
    </group>
  )
}

function SkullPlace({ skull, at, scaleExp, still }: { skull: ChainSkull; at: [number, number, number]; scaleExp: number; still: boolean }): JSX.Element {
  const [shown, setShown] = useState(false)
  const side = skullSide(scaleExp)
  return (
    <group>
      <SkullMark at={at} scaleExp={scaleExp} foundAt={skull.at} still={still} onShown={setShown} />
      {shown && <TapTarget px={TAP_PX} side={side} minVisible at={at} onTap={() => openSkull(skull.spawnId)} />}
    </group>
  )
}

/** The skulls to draw: in the plane looked at, not muted, still within their day, and within reach. */
export function placedSkulls(
  skulls: Record<string, ChainSkull>, origin: Parameters<typeof itemCentre>[1], plane: Plane, scaleExp: number, axes: ViewAxes, reach: number,
  muted: ReadonlySet<string>, now: number = Date.now(),
): Array<{ skull: ChainSkull; at: [number, number, number] }> {
  const out: Array<{ skull: ChainSkull; at: [number, number, number] }> = []
  for (const skull of Object.values(skulls)) {
    if (skull.plane !== plane || muted.has(skull.pubkey) || skullShare(skull.at, now) <= 0) continue
    const at = itemCentre(skull.position, origin, scaleExp, axes)
    if (Math.hypot(...at) > reach) continue
    // Hovering over where they stood, as a hologram over its spot.
    at[1] += SKULL_LIFT_GIBSONS / 2 ** scaleExp
    out.push({ skull, at })
  }
  return out
}

export function SkullMarks({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const skulls = useChainSkulls((s) => s.skulls)
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const muted = useMutes((s) => s.muted.pubkeys)
  const still = useReducedMotion()
  const reach = useDrawReach((s) => Math.max(SKULL_REACH, s.reach))
  // Read again every few minutes, so one whose day is up is let go.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [])
  const placed = useMemo(
    () => placedSkulls(skulls, alignedOrigin(anchor, scaleExp), anchorPlane, scaleExp, axes, reach, muted),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [skulls, anchor, anchorPlane, scaleExp, axes, reach, muted, tick],
  )
  if (placed.length === 0) return null
  return <>{placed.map(({ skull, at }) => <SkullPlace key={skull.spawnId} skull={skull} at={at} scaleExp={scaleExp} still={still} />)}</>
}
