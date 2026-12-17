/**
 * smashFxFar.test.tsx - the Compiler's smash drawn far from the TERRAIN
 * field's origin (scene/SmashFx.tsx "Small numbers on the GPU"): the origin
 * can be up to 2^30 gibsons away (store/useTerrain.ts FAR), where a float32
 * keeps a tenth of a gibson or worse. Every place the shader is given stays
 * small, and the smash is drawn where it was.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { matchMedia?: unknown }).matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })

import { createElement } from 'react'
import { act } from '@react-three/fiber'
import { Quaternion, Vector3 } from 'three'
import type { BufferAttribute, Mesh, Object3D, Points, ShaderMaterial } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { SmashFx } from '../SmashFx'
import { setTerrainSession, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useSmashFx } from '../../store/useSmashFx'
import { viewAxes } from '../../lib/space'
import { ANCHOR_STEP, anchorOf } from '../nearAnchor'

const O = 1n << 40n
const origin = { x: O, y: O, z: O }
const FAR = 2 ** 24

describe('a smash far from the field\'s origin', () => {
  const axes = viewAxes(new Quaternion())
  let root: R3fRoot
  const find = (name: string): Object3D | undefined => root.state().scene.getObjectByName(name)

  beforeEach(async () => {
    useCyberspace.setState({ plane: 0, scaleExp: 0, anchor: { x: O + BigInt(FAR), y: O + BigInt(FAR), z: O - BigInt(FAR) } })
    // A field of your own, in your plane, kept in memory: what TERRAIN would keep (store/useTerrain.ts syncTerrain).
    const owner = useCyberspace.getState().identity.pubkey || 'local'
    setTerrainSession({ owner, plane: 0, kept: 'memory', db: null, pending: new Map(), ready: Promise.resolve(), world: { origin } } as unknown as TerrainSession)
    useSmashFx.getState().clear()
    root = await r3fRoot()
    await root.render(createElement(SmashFx, { axes }))
  })
  afterEach(async () => {
    await root?.unmount()
    useSmashFx.getState().clear()
    setTerrainSession(null)
  })

  it('every place the shader is given stays small, and each shard, mote and ring is where it was (clip of 2026-12-15)', async () => {
    // A 3 by 3 by 3 build 2^24 gibsons from the field's origin, where a float32 keeps whole gibsons only (every other one).
    const blocks: Array<{ at: [number, number, number]; id: number }> = []
    for (let i = 0; i < 27; i++) blocks.push({ at: [FAR + 1000 + (i % 3), FAR + 2000 + Math.floor(i / 9), -FAR + 3000 + (Math.floor(i / 3) % 3)], id: 1 })
    const centre: [number, number, number] = [FAR + 1001.5, FAR + 2001.5, -FAR + 3001.5]
    await act(async () => { useSmashFx.getState().start({ blocks, centre, struck: performance.now() }) })
    await root.frame()
    // Where the smash's own frame stands in the field's frame, a double (none before the fix: the field's origin).
    const near = find('smash-near')?.position ?? new Vector3()
    const inBlock = (p: number[], lo: number, hi: number): boolean => blocks.some((b) => b.at.every((a, k) => p[k] >= a + lo - 1e-6 && p[k] <= a + hi + 1e-6))

    // The shards: each starts inside its block (buildShatter: 0.1 to 0.9 of the way across), from a small number.
    const shatter = find('smash-shatter') as Mesh
    expect(shatter).toBeTruthy()
    const start = (shatter.geometry.getAttribute('aStart') as BufferAttribute).array as Float32Array
    expect(start.length).toBeGreaterThan(0)
    for (let i = 0; i < start.length; i += 4) {
      const p = [start[i] + near.x, start[i + 1] + near.y, start[i + 2] + near.z]
      expect(inBlock(p, 0.1, 0.9)).toBe(true)
      for (let k = 0; k < 3; k++) expect(Math.abs(start[i + k])).toBeLessThan(4096)
    }

    // The smoke: each mote born inside a block, from a small number.
    let dust: Points | undefined
    root.state().scene.traverse((o) => { if ((o as Points).isPoints) dust = o as Points })
    expect(dust).toBeTruthy()
    const at = (dust!.geometry.getAttribute('position') as BufferAttribute).array as Float32Array
    for (let i = 0; i < at.length; i += 3) {
      const p = [at[i] + near.x, at[i + 1] + near.y, at[i + 2] + near.z]
      expect(inBlock(p, 0, 1)).toBe(true)
      for (let k = 0; k < 3; k++) expect(Math.abs(at[i + k])).toBeLessThan(4096)
    }

    // The flash and the rings: on the build's centre, given from the frame's own origin.
    let checked = 0
    root.state().scene.traverse((o) => {
      const m = (o as Mesh).material as ShaderMaterial | undefined
      const c = m?.uniforms?.uCentre?.value as Vector3 | undefined
      if (!c || !o.visible) return
      checked++
      for (const v of c.toArray()) { expect(Math.abs(v)).toBeLessThan(4096); expect(Math.fround(v)).toBe(v) }
      expect(c.clone().add(near).toArray()).toEqual(centre)
    })
    expect(checked).toBeGreaterThan(0)
  })

  it('near the field\'s origin nothing moves, either side of it: the smash\'s frame is the field\'s, the numbers as they were', async () => {
    const blocks = [{ at: [10, 20, -30] as [number, number, number], id: 1 }, { at: [11, 20, -30] as [number, number, number], id: 1 }]
    const centre: [number, number, number] = [11, 20.5, -29.5]
    await act(async () => { useSmashFx.getState().start({ blocks, centre, struck: performance.now() }) })
    await root.frame()
    expect(find('smash-near')!.position.toArray()).toEqual([0, 0, 0])
    const start = ((find('smash-shatter') as Mesh).geometry.getAttribute('aStart') as BufferAttribute).array as Float32Array
    for (let i = 0; i < start.length; i += 4) expect(start[i + 2]).toBeLessThan(-28)
  })

  it('past a lattice step on the negative side, the anchor is the lattice point toward 0', async () => {
    const blocks = [{ at: [-1501, 20, -3000] as [number, number, number], id: 1 }]
    await act(async () => { useSmashFx.getState().start({ blocks, centre: [-1500.5, 20.5, -2999.5], struck: performance.now() }) })
    await root.frame()
    expect(find('smash-near')!.position.toArray()).toEqual([-1024, 0, -2048])
  })

  it('the anchor: 0 within a step of the origin either side, never -0; the lattice point toward 0 past it', () => {
    for (const v of [0, 0.5, -0.5, ANCHOR_STEP - 0.01, -(ANCHOR_STEP - 0.01)]) expect(Object.is(anchorOf(v), 0)).toBe(true)
    expect(anchorOf(ANCHOR_STEP)).toBe(ANCHOR_STEP)
    expect(anchorOf(-ANCHOR_STEP)).toBe(-ANCHOR_STEP)
    expect(anchorOf(2 ** 24 + 5.5)).toBe(2 ** 24)
    expect(anchorOf(-(2 ** 24) - 5.5)).toBe(-(2 ** 24))
  })
})
