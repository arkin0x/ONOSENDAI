/**
 * TvTerrain.tsx: TERRAIN's blocks on Cyberspace TV, round the avatar of a
 * TERRAIN shot, as of the tape's time (store/useTvTerrain.ts works out
 * which chunks and makes their meshes; lib/tv/terrainReader.ts reads them).
 *
 * Up to 27 chunks, each one or two meshes (solid, then see-through) placed
 * from its own corner as the viewer's field places its chunks
 * (TerrainLayer originMatrix: against the anchor the scene was committed
 * with, at the zoom), placed again only when the anchor, the zoom or the
 * axes change. A material of TV's own, so what TV does to its blocks (the
 * ant-farm cutaway, scene/tvTerrainCamera.ts) never touches the viewer's
 * field. Its edits too (scene/tvTerrainEditsFx.ts): a burst as a layer
 * reaches tape time, placed blocks dropping in and taken ones shattering,
 * and a ghost of the cells layers published soon after will place, each in
 * its chunk's frame. Block shading on the site's /tv as your own field has it (each
 * chunk's light a texture on materials of its own, store/useTvTerrain.ts
 * tvLighting); none on the stream, where every chunk draws fully lit and
 * no light is worked out. Your own field (TerrainLayer) is not drawn
 * during TV. The same drawing serves a spectation away from TV
 * (scene/FarTerrain.tsx): the blocks round the avatar you spectate, as
 * of now, without the cutaway.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, Mesh, type Data3DTexture, type Matrix4, type ShaderMaterial } from 'three'
import { tvLighting, tvTerrainEdits, useTvTerrain, type DrawnChunk } from '../store/useTvTerrain'
import { TvEditsFx } from './tvTerrainEditsFx'
import type { ChunkBase } from '../lib/terrain/coords'
import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { lightTexture, makeTerrainMaterial, type ChunkMaterials } from '../terrain/terrainMaterial'
import { craftMark, craftMeshes } from '../terrain/craftMaterial'
import { FLOATS_PER_VERTEX } from '../lib/terrain/mesh'
import { MAX_SCALE, drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { tvCutaway } from './tvTerrainCamera'
import { setNebulaFrontTargets } from './nebulaDraw'

interface Built { chunk: DrawnChunk; meshes: Mesh[]; lit: { tex: Data3DTexture; mats: ChunkMaterials } | null; mats: ChunkMaterials | null }

function drop(b: Built, g: Group): void {
  for (const m of b.meshes) { g.remove(m); m.geometry.dispose() }
  b.lit?.tex.dispose()
  b.mats?.dispose()
}

/**
 * `cutaway`: TV's ant-farm cutaway on its blocks (the default); a spectation's
 * blocks (scene/FarTerrain.tsx) are drawn whole, as your own field is.
 */
export function TvTerrain({ axes, cutaway = true }: { axes: ViewAxes; cutaway?: boolean }): JSX.Element {
  const group = useRef<Group>(null)
  // TV's own program: it wears the ant-farm cutaway its camera writes (scene/tvTerrainCamera.ts tvCutaway).
  const made = useMemo(() => makeTerrainMaterial(cutaway ? { cutaway: tvCutaway } : {}), [cutaway])
  /** What is in the scene, by chunk key. */
  const built = useRef(new Map<string, Built>())
  const placedFor = useRef('')
  const drawnWas = useRef<DrawnChunk[] | null>(null)
  // The edits: bursts as layers reach tape time, ghosts of the cells soon to be placed (scene/tvTerrainEditsFx.ts).
  const fx = useMemo(() => new TvEditsFx(), [])
  const fxDirty = useRef(false)
  const fxPlace = useRef<{ axes: ViewAxes; zoom: number }>({ axes, zoom: 0 })
  const nebulaOwner = useRef({})
  useEffect(() => { const o = nebulaOwner.current; return () => setNebulaFrontTargets(o, 0) }, [])
  const placeFx = useMemo(() => (base: ChunkBase, out: Matrix4): void => { originMatrix(base, fxPlace.current.axes, fxPlace.current.zoom, out) }, [])

  useEffect(() => {
    const g = group.current
    if (g) g.add(fx.group)
    return () => { g?.remove(fx.group); fx.dispose() }
  }, [fx])

  useEffect(() => () => {
    for (const b of built.current.values()) {
      for (const m of b.meshes) m.geometry.dispose()
      b.lit?.tex.dispose()
      b.mats?.dispose()
    }
    built.current.clear()
    made.dispose()
  }, [made])

  useFrame(() => {
    const g = group.current
    if (!g) return
    const drawn = useTvTerrain.getState().drawn
    const zoom = drawnScale()
    const plane = useCyberspace.getState().anchorPlane
    // The chunks in and out: a chunk whose mesh changed is built again.
    let added = false
    if (drawn !== drawnWas.current) {
      drawnWas.current = drawn
      const want = new Map(drawn.map((d) => [d.key, d]))
      for (const [key, b] of built.current) {
        const w = want.get(key)
        if (w && w.meshKey === b.chunk.meshKey && w.lightKey === b.chunk.lightKey) continue
        drop(b, g)
        built.current.delete(key)
      }
      for (const d of drawn) {
        if (built.current.has(d.key)) continue
        const lit = d.light ? (() => { const tex = lightTexture(d.light); return { tex, mats: made.forChunk(tex) } })() : null
        // Unlit, the shared pair; its crafted pieces need a pair of their own all the same.
        const mats = lit?.mats ?? (d.mesh.craft ? made.forChunk(null) : null)
        built.current.set(d.key, { chunk: d, meshes: buildMeshes(d, mats ?? made, g, mats), lit, mats })
        added = true
      }
    }
    if (fx.frame(tvTerrainEdits, performance.now())) fxDirty.current = true
    g.visible = built.current.size > 0 && zoom <= MAX_SCALE
    // The chunks of blocks drawn, for a nebula to lie over (nebulaDraw setNebulaFrontTargets).
    setNebulaFrontTargets(nebulaOwner.current, g.visible ? built.current.size : 0)
    if (!g.visible) return
    const layers = useLayers.getState()
    // Lit on the site by your Block shading; never on the stream (tvLighting).
    const shading = tvLighting()
    made.setView(2 ** -zoom, layers.glow, shading, false)
    const a = drawnAnchor()
    const place = `${a.x},${a.y},${a.z}|${zoom}|${axes.right.axis}${axes.right.dir}${axes.up.axis}${axes.up.dir}${axes.out.axis}${axes.out.dir}`
    const placeKey = `${place}|${shading}`
    if (placeKey === placedFor.current && !added && !fxDirty.current) return
    fxDirty.current = false
    placedFor.current = placeKey
    fxPlace.current.axes = axes
    fxPlace.current.zoom = zoom
    fx.place(placeFx, plane)
    for (const b of built.current.values()) {
      // A chunk with no light of its own is not drawn while shading is on (as the field holds one back until its light comes).
      const inPlane = b.chunk.base.plane === plane && (!shading || b.lit !== null)
      for (const m of b.meshes) {
        m.visible = inPlane
        originMatrix(b.chunk.base, axes, zoom, m.matrix)
        m.matrixWorldNeedsUpdate = true
      }
    }
  })

  return <group ref={group} name="tv-terrain" />
}

/** A chunk's meshes from its greedy mesh: the solid blocks, then the see-through ones drawn after them. */
function buildMeshes(d: DrawnChunk, made: { material: ShaderMaterial; clearMaterial: ShaderMaterial }, g: Group, mats: ChunkMaterials | null): Mesh[] {
  const out: Mesh[] = []
  const m = d.mesh
  for (const [vertices, indices, material, order] of [[m.vertices, m.indices, made.material, 0], [m.clearVertices, m.clearIndices, made.clearMaterial, 1]] as const) {
    if (indices.length === 0) continue
    const geo = new BufferGeometry()
    const ib = new InterleavedBuffer(vertices, FLOATS_PER_VERTEX)
    geo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0))
    geo.setAttribute('tile', new InterleavedBufferAttribute(ib, 1, 3))
    geo.setAttribute('face', new InterleavedBufferAttribute(ib, 1, 4))
    geo.setIndex(new BufferAttribute(indices, 1))
    geo.computeBoundingSphere()
    const mesh = new Mesh(geo, material)
    mesh.matrixAutoUpdate = false
    mesh.renderOrder = order
    mesh.name = `tv-terrain-${d.key}${order ? '-clear' : ''}`
    g.add(mesh)
    out.push(mesh)
  }
  // Its crafted pieces, whole: TV looks at a build from near.
  if (d.mesh.craft && mats) for (const mesh of craftMeshes(d.mesh.craft, mats.craft())) {
    if (craftMark(mesh)?.far) { mesh.geometry.dispose(); continue }
    mesh.matrixAutoUpdate = false
    mesh.name = `tv-terrain-${d.key}-craft`
    g.add(mesh)
    out.push(mesh)
  }
  return out
}
