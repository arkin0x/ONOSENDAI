/**
 * PlotOutline.tsx - the blue outline a developed plot keeps (owner,
 * 2026-11-28: "Once complete, the chunk flashes bright and now has a blue
 * outline, and you can start building"). Which chunks: terrain/plotOutline.ts.
 *
 * Drawn inside TerrainLayer's Marks frame, as SurveyGlow is, from the same
 * chunk box a hair outside the chunk (SurveyGlow.tsx GLOW_EDGES), so it
 * never fights the blocks on its border: one screen-space line per plot in
 * a plot's blue, all of them sharing one geometry and one material, made
 * once (a pool of PLOT_OUTLINES_MAX) and only moved. Depth tested, so blocks
 * in front hide it; it never blooms and never takes a tap. Steady: it does
 * not breathe, with reduced motion or without. The chunk's own survey glow
 * (the bright flash as DEVELOP completes) draws over it.
 *
 * From inside a plot its edges are 16 blocks away and a thin line there
 * reads faintly (the owner's note on #986), so the plot you are in also
 * glows softly: each of its six faces carries a faint blue tint, rising to
 * a light blue at its borders (a frame round every wall) and on any wall
 * you come within a few blocks of (makePlotFaces). One box for the plot you are in,
 * depth tested, never blooming, never taking a tap.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Color, DoubleSide, ShaderMaterial, type Group, type Mesh } from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { terrainSession, offsetOf, headNow, type TerrainSession } from '../store/useTerrain'
import { shownRevision } from '../store/terrainShare'
import { DEVELOP_BLUE } from '../terrain/holdProgress'
import { PLOT_OUTLINES_MAX, plotsToOutline } from '../terrain/plotOutline'
import { TerrainWorld } from '../lib/terrain/world'
import { CRISP_LINE_BLEND, CRISP_LINE_ORDER, NO_BLOOM_BLEND } from './shardFaces'
import { outlineMaterial, sizeOutline } from './hiddenParts'
import { CHUNK_SIDE, GLOW_EDGES } from './SurveyGlow'

/** The outline's width in CSS pixels, and how strong it is. */
const PLOT_PX = 3
const PLOT_OPACITY = 0.95
/** How often the plots are looked for, ms (they change only when a chunk is claimed or read). */
const LOOK_EVERY_MS = 400

/** The pool: one shared geometry and material, and PLOT_OUTLINES_MAX lines over them, all hidden. */
export function makePlotOutlines(): { geometry: LineSegmentsGeometry; material: ReturnType<typeof outlineMaterial>; lines: LineSegments2[] } {
  const geometry = new LineSegmentsGeometry()
  geometry.setPositions(GLOW_EDGES)
  // Crisp over the hX wall grid too (shardFaces.ts CRISP_LINE_BLEND).
  const material = Object.assign(outlineMaterial({ color: DEVELOP_BLUE, opacity: PLOT_OPACITY, px: PLOT_PX }), CRISP_LINE_BLEND, { side: DoubleSide })
  const lines = Array.from({ length: PLOT_OUTLINES_MAX }, () => {
    const l = new LineSegments2(geometry, material)
    l.frustumCulled = false
    l.raycast = () => {}
    l.visible = false
    l.renderOrder = CRISP_LINE_ORDER
    return l
  })
  return { geometry, material, lines }
}

/** How strong the face glow is at a face's very edge, and how quickly it fades inward (per share of the face: 10 is about 3 blocks to a third). */
export const FACE_GLOW_EDGE = 0.32
export const FACE_GLOW_FALLOFF = 10
/** A faint tint over every face, so a wall reads as the plot's even where its edges are out of view (from the middle you see only walls' middles). */
export const FACE_GLOW_BASE = 0.02
/** A wall you come near glows more, up to this much, from this many blocks away. */
export const FACE_GLOW_NEAR = 0.16
export const FACE_GLOW_NEAR_BLOCKS = 8

const faceVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
const faceFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uEdge;
  uniform float uFalloff;
  uniform float uBase;
  uniform float uNear;
  uniform float uNearBlocks;
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    // 0 at the face's border, 0.5 at its middle: bright at the border, a faint tint inside.
    float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    // A wall you are near glows more (the frame's units are blocks).
    float near = 1.0 - smoothstep(1.0, uNearBlocks, distance(vWorld, cameraPosition));
    gl_FragColor = vec4(uColor, min(0.6, uBase + uEdge * exp(-e * uFalloff) + uNear * near));
  }
`

/** The faces' soft edge glow for the plot you are in: the chunk's box a hair outside it, each face fading in from its borders. */
export function makePlotFaces(): { geometry: BoxGeometry; material: ShaderMaterial } {
  const pad = 0.04
  const geometry = new BoxGeometry(CHUNK_SIDE + pad, CHUNK_SIDE + pad, CHUNK_SIDE + pad)
  const material = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(DEVELOP_BLUE) }, uEdge: { value: FACE_GLOW_EDGE }, uFalloff: { value: FACE_GLOW_FALLOFF },
      uBase: { value: FACE_GLOW_BASE }, uNear: { value: FACE_GLOW_NEAR }, uNearBlocks: { value: FACE_GLOW_NEAR_BLOCKS },
    },
    vertexShader: faceVertex, fragmentShader: faceFragment,
    transparent: true, depthTest: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, ...NO_BLOOM_BLEND,
  })
  return { geometry, material }
}

/** Where the outlines find the field (the scene's own session; a test passes its own). */
export interface PlotOutlineProps {
  session?: () => TerrainSession | null
}

export function PlotOutline({ session = () => terrainSession }: PlotOutlineProps): JSX.Element {
  const group = useRef<Group>(null)
  const pool = useMemo(() => makePlotOutlines(), [])
  const faces = useMemo(() => makePlotFaces(), [])
  const faceMesh = useRef<Mesh>(null)
  useEffect(() => () => { pool.geometry.dispose(); pool.material.dispose(); faces.geometry.dispose(); faces.material.dispose() }, [pool, faces])
  const lookedAt = useRef(-Infinity)
  useFrame((state) => {
    const g = group.current
    if (!g) return
    sizeOutline(pool.material, state.size)
    const now = performance.now()
    if (now - lookedAt.current < LOOK_EVERY_MS) return
    lookedAt.current = now
    const s = session()
    const centre = s ? TerrainWorld.chunkOf(...offsetOf(s, headNow())) : null
    const plots = s && centre ? plotsToOutline(s.world.slots, shownRevision, centre) : []
    pool.lines.forEach((l, i) => {
      const p = plots[i]
      l.visible = !!p
      if (p) l.position.set(CHUNK_SIDE * p.off[0] + CHUNK_SIDE / 2, CHUNK_SIDE * p.off[1] + CHUNK_SIDE / 2, CHUNK_SIDE * p.off[2] + CHUNK_SIDE / 2)
    })
    // The plot you are in (the nearest one, at your own chunk): its faces glow at their borders.
    const m = faceMesh.current
    const here = plots[0] && centre && plotHere(plots[0].off, centre) ? plots[0] : null
    if (m) {
      m.visible = !!here
      if (here) m.position.set(CHUNK_SIDE * here.off[0] + CHUNK_SIDE / 2, CHUNK_SIDE * here.off[1] + CHUNK_SIDE / 2, CHUNK_SIDE * here.off[2] + CHUNK_SIDE / 2)
    }
  })
  return (
    <group ref={group} name="terrain-plot-outlines">
      <mesh ref={faceMesh} geometry={faces.geometry} material={faces.material} renderOrder={2} visible={false} raycast={() => {}} />
      {pool.lines.map((l, i) => <primitive key={i} object={l} />)}
    </group>
  )
}

/** Whether a plot (its chunk offset) is the one you are in (`centre`, your chunk). */
export function plotHere(off: readonly number[], centre: readonly number[]): boolean {
  return off[0] === centre[0] && off[1] === centre[1] && off[2] === centre[2]
}
