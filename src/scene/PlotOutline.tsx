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
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { DoubleSide, type Group } from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { terrainSession, offsetOf, headNow, type TerrainSession } from '../store/useTerrain'
import { shownRevision } from '../store/terrainShare'
import { DEVELOP_BLUE } from '../terrain/holdProgress'
import { PLOT_OUTLINES_MAX, plotsToOutline } from '../terrain/plotOutline'
import { TerrainWorld } from '../lib/terrain/world'
import { NO_BLOOM_BLEND } from './shardFaces'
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
  const material = Object.assign(outlineMaterial({ color: DEVELOP_BLUE, opacity: PLOT_OPACITY, px: PLOT_PX }), NO_BLOOM_BLEND, { side: DoubleSide })
  const lines = Array.from({ length: PLOT_OUTLINES_MAX }, () => {
    const l = new LineSegments2(geometry, material)
    l.frustumCulled = false
    l.raycast = () => {}
    l.visible = false
    l.renderOrder = 3
    return l
  })
  return { geometry, material, lines }
}

/** Where the outlines find the field (the scene's own session; a test passes its own). */
export interface PlotOutlineProps {
  session?: () => TerrainSession | null
}

export function PlotOutline({ session = () => terrainSession }: PlotOutlineProps): JSX.Element {
  const group = useRef<Group>(null)
  const pool = useMemo(() => makePlotOutlines(), [])
  useEffect(() => () => { pool.geometry.dispose(); pool.material.dispose() }, [pool])
  const lookedAt = useRef(-Infinity)
  useFrame((state) => {
    const g = group.current
    if (!g) return
    sizeOutline(pool.material, state.size)
    const now = performance.now()
    if (now - lookedAt.current < LOOK_EVERY_MS) return
    lookedAt.current = now
    const s = session()
    const plots = s ? plotsToOutline(s.world.slots, shownRevision, TerrainWorld.chunkOf(...offsetOf(s, headNow()))) : []
    pool.lines.forEach((l, i) => {
      const p = plots[i]
      l.visible = !!p
      if (p) l.position.set(CHUNK_SIDE * p.off[0] + CHUNK_SIDE / 2, CHUNK_SIDE * p.off[1] + CHUNK_SIDE / 2, CHUNK_SIDE * p.off[2] + CHUNK_SIDE / 2)
    })
  })
  return (
    <group ref={group} name="terrain-plot-outlines">
      {pool.lines.map((l, i) => <primitive key={i} object={l} />)}
    </group>
  )
}
