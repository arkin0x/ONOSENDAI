/**
 * tvTerrainVines.test.tsx: Mossweave's vines grow on Cyberspace TV's blocks as on your own field's (owner,
 * 2026-12-28, TV parity: TvTerrain drew only the crafted meshes).
 *
 * - A TERRAIN chunk on TV with Mossweave draws its vines: one instanced draw riding on its crafted mesh.
 * - They keep the field's cost limits: only those in reach of TV's camera are sent, none when it is far.
 * - They wear TV's ant-farm cutaway, as the blocks they grow on do.
 * - They are let go with the chunk.
 * - They never stand in the way of TV's camera: faded out near it, and cut away along its line to the walker while its
 *   chase runs, whether or not blocks hide the walker (look review of #1658); the rest of the wall keeps them.
 *
 * Real TvTerrain in a real R3F root (test/r3fRoot.ts), its blocks handed in through store/useTvTerrain.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { Vector3, type InstancedBufferGeometry, type Mesh, type ShaderMaterial } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { TvTerrain } from '../TvTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useTvTerrain, type DrawnChunk } from '../../store/useTvTerrain'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import type { Position } from '../../lib/space'
import { BYTES, FLOATS, SIGNED } from '../../lib/materials/craft/kit'
import { VINE_FLOATS, vinesOf } from '../../lib/materials/craft/vines'
import { chunkVines } from '../../terrain/mossVines'
import { VINE_NEAR, vineLineCut, vineNearFade } from '../../terrain/tvCutGlsl'
import { tvCutaway } from '../tvTerrainCamera'

const BASE = 1n << 70n
const ANCHOR: Position = { x: BASE, y: BASE, z: BASE }

/** A wall's front faces looking along -z at z = 4: twenty across and three high (as mossVines.test.ts grows them). */
const wall = (): Float32Array => { const f: number[] = []; for (let y = 0; y < 3; y++) for (let x = 0; x < 20; x++) f.push(x + 0.5, y + 0.5, 4, 5, 1000 + 37 * x + 101 * y); return vinesOf(f) }
/** Facets of one triangle: a crafted mesh for the vines to ride on. */
const facets = (n: number) => ({ floats: new Float32Array(n * FLOATS), signed: new Int8Array(n * SIGNED), bytes: new Uint8Array(n * BYTES), indices: new Uint32Array(n ? [0, 1, 2] : []) })
const VINES = wall()

function chunk(): DrawnChunk {
  return {
    key: 'moss', base: { ...ANCHOR, plane: 0 }, meshKey: 'moss-1', light: null, lightKey: null, t: 0, sig: '',
    mesh: { vertices: new Float32Array(0), indices: new Uint32Array(0), faces: [0, 0, 0, 0, 0, 0], quads: 0, clearVertices: new Float32Array(0), clearIndices: new Uint32Array(0), craft: { solid: facets(3), glass: facets(0), vines: VINES } },
  }
}

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>

beforeEach(async () => {
  before = useCyberspace.getState()
  useCyberspace.setState({ anchor: ANCHOR, anchorPlane: 0, plane: 0, scaleExp: 0 })
  commitAnchor(ANCHOR)
  commitScale(0)
  useTvTerrain.setState({ drawn: [chunk()] })
  r = await r3fRoot()
})

afterEach(async () => {
  await r?.unmount()
  useTvTerrain.setState({ drawn: [] })
  useCyberspace.setState({ anchor: before.anchor, anchorPlane: before.anchorPlane, plane: before.plane, scaleExp: before.scaleExp })
})

const vinesIn = (): Mesh[] => { const out: Mesh[] = []; r.state().scene.traverse((o) => { if (o.name === 'moss-vines') out.push(o as Mesh) }); return out }
const sent = (m: Mesh): number => (m.geometry as InstancedBufferGeometry).instanceCount
/** The camera put at `p`, in the chunk's own blocks, and two frames drawn. */
async function eyeAt(on: Mesh, p: [number, number, number]): Promise<void> {
  r.state().camera.position.copy(on.localToWorld(new Vector3(...p)))
  r.state().camera.updateMatrixWorld()
  await r.frame()
  await r.frame()
}

describe('Mossweave vines on Cyberspace TV', () => {
  it('grow on a TERRAIN chunk\'s Mossweave, riding on its crafted mesh', async () => {
    await r.render(createElement(TvTerrain, { axes: useCyberspace.getState().axes() }))
    await r.frame()
    await r.frame()
    const vines = vinesIn()
    expect(vines).toHaveLength(1)
    expect(vines[0].parent?.name).toMatch(/^tv-terrain-moss-craft$/)
  })

  it('send only those in reach of TV\'s camera, as the field does, and none from far off', async () => {
    await r.render(createElement(TvTerrain, { axes: useCyberspace.getState().axes() }))
    await r.frame()
    const [v] = vinesIn()
    const all = VINES.length / VINE_FLOATS
    await eyeAt(v.parent as Mesh, [10, 1.5, 3])
    const near = sent(v)
    // The field's own cut from the same place (terrain/mossVines.ts).
    const field = chunkVines(VINES, { bg: { value: 0 }, shading: { value: 1 }, eyeLight: { value: 0 }, eyeReach: { value: 0 }, fogNear: { value: 0 }, fogFar: { value: 1 }, unit: { value: 1 } })
    field.cut([10, 1.5, 3])
    expect(near).toBeGreaterThan(0)
    expect(near).toBeLessThan(all)
    expect(Math.abs(near - sent(field.mesh))).toBeLessThanOrEqual(2)
    field.dispose()
    await eyeAt(v.parent as Mesh, [10, 1.5, -200])
    expect(sent(v)).toBe(0)
  })

  it('wear TV\'s ant-farm cutaway, as the blocks they grow on do', async () => {
    await r.render(createElement(TvTerrain, { axes: useCyberspace.getState().axes() }))
    await r.frame()
    const m = vinesIn()[0].material as ShaderMaterial
    expect(m.defines).toHaveProperty('TV_CUTAWAY')
    expect(m.uniforms.uCutParams).toBeDefined()
    expect(m.fragmentShader).toContain('uCutParams')
  })

  it('are let go with the chunk', async () => {
    await r.render(createElement(TvTerrain, { axes: useCyberspace.getState().axes() }))
    await r.frame()
    expect(vinesIn()).toHaveLength(1)
    useTvTerrain.setState({ drawn: [] })
    await r.frame()
    expect(vinesIn()).toHaveLength(0)
  })

  it('fade out near TV\'s camera and keep out of its line to the walker, in their shader', async () => {
    await r.render(createElement(TvTerrain, { axes: useCyberspace.getState().axes() }))
    await r.frame()
    const m = vinesIn()[0].material as ShaderMaterial
    expect(m.uniforms.uCutLine).toBe(tvCutaway.uCutLine)
    expect(m.vertexShader).toContain(`smoothstep(${VINE_NEAR[0].toFixed(2)}, ${VINE_NEAR[1].toFixed(2)}`)
    expect(m.fragmentShader).toContain('uCutLine > 0.5')
  })
})

describe('the vines and TV\'s camera (the sums the shader does)', () => {
  it('are gone within a block and a half of the camera and whole from two and a half', () => {
    expect(vineNearFade(0.5)).toBe(0)
    expect(vineNearFade(1.5)).toBe(0)
    expect(vineNearFade(2)).toBeGreaterThan(0)
    expect(vineNearFade(2)).toBeLessThan(1)
    expect(vineNearFade(2.5)).toBe(1)
    expect(vineNearFade(9)).toBe(1)
  })
  it('are cut along the line from the camera to the walker and round the walker, and kept on the rest of the wall', () => {
    // The chase hugging a wall in x = 0.5: the camera at z 4, the walker at z -1, both half a block off the wall.
    const eye = [0, 0.5, 4], walker = [0, 0, -1]
    // On the wall beside the line, halfway, and beside the walker: cut.
    expect(vineLineCut(eye, walker, [0.5, 0.3, 1.5])).toBeGreaterThan(0.9)
    expect(vineLineCut(eye, walker, [0.5, 0.2, -1])).toBe(1)
    // Further along the wall past the walker, behind the camera, and well up the wall: kept.
    expect(vineLineCut(eye, walker, [0.5, 0, -4])).toBe(0)
    expect(vineLineCut(eye, walker, [0.5, 0.5, 6])).toBe(0)
    expect(vineLineCut(eye, walker, [0.5, 3.5, 1])).toBe(0)
  })
})

describe('the live game\'s vines carry none of TV\'s code', () => {
  /** The modules a file imports, from its source. */
  const importsOf = (file: string): string[] =>
    [...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])

  it('mossVines.ts, the cut\'s GLSL and the cut\'s cone import nothing from lib/tv or TV\'s scene', () => {
    // The cone's size lives with no imports; TV's camera re-exports it (review of #1658: the vines pulled in lib/tv/director).
    expect(importsOf('../../terrain/tvCutCone.ts')).toEqual([])
    for (const f of ['../../terrain/mossVines.ts', '../../terrain/tvCutGlsl.ts']) {
      for (const m of importsOf(f)) expect(m).not.toMatch(/(^|\/)(lib\/)?tv\/|\/Tv[A-Z]|tvTerrain/)
    }
  })
})

