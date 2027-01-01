/**
 * MarkerSurveyBox.tsx - the Region Marker's size survey, drawn (store/markerSurvey.ts; regions/
 * HANDOFF-TIER-PICKER-2026-12-31.md §3.5-6): the chosen tier's region, the aligned cube of side 2^height round where
 * you stand, in crisp lines of its class's color; each smaller tier nested inside it, faint; each drawn tier's edge
 * labeled small in white ("32 g", "4,096 g", "1.05 M g"); and your dot once you are too small to see.
 *
 * Sealed tiers (Chunk to Strata) are the marker's cyan, public ones (Lattice to Sector) amber, as the approved sheet
 * has them (regions/tier-markers-2026-12-31). No words but the sizes: no instruction, no jargon.
 *
 * All seven tiers stand ready and ease between what each should show (the chosen one full, the ones inside it faint,
 * the ones outside it gone), so picking another tier never pops. Placed as the deploy and scan boxes are
 * (DeployRegionBox drawnRegion), unclipped: the camera stands back far enough to see the whole region, and at Lattice
 * and up nothing but these lines and the dot is there to see at that scale (the K field rests: scene/Scene.tsx World).
 * A tier too small on screen draws nothing, and its label goes before its lines.
 *
 * The place card is measured here while the survey is up (store/markerSurvey.ts measureSurveyCard), outside the frame
 * loop, so the camera frames the region in what the card leaves uncovered and frames again when the card changes size.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, type LineBasicMaterial, type LineSegments, type Mesh, type PerspectiveCamera, type Points } from 'three'
import { itemCentre, type Position, type ViewAxes } from '../lib/space'
import { ACCENT, WARN } from '../lib/palette'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { measureSurveyCard, useMarkerSurvey } from '../store/markerSurvey'
import { SURVEY_TIERS, edgeLabel, publicTier } from '../lib/marker/surveyZoom'
import { drawnRegion, type DrawnRegion } from './DeployRegionBox'
import { WorldLabel } from './WorldLabel'
import { surveyCam } from './surveyCamState'
import { UNIT_BOX, WALL_RENDER_ORDER, gridMaterial, setGrid, tickWallClock } from './Rooms'

/** The sealed class's color (the marker's HUD cyan) and the public class's (amber), as the tier sheet draws them. */
export const SURVEY_SEALED = ACCENT
export const SURVEY_PUBLIC = WARN
/** The chosen tier's lines, and a tier nested inside it. */
const CHOSEN_OPACITY = 0.95
const NESTED_OPACITY = 0.34
/**
 * The chosen tier's walls: WALK's grid (scene/Rooms.tsx) on the region itself, the very box its outline is drawn from,
 * in its class's color. Rooms' own walls stand down while the survey is up: they follow the 2^x zoom, not the tier,
 * and showed a box two or four times the region's size round it (owner, 2027-01-01).
 */
export const SURVEY_WALL = 0.14
/** How fast a tier eases to what it should show, seconds. */
const EASE_S = 0.22
/** On screen smaller than this (CSS px across) a tier draws nothing; its label needs LABEL_PX. */
const LINES_PX = 5
const LABEL_PX = 64
/** Your dot takes over once the camera is this far out, gibsons (an avatar is about one across). */
const DOT_FROM_GIBSONS = 40
/** How often the card is measured while the survey is up, ms. */
const MEASURE_MS = 250

/** One unit cube's twelve edges, shared by every tier. */
const EDGES = new EdgesGeometry(new BoxGeometry(1, 1, 1))

interface TierProps {
  height: number
  box: DrawnRegion | null
  /** The opacity this tier is headed for. */
  want: number
  /** The whole survey's fade (in as it opens, out as it goes home). */
  fade: { current: number }
}

/** One tier: its lines and its label, eased to `want`. */
function SurveyTier({ height, box, want, fade }: TierProps): JSX.Element | null {
  const lines = useRef<LineSegments>(null)
  const wall = useRef<Mesh>(null)
  const wallMaterial = useMemo(() => gridMaterial(), [])
  useEffect(() => () => wallMaterial.dispose(), [wallMaterial])
  const walled = useRef(0)
  const shown = useRef(0)
  const labelFade = useRef(0)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const color = publicTier(height) ? SURVEY_PUBLIC : SURVEY_SEALED
  // The label beside the middle of the upright edge nearest the camera: that edge stands in the middle of the picture
  // whatever the tier, clear of the HUD round the screen's edges, and it is an edge of the length it names.
  const spot = useMemo<[number, number, number]>(() => [0, 0, 0], [])
  const follow = useMemo(() => (): [number, number, number] => {
    if (!box) return spot
    const [cx, cy, cz] = box.centre, [sx, , sz] = box.size
    const p = camera.position
    spot[0] = cx + (p.x >= cx ? sx / 2 : -sx / 2)
    spot[1] = cy
    spot[2] = cz + (p.z >= cz ? sz / 2 : -sz / 2)
    return spot
  }, [box, camera, spot])

  useFrame((_, dt) => {
    const l = lines.current
    if (!l || !box) return
    const k = 1 - Math.exp(-dt / EASE_S)
    shown.current += (want - shown.current) * k
    if (Math.abs(want - shown.current) < 0.002) shown.current = want
    // How big it is on screen: its edge over its distance, in CSS px.
    const dx = box.centre[0] - camera.position.x, dy = box.centre[1] - camera.position.y, dz = box.centre[2] - camera.position.z
    const dist = Math.max(1e-9, Math.hypot(dx, dy, dz))
    const px = (box.size[0] / dist / Math.tan((camera.fov * Math.PI) / 360)) * (size.height / 2)
    const seen = Math.min(1, Math.max(0, (px - LINES_PX) / LINES_PX))
    const o = shown.current * fade.current * seen
    const m = l.material as LineBasicMaterial
    m.opacity = o
    l.visible = o > 0.01
    // The walls on the chosen tier only, eased with it: the nested tiers stay lines.
    const w = wall.current
    if (w) {
      walled.current += ((want >= CHOSEN_OPACITY ? 1 : 0) - walled.current) * k
      const wo = walled.current * fade.current * seen
      w.visible = wo > 0.01
      if (w.visible) {
        tickWallClock()
        wallMaterial.uniforms.opacity.value = SURVEY_WALL * wo
      }
    }
    const lab = Math.min(1, Math.max(0, (px - LABEL_PX) / (LABEL_PX * 0.5)))
    labelFade.current = Math.min(1, shown.current / CHOSEN_OPACITY) * fade.current * lab * (want > 0 ? 1 : 0)
  })

  // The wall's grid measured from the box's own low corner, as Rooms measures its walls.
  useEffect(() => {
    if (!box) return
    setGrid(wallMaterial, color, SURVEY_WALL, height, [box.centre[0] - box.size[0] / 2, box.centre[1] - box.size[1] / 2, box.centre[2] - box.size[2] / 2])
  }, [box, color, height, wallMaterial])

  if (!box) return null
  return (
    <group name={`marker-survey-h${height}`}>
      <mesh ref={wall} name={`marker-survey-wall-h${height}`} geometry={UNIT_BOX} material={wallMaterial} position={box.centre} scale={box.size} frustumCulled={false} renderOrder={WALL_RENDER_ORDER} visible={false} />
      <lineSegments ref={lines} geometry={EDGES} position={box.centre} scale={box.size} frustumCulled={false} renderOrder={9} visible={false}>
        <lineBasicMaterial color={color} toneMapped={false} transparent opacity={0} depthTest={false} depthWrite={false} fog={false} />
      </lineSegments>
      <WorldLabel text={edgeLabel(height)} color="#ffffff" follow={follow} offsetPx={[8, 0]} px={12} align="left" fade={labelFade} onTop />
    </group>
  )
}

/** Your point when you are too small to see: a crisp white dot and a faint halo, over everything. */
function YouDot({ at, fade }: { at: [number, number, number]; fade: { current: number } }): JSX.Element {
  const dot = useRef<Points>(null)
  const halo = useRef<Points>(null)
  const geometry = useMemo(() => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3)); return g }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(() => {
    const far = Math.min(1, Math.max(0, (surveyCam.gibsons - DOT_FROM_GIBSONS) / DOT_FROM_GIBSONS))
    const o = far * fade.current
    for (const [p, base] of [[dot.current, 1], [halo.current, 0.28]] as const) {
      if (!p) continue
      p.visible = o > 0.01
      ;(p.material as { opacity: number }).opacity = o * base
    }
  })
  return (
    <group position={at}>
      <points ref={halo} geometry={geometry} frustumCulled={false} renderOrder={11} visible={false}>
        <pointsMaterial color={SURVEY_SEALED} size={13} sizeAttenuation={false} transparent opacity={0} depthTest={false} depthWrite={false} toneMapped={false} fog={false} />
      </points>
      <points ref={dot} geometry={geometry} frustumCulled={false} renderOrder={12} visible={false}>
        <pointsMaterial color="#ffffff" size={5} sizeAttenuation={false} transparent opacity={0} depthTest={false} depthWrite={false} toneMapped={false} fog={false} />
      </points>
    </group>
  )
}

export function MarkerSurveyBox({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const active = useMarkerSurvey((s) => s.active)
  const tier = useMarkerSurvey((s) => s.tier)
  const at = useMarkerSurvey((s) => s.at)
  const leaving = useMarkerSurvey((s) => s.leaving)
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)

  // The card, measured while the survey is up: now, on a resize, and a few times a second for a card that changes size.
  useEffect(() => {
    if (!active) return
    measureSurveyCard()
    const id = window.setInterval(measureSurveyCard, MEASURE_MS)
    window.addEventListener('resize', measureSurveyCard)
    return () => { window.clearInterval(id); window.removeEventListener('resize', measureSurveyCard) }
  }, [active])

  const fade = useRef(0)
  useFrame((_, dt) => {
    const want = active && !leaving ? 1 : 0
    fade.current += (want - fade.current) * (1 - Math.exp(-dt / (want ? 0.35 : 0.2)))
    if (Math.abs(want - fade.current) < 0.002) fade.current = want
  })

  const place = useMemo(() => {
    if (!active || !at) return null
    const origin = alignedOrigin(anchor, scaleExp)
    const boxes = SURVEY_TIERS.map((t) => drawnRegion(at, origin, t.height, scaleExp, axes, Number.MAX_SAFE_INTEGER))
    return { boxes, you: itemCentre(at as Position, origin, scaleExp, axes) }
  }, [active, at, anchor, scaleExp, axes])

  if (!place || tier === null) return null
  return (
    <group name="marker-survey">
      {SURVEY_TIERS.map((t, i) => (
        <SurveyTier key={t.height} height={t.height} box={place.boxes[i]} want={t.height === tier ? CHOSEN_OPACITY : t.height < tier ? NESTED_OPACITY : 0} fade={fade} />
      ))}
      <YouDot at={place.you} fade={fade} />
    </group>
  )
}
