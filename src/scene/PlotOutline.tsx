/**
 * PlotOutline.tsx - the blue outline a developed plot keeps (owner,
 * 2026-11-28: "Once complete, the chunk flashes bright and now has a blue
 * outline, and you can start building"). Which chunks: terrain/plotOutline.ts.
 *
 * Drawn inside TerrainLayer's Marks frame, as SurveyGlow is, from the same
 * chunk box a hair outside the chunk (SurveyGlow.tsx GLOW_EDGES), so it
 * never fights the blocks on its border. Plots that touch share one outline
 * (owner, 2026-12-10: "only outer edges of outer developed chunks are shown;
 * shared edges between developed chunks are hidden"; the edge rule is in
 * terrain/plotOutline.ts plotEdges): one screen-space line in a plot's blue
 * for all of them, its geometry made again only when the plots near you
 * change, never per frame. Depth tested, so blocks in front hide it; it
 * never blooms and never takes a tap. Steady: it does
 * not breathe, with reduced motion or without. The chunk's own survey glow
 * (the bright flash as DEVELOP completes) draws over it.
 *
 * From inside a plot its edges are 16 blocks away and a thin line there
 * reads faintly (the owner's note on #986), so the plot you are in also
 * glows softly: each of its six faces carries a faint blue tint, rising to
 * a light blue at its borders (a frame round every wall) and on any wall
 * you come within a few blocks of (makePlotFaces). A wall shared with
 * another plot has no glow, and a wall's border glows only where the merged
 * outline runs (terrain/plotOutline.ts plotWalls). One box for the plot you
 * are in, depth tested, never blooming, never taking a tap.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, Color, DoubleSide, Mesh, ShaderMaterial } from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { terrainSession, offsetOf, headNow, type TerrainSession } from '../store/useTerrain'
import { shownRevision } from '../store/terrainShare'
import { DEVELOP_BLUE } from '../terrain/holdProgress'
import { developedPlots, nearestPlots, outlinePositions, outlineRuns, plotEdges, plotWalls, type Cell, type PlotSlot } from '../terrain/plotOutline'
import { TerrainWorld } from '../lib/terrain/world'
import { NO_BLOOM_BLEND } from './shardFaces'
import { outlineMaterial, sizeOutline } from './hiddenParts'
import { CHUNK_SIDE } from './SurveyGlow'

/** The outline's width in CSS pixels, and how strong it is. */
const PLOT_PX = 3
const PLOT_OPACITY = 0.95
/** How often the plots are looked for, ms (they change only when a chunk is claimed or read). */
const LOOK_EVERY_MS = 400
/** How far outside the plots the outline and the wall glow sit, in blocks (half SurveyGlow's GLOW_PAD, as a lone chunk's box has always been). */
const PLOT_PAD = 0.02

/** How strong the face glow is at a face's very edge, and how quickly it fades inward (per share of the face: 10 is about 3 blocks to a third). */
export const FACE_GLOW_EDGE = 0.32
export const FACE_GLOW_FALLOFF = 10
/** A faint tint over every face, so a wall reads as the plot's even where its edges are out of view (from the middle you see only walls' middles). */
export const FACE_GLOW_BASE = 0.02
/** A wall you come near glows more, up to this much, from this many blocks away. */
export const FACE_GLOW_NEAR = 0.16
export const FACE_GLOW_NEAR_BLOCKS = 8

const faceVertex = /* glsl */ `
  attribute vec4 aBorder;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec4 vBorder;
  void main() {
    vUv = uv;
    vBorder = aBorder;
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
  varying vec4 vBorder;
  void main() {
    // 0 at the face's border, 0.5 at its middle: bright at the border, a faint tint inside.
    // A border the merged outline skips (shared with another plot) adds no glow.
    float e = min(min(mix(1.0, vUv.x, vBorder.x), mix(1.0, 1.0 - vUv.x, vBorder.y)), min(mix(1.0, vUv.y, vBorder.z), mix(1.0, 1.0 - vUv.y, vBorder.w)));
    // A wall you are near glows more (the frame's units are blocks).
    float near = 1.0 - smoothstep(1.0, uNearBlocks, distance(vWorld, cameraPosition));
    gl_FragColor = vec4(uColor, min(0.6, uBase + uEdge * exp(-e * uFalloff) + uNear * near));
  }
`

/** Which walls of the plot you are in show, and which of its borders glow (terrain/plotOutline.ts plotWalls). */
export type PlotWalls = Pick<ReturnType<typeof plotWalls>, 'face' | 'border'>

/** A lone plot: every wall shows and every border glows. */
const LONE_PLOT: PlotWalls = { face: () => true, border: () => true }

/**
 * The walls of the plot you are in: the chunk's box a hair outside it, with
 * only the walls that show, each carrying (aBorder) which of its four
 * borders glow (u = 0, u = 1, v = 0, v = 1).
 */
export function makePlotFaceGeometry(walls: PlotWalls = LONE_PLOT): BoxGeometry {
  const size = CHUNK_SIDE + 2 * PLOT_PAD
  const g = new BoxGeometry(size, size, size)
  const pos = g.attributes.position
  const uv = g.attributes.uv
  const normal = g.attributes.normal
  const index = g.index!
  const border = new Float32Array(pos.count * 4)
  const keep: number[] = []
  for (const gr of g.groups) {
    const tris = Array.from({ length: gr.count }, (_, i) => index.getX(gr.start + i))
    const verts = [...new Set(tris)]
    const n = [normal.getX(verts[0]), normal.getY(verts[0]), normal.getZ(verts[0])]
    const axis = n.findIndex((v) => Math.abs(v) > 0.5)
    if (!walls.face(axis, n[axis] > 0 ? 1 : 0)) continue
    keep.push(...tris)
    // Each border (u = 0, u = 1, v = 0, v = 1) is one of the chunk's edges: the axis its two corners differ on, and the sides of the other two.
    const at = (k: number) => verts.filter((v) => (k < 2 ? uv.getX(v) : uv.getY(v)) === (k % 2 ? 1 : 0))
    const flags = [0, 1, 2, 3].map((k) => {
      const [v0, v1] = at(k)
      const a = [pos.getX(v0), pos.getY(v0), pos.getZ(v0)]
      const b = [pos.getX(v1), pos.getY(v1), pos.getZ(v1)]
      const ea = [0, 1, 2].find((i) => a[i] !== b[i])!
      const [ob, oc] = [0, 1, 2].filter((i) => i !== ea)
      return walls.border(ea, a[ob] > 0 ? 1 : 0, a[oc] > 0 ? 1 : 0) ? 1 : 0
    })
    for (const v of verts) border.set(flags, v * 4)
  }
  g.setIndex(keep)
  g.clearGroups()
  g.setAttribute('aBorder', new BufferAttribute(border, 4))
  return g
}

/** The faces' soft edge glow for the plot you are in: the chunk's box a hair outside it, each face fading in from its borders. */
export function makePlotFaces(walls: PlotWalls = LONE_PLOT): { geometry: BoxGeometry; material: ShaderMaterial } {
  const geometry = makePlotFaceGeometry(walls)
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

/** Nothing to hit: the outline never takes a tap. */
function noRaycast(): void {}

/**
 * The plots' outline and the walls of the plot you are in, as objects made
 * once: one line over one geometry for every plot near you, and one box.
 * `update` moves them a few times a second and makes a geometry again only
 * when the plots' shape (or which walls of yours show) changes; `builds`
 * counts how often.
 */
export function makePlotOutline() {
  const material = Object.assign(outlineMaterial({ color: DEVELOP_BLUE, opacity: PLOT_OPACITY, px: PLOT_PX }), NO_BLOOM_BLEND, { side: DoubleSide })
  const line = new LineSegments2(new LineSegmentsGeometry(), material)
  line.frustumCulled = false
  line.raycast = noRaycast
  line.visible = false
  line.renderOrder = 3
  const faces = makePlotFaces()
  const faceMesh = new Mesh(faces.geometry, faces.material)
  faceMesh.raycast = noRaycast
  faceMesh.visible = false
  faceMesh.renderOrder = 2
  const builds = { outline: 0, faces: 0 }
  let shape: string | null = null
  let wallsKey = -1

  /**
   * `plots`: the ones to outline (the nearest); `all`: every developed plot
   * loaded, so an edge a drawn plot shares with one past them stays hidden.
   */
  function update(plots: readonly PlotSlot[], centre: Cell | null, all: readonly PlotSlot[] = plots): void {
    if (!plots.length) {
      line.visible = false
      faceMesh.visible = false
      return
    }
    const key = (o: readonly number[]): string => `${o[0]},${o[1]},${o[2]}`
    const developed = new Set(all.map((p) => key(p.off)))
    for (const p of plots) developed.add(key(p.off))
    const has = (x: number, y: number, z: number): boolean => developed.has(`${x},${y},${z}`)
    // The plots' shape, from their lowest corner, so the field moving under you only moves the line.
    const origin: [number, number, number] = [Infinity, Infinity, Infinity]
    for (const p of plots) for (let i = 0; i < 3; i++) origin[i] = Math.min(origin[i], p.off[i])
    const cells = plots.map((p) => p.off)
    const rel = (o: readonly number[]): string => `${o[0] - origin[0]},${o[1] - origin[1]},${o[2] - origin[2]}`
    const drawn = new Set(cells.map(key))
    // The plots just past the drawn ones (touching one) change which edges show, so they are part of the shape.
    const rim = new Set<string>()
    for (const o of cells) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const n = [o[0] + dx, o[1] + dy, o[2] + dz]
      if (!drawn.has(key(n)) && has(n[0], n[1], n[2])) rim.add(rel(n))
    }
    const now = `${cells.map(rel).sort().join(';')}|${[...rim].sort().join(';')}`
    if (now !== shape) {
      shape = now
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(outlinePositions(outlineRuns(plotEdges(cells, has)), CHUNK_SIDE, PLOT_PAD, origin))
      line.geometry.dispose()
      line.geometry = geometry
      builds.outline++
    }
    line.position.set(CHUNK_SIDE * origin[0], CHUNK_SIDE * origin[1], CHUNK_SIDE * origin[2])
    line.visible = true
    // The plot you are in (the nearest one, at your own chunk): its walls glow at their borders.
    const here = centre && plotHere(plots[0].off, centre) ? plots[0].off : null
    faceMesh.visible = !!here
    if (!here) return
    const walls = plotWalls(has, here)
    if (walls.key !== wallsKey) {
      wallsKey = walls.key
      faceMesh.geometry.dispose()
      faceMesh.geometry = makePlotFaceGeometry(walls)
      builds.faces++
    }
    faceMesh.position.set(CHUNK_SIDE * here[0] + CHUNK_SIDE / 2, CHUNK_SIDE * here[1] + CHUNK_SIDE / 2, CHUNK_SIDE * here[2] + CHUNK_SIDE / 2)
  }

  function dispose(): void {
    line.geometry.dispose()
    material.dispose()
    faceMesh.geometry.dispose()
    faces.material.dispose()
  }

  return { line, material, faceMesh, faceMaterial: faces.material, builds, update, dispose }
}

/** Where the outlines find the field (the scene's own session; a test passes its own). */
export interface PlotOutlineProps {
  session?: () => TerrainSession | null
}

export function PlotOutline({ session = () => terrainSession }: PlotOutlineProps): JSX.Element {
  const outline = useMemo(() => makePlotOutline(), [])
  useEffect(() => () => outline.dispose(), [outline])
  const lookedAt = useRef(-Infinity)
  useFrame((state) => {
    sizeOutline(outline.material, state.size)
    const now = performance.now()
    if (now - lookedAt.current < LOOK_EVERY_MS) return
    lookedAt.current = now
    const s = session()
    const centre = s ? TerrainWorld.chunkOf(...offsetOf(s, headNow())) : null
    const all = s && centre ? developedPlots(s.world.slots, shownRevision) : []
    outline.update(centre ? nearestPlots(all, centre) : [], centre, all)
  })
  return (
    <group name="terrain-plot-outlines">
      <primitive object={outline.faceMesh} />
      <primitive object={outline.line} />
    </group>
  )
}

/** Whether a plot (its chunk offset) is the one you are in (`centre`, your chunk). */
export function plotHere(off: readonly number[], centre: readonly number[]): boolean {
  return off[0] === centre[0] && off[1] === centre[1] && off[2] === centre[2]
}
