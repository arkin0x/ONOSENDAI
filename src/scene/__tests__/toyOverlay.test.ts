/**
 * toyOverlay.test.ts - the prize toys in front of blocks (owner, 2026-12-17: "item bubbles behind blocks - please fix.
 * they need to be in front"), and what that asks of the rest (review of #1327):
 *
 * - every material a toy draws with puts its depth in the front sliver, in order, once, keeping what it did before
 *   compiling (troika's text); a shared material that draws nothing is left alone;
 * - a tap or SMASH over a toy behind a block takes the toy, and the block is not struck.
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, ShaderLib, Sprite, SpriteMaterial, Vector3 } from 'three'
import { TOY_DEPTH_GLSL, keepToyDepth, toyDepthShader } from '../toyOverlay'
import { CAMERA_FAR, CAMERA_NEAR } from '../camera'
import { crossToy, pickToy, spots, TOY_NEAR } from '../toySpots'
import { terrainCursor } from '../TerrainLayer'
import { holdSmash } from '../../lib/blueprint/smashRun'
import { cancelSmashHold, useSmashHold } from '../../terrain/smashHold'
import { usePrizePick } from '../../store/usePrizePick'
import { useTerrain } from '../../store/useTerrain'
import { HAMMER_ID, emptyInventory, withHammer } from '../../lib/terrain/terrainDb'

afterEach(() => {
  spots.clear()
  cancelSmashHold()
  useSmashHold.setState({ swingAt: null })
  terrainCursor.hit = null
  terrainCursor.eye = null
  terrainCursor.look = null
  usePrizePick.setState({ open: null })
})

describe('a toy draws in front of blocks', () => {
  it("moves the depth just after gl_Position is set, in the shaders a toy draws with, once", () => {
    for (const name of ['lambert', 'basic', 'sprite', 'points'] as const) {
      const v = toyDepthShader(ShaderLib[name].vertexShader)
      expect(v.indexOf(TOY_DEPTH_GLSL), name).toBeGreaterThan(v.indexOf('gl_Position ='))
      expect(v.indexOf(TOY_DEPTH_GLSL)).toBeLessThan(v.indexOf('#include <logdepthbuf_vertex>'))
      expect(toyDepthShader(v)).toBe(v)
    }
    // A shader of its own with no log depth step: at the end of main.
    expect(toyDepthShader('void main() {\n  gl_Position = vec4(0.0);\n}').trim().endsWith(`${TOY_DEPTH_GLSL}\n}`)).toBe(true)
  })

  it('the sliver keeps depth order and lies at the front: a far toy face stays behind a near one, both before any block', () => {
    // NDC z after the line, for NDC z before (w = 1).
    const k = Number(/\* ([\d.]+) -/.exec(TOY_DEPTH_GLSL)![1])
    const moved = (z: number): number => (z + 1) * k - 1
    expect(moved(0.5)).toBeLessThan(moved(0.6))
    // A block 0.08 render cells from the eye (the near plane is at 0.05; the eye never comes this near one) is still
    // behind the farthest toy face.
    const ndc = (d: number): number => (CAMERA_FAR + CAMERA_NEAR) / (CAMERA_FAR - CAMERA_NEAR) - (2 * CAMERA_FAR * CAMERA_NEAR) / ((CAMERA_FAR - CAMERA_NEAR) * d)
    expect(moved(1)).toBeLessThan(ndc(0.08))
  })

  it('the sliver keeps a far toy\'s faces apart: at 40 gibsons, a 0.1-deep step is still over 10 steps of a 24-bit depth buffer (a 1% sliver: half of one)', () => {
    const k = Number(/\* ([\d.]+) -/.exec(TOY_DEPTH_GLSL)![1])
    const ndc = (d: number): number => (CAMERA_FAR + CAMERA_NEAR) / (CAMERA_FAR - CAMERA_NEAR) - (2 * CAMERA_FAR * CAMERA_NEAR) / ((CAMERA_FAR - CAMERA_NEAR) * d)
    // Window depth (0 to 1) after the line, for a face at d.
    const depth = (d: number): number => ((ndc(d) + 1) * k) / 2
    const steps = (depth(40.1) - depth(40)) * 2 ** 24
    expect(steps).toBeGreaterThan(10)
  })

  it('every material under a toy, once; what it did before compiling still runs; a hidden shared one is left alone', () => {
    const root = new Group()
    const face = new Mesh(undefined, new MeshLambertMaterial())
    const glow = new Sprite(new SpriteMaterial())
    const text = new Mesh(undefined, new MeshBasicMaterial())
    const before = vi.fn()
    text.material.onBeforeCompile = before
    const hit = new Mesh(undefined, new MeshBasicMaterial({ colorWrite: false }))
    root.add(face, glow, text, hit)
    expect(keepToyDepth(root)).toBe(3)
    expect(keepToyDepth(root)).toBe(0)
    const shader = { vertexShader: ShaderLib.basic.vertexShader, fragmentShader: '', uniforms: {} }
    text.material.onBeforeCompile(shader as never, null as never)
    expect(before).toHaveBeenCalledTimes(1)
    expect(shader.vertexShader).toContain(TOY_DEPTH_GLSL)
    expect(text.material.customProgramCacheKey()).toContain('toy-depth')
    expect(hit.material.customProgramCacheKey()).not.toContain('toy-depth')
  })

  it("troika's text (the toy's name) once, after troika's own, never calling itself", () => {
    // As troika-three-utils' createDerivedMaterial makes one (drei's Text): its onBeforeCompile reads as its own always;
    // one set is kept, and called after its own, on the shaders it made. It shares userData with what it derives from.
    const base = new MeshBasicMaterial()
    const own = function (this: { hook?: (s: unknown) => void }, shader: { vertexShader: string }): void {
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'void main() {\n\t// troika')
      this.hook?.(shader)
    }
    const derived = Object.create(base, {
      isDerivedMaterial: { value: true },
      customProgramCacheKey: { writable: true, configurable: true, value: () => `${base.customProgramCacheKey()}|troika` },
      onBeforeCompile: { get: () => own, set(fn) { (this as { hook?: unknown }).hook = fn } },
    }) as MeshBasicMaterial
    const text = new Mesh(undefined, derived)
    expect(keepToyDepth(text)).toBe(1)
    expect(keepToyDepth(text)).toBe(0)
    const shader = { vertexShader: ShaderLib.basic.vertexShader, fragmentShader: ShaderLib.basic.fragmentShader, uniforms: {} }
    text.material.onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader.split(TOY_DEPTH_GLSL)).toHaveLength(2)
    expect(text.material.customProgramCacheKey()).toContain('toy-depth')
    // What it derives from, which other text may draw with, is left alone.
    expect(base.customProgramCacheKey()).not.toContain('toy-depth')
  })
})

describe('a toy behind a block takes the tap', () => {
  const from = new Vector3(0.5, 0.5, 0.5)
  const ahead = new Vector3(0, 0, 1)

  it('any toy the ray crosses, whatever stands in front and however far along it; none off the ray', () => {
    // A block at 2 along the ray, the toy at 6 behind it: the toy is what is seen, and taken.
    // TerrainLayer's press passes how far the block hit stands (2.5): no longer a limit.
    spots.set('toy', new Vector3(0.5, 0.5, 6.5))
    expect(pickToy(from, ahead, 2.5)).toBe('toy')
    expect(pickToy(from, ahead)).toBe('toy')
    // Drawn (within TOY_NEAR on every axis) but farther than TOY_NEAR along the ray: still picked (review of #1327).
    const far = new Vector3(45, 45, 20)
    spots.set('toy', far.clone().add(from))
    expect(far.length()).toBeGreaterThan(TOY_NEAR)
    expect(pickToy(from, far)).toBe('toy')
    spots.set('toy', new Vector3(3.5, 0.5, 6.5))
    expect(pickToy(from, ahead, 2.5)).toBeNull()
  })

  it('SMASH over a toy opens its card and starts no hold on the block in front of it', () => {
    // SMASH needs the Hammer or the Compiler in hand (owner, 2026-12-26).
    const inv = withHammer(emptyInventory())
    useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(HAMMER_ID) } })
    spots.set('toy', new Vector3(0.5, 0.5, 6.5))
    terrainCursor.eye = [0, 0, 0]
    terrainCursor.look = [0, 0, 1]
    terrainCursor.hit = { cell: [0, 0, 2], normal: [0, 0, -1], distance: 2 } as typeof terrainCursor.hit
    expect(crossToy()).toBe('toy')
    holdSmash()
    expect(usePrizePick.getState().open).toBe('toy')
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSmashHold.getState().swingAt).toBeNull()
  })

  it('with no tool in hand F does nothing over a toy (owner, 2026-12-26); a tap still opens it (TerrainLayer pickToy)', () => {
    useTerrain.setState({ inventory: emptyInventory() })
    spots.set('toy', new Vector3(0.5, 0.5, 6.5))
    terrainCursor.eye = [0, 0, 0]
    terrainCursor.look = [0, 0, 1]
    expect(crossToy()).toBe('toy')
    holdSmash()
    expect(usePrizePick.getState().open).toBeNull()
    expect(pickToy(new Vector3(0.5, 0.5, 0.5), new Vector3(0, 0, 1))).toBe('toy')
  })
})
