/**
 * stopCubesSelected.test.tsx - a selected hyperjump block is the bright, glowing, spinning yellow cube however it was
 * selected, one cell across (never under a gibson) at small scales; a block not selected is a gold cube of the same
 * size, still and unlit by the bloom; in a wide view, where the cube would be under 16 px, both are held at 16 px; and
 * coarser than the cells (2^40) each keeps the marker it had before (owner, 2026-12-11: "this is how the block should look all the time when selected and at small
 * scales -- see right now it only looks like this when the hyperspace chip is open, even though it's selected. when
 * not selected, it should be a more golden, non-glowing cube that isnt rotating, but still the same size").
 *
 * StopCubes on R3F's own frame loop (test/r3fRoot.ts): two ports three cells apart in ideaspace at 2^4, the camera ten
 * cells off, where a cell is about 86 px on screen; two more at 2^40; and two landfalls at 2^4 in dataspace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { CustomBlending, NormalBlending, Vector3, ZeroFactor, type Mesh, type MeshBasicMaterial, type PerspectiveCamera } from 'three'
import { xyzToCoord } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { ViewAxes } from '../../lib/space'
import type { Stop } from '../../lib/hyperspace/stops'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { landfallCoordApprox } from '../../lib/hyperspace/landfall'
import { selectStopInScene, viewStop } from '../../hud/HyperspacePanel'
import { selectedBlockOf } from '../../hud/LineScrubber'
import { markerSide, projScaleOf, DEST_CUBE_PX, FLEET_CUBE_PX } from '../../lib/markerSize'
import { BLOCK_CUBE_MIN_PX, blockCubeSide } from '../../lib/hyperspace/blockCube'
import { StopCubes } from '../StopCubes'
import { GOLD_DEFINES, GOLD_METAL, GOLD_SKY_FRAME } from '../goldEnv'
import { renderDirection } from '../../lib/space'
import { blockShells } from '../blockShells'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const ZOOM = 4
const BLOCK = 700001
const NEIGHBOUR = 700002
const BASE = { x: (1n << 84n) + (12345n << 20n), y: (1n << 84n) + (777n << 20n), z: (1n << 84n) + (4242n << 20n) }

/** Coarser than the cells: two ports three cells apart at 2^40, far from the others. */
const COARSE = 40
const COARSE_BLOCK = 700011
const COARSE_NEIGHBOUR = 700012
/** A landfall (dataspace), placed by its block hash as every landfall is. */
const LAND = 700021

function stop(height: number, kind: Stop['kind'], dx: bigint, dy = 0n): Stop {
  const c = xyzToCoord(BASE.x + dx, BASE.y + dy, BASE.z, kind === 'port' ? 1 : 0)
  return { height, kind, merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c }
}

let loaded = false
let r: R3fRoot

beforeEach(async () => {
  if (!loaded) {
    const index = getStopIndex()
    // Each neighbour three cells along x at its zoom.
    const far = 1n << 70n
    appendStops(index, [
      stop(BLOCK, 'port', 0n), stop(NEIGHBOUR, 'port', 3n << BigInt(ZOOM)),
      stop(COARSE_BLOCK, 'port', 0n, far), stop(COARSE_NEIGHBOUR, 'port', 3n << BigInt(COARSE), far),
      { height: LAND, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: 'ab'.repeat(32), coordExact: null, coordApprox: landfallCoordApprox('ab'.repeat(32)) },
    ])
    mergeAll(index)
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
    loaded = true
  }
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.getState().clearFocus()
  r = await r3fRoot()
})

afterEach(async () => { await r.unmount() })

/** Look at a block at 2^zoom with nothing selected: a view of the place, not of the block. */
function lookAtBlock(height = BLOCK, zoom = ZOOM): void {
  viewStop(getStopByHeight(height)!, 'LOOK', zoom)
  useHyperspace.setState({ viewOwned: false, viewedStop: null })
}

/** The block cubes drawn (visible), by height. */
function cubes(): Map<number, Mesh> {
  const out = new Map<number, Mesh>()
  r.state().scene.traverseVisible((o) => {
    if (!(o as Mesh).isMesh || typeof o.userData.height !== 'number') return
    expect(out.has(o.userData.height as number)).toBe(false)
    out.set(o.userData.height as number, o as Mesh)
  })
  return out
}

async function draw(frames = 3): Promise<void> {
  await r.render(createElement(StopCubes, { axes: AXES }))
  for (let i = 0; i < frames; i++) await r.frame()
}

function colourOf(m: Mesh): string { return `#${(m.material as MeshBasicMaterial).color.getHexString()}` }

/** Whether the cube turns between frames. */
async function spins(m: Mesh): Promise<boolean> {
  const a = m.rotation.y
  await r.frame()
  return m.rotation.y !== a
}

function expectSelectedCube(m: Mesh): void {
  expect(colourOf(m)).toBe('#ffff00')
  // Glowing: drawn past the tone map, ordinary blending, so the bloom reads it.
  expect((m.material as MeshBasicMaterial).toneMapped).toBe(false)
  expect(m.userData.stopLook).toBe('cube')
  expect(m.scale.x).toBeCloseTo(blockCubeSide(ZOOM), 9)
  expect(m.scale.x).toBe(1)
}

describe('a selected hyperjump block at a small scale', () => {
  it('selected by a tap in the scene (the chip shut): the yellow cube, one cell, spinning', async () => {
    lookAtBlock()
    selectStopInScene(BLOCK)
    const cs = useCyberspace.getState()
    const hs = useHyperspace.getState()
    expect(selectedBlockOf(hs.viewOwned, hs.viewedStop, cs.focus, cs.cursor, cs.anchorPlane)).toBe(BLOCK)
    expect(hs.scrubHeight).toBeNull()
    await draw()
    const m = cubes().get(BLOCK)!
    expectSelectedCube(m)
    expect(await spins(m)).toBe(true)
  })

  it('selected with the HYPERSPACE chip open (the scrubber on it): the same cube', async () => {
    lookAtBlock()
    selectStopInScene(BLOCK)
    useHyperspace.getState().setScrubHeight(BLOCK)
    await draw()
    const m = cubes().get(BLOCK)!
    expectSelectedCube(m)
    expect(await spins(m)).toBe(true)
  })

  it('a block not selected: a gold cube the same size, still, and blended so the bloom passes it by', async () => {
    lookAtBlock()
    selectStopInScene(BLOCK)
    await draw()
    const n = cubes().get(NEIGHBOUR)!
    expect(n).toBeDefined()
    expect(n.userData.stopLook).toBe('gold')
    expect(n.scale.x).toBe(cubes().get(BLOCK)!.scale.x)
    expect(colourOf(n)).not.toBe('#ffff00')
    expect(colourOf(n)).not.toBe('#f7931a')
    const mat = n.material as MeshBasicMaterial
    expect(mat.blending).toBe(CustomBlending)
    // Its alpha is never written: the bloom reads a texel without alpha as dark (worldBloom.tsx).
    expect(mat.blendDstAlpha).toBe(ZeroFactor)
    expect(mat.blendSrcAlpha).toBe(ZeroFactor)
    // Polished gold (owner, 2026-12-14): the shared gold shader (the studio per pixel), past the tone map, colour white.
    expect(mat.onBeforeCompile).toBe(GOLD_METAL.onBeforeCompile)
    expect(mat.customProgramCacheKey()).toBe(GOLD_METAL.customProgramCacheKey())
    expect(mat.defines).toEqual(GOLD_DEFINES)
    // Its sky turned as the scene's: the render direction the black sun is drawn at reads +Z_cs.
    const sun = new Vector3(...renderDirection(AXES, 'z')).applyMatrix3(GOLD_SKY_FRAME)
    expect([sun.x + 0, sun.y + 0, sun.z + 0]).toEqual([0, 0, 1])
    expect(mat.toneMapped).toBe(false)
    expect(colourOf(n)).toBe('#ffffff')
    expect(await spins(n)).toBe(false)
  })

  it('every gold cube shares the one gold shader: nothing made per cube or per frame', async () => {
    lookAtBlock()
    await draw()
    for (const m of cubes().values()) {
      expect((m.material as MeshBasicMaterial).onBeforeCompile).toBe(GOLD_METAL.onBeforeCompile)
      expect((m.material as MeshBasicMaterial).defines).toEqual(GOLD_DEFINES)
    }
    const versions = [...cubes().values()].map((m) => (m.material as MeshBasicMaterial).version)
    await r.frame()
    await r.frame()
    expect([...cubes().values()].map((m) => (m.material as MeshBasicMaterial).version)).toEqual(versions)
  })

  it('nothing selected: every block is gold, none yellow', async () => {
    lookAtBlock()
    await draw()
    for (const m of cubes().values()) expect(m.userData.stopLook).toBe('gold')
  })
})

describe('in a wide view, where one cell is under 16 px on screen', () => {
  async function farCamera(): Promise<{ depth: (m: Mesh) => number; proj: number }> {
    const cam = r.state().camera as PerspectiveCamera
    cam.position.set(0, 0, 100)
    cam.updateMatrixWorld()
    const proj = projScaleOf(r.state().size.height, cam.fov)
    // One cell from 100 units off: about 8.6 px.
    expect(proj / 100).toBeLessThan(BLOCK_CUBE_MIN_PX)
    return { proj, depth: (m: Mesh) => cam.position.distanceTo(m.getWorldPosition(m.position.clone())) }
  }

  for (const how of ['a tap alone, the chip shut', 'the chip open'] as const) {
    it(`selected by ${how}: the cube swaps to the yellow marker held at 16 px, still spinning`, async () => {
      lookAtBlock()
      selectStopInScene(BLOCK)
      if (how === 'the chip open') useHyperspace.getState().setScrubHeight(BLOCK)
      await draw(1)
      const { proj, depth } = await farCamera()
      await r.frame()
      await r.frame()
      const m = cubes().get(BLOCK)!
      expect(m.userData.stopLook).toBe('marker')
      expect(colourOf(m)).toBe('#ffff00')
      expect(m.scale.x).toBeCloseTo(markerSide(2 ** -ZOOM, DEST_CUBE_PX, depth(m), proj), 6)
      expect(await spins(m)).toBe(true)
    })
  }

  it('a block not selected: the gold cube held at the same 16 px, still', async () => {
    lookAtBlock()
    selectStopInScene(BLOCK)
    await draw(1)
    const { proj, depth } = await farCamera()
    await r.frame()
    await r.frame()
    const n = cubes().get(NEIGHBOUR)!
    expect(n.userData.stopLook).toBe('gold-marker')
    expect(colourOf(n)).not.toBe('#ffff00')
    expect(colourOf(n)).not.toBe('#f7931a')
    expect((n.material as MeshBasicMaterial).blending).toBe(CustomBlending)
    expect(n.scale.x).toBeCloseTo(markerSide(2 ** -ZOOM, DEST_CUBE_PX, depth(n), proj), 6)
    expect(await spins(n)).toBe(false)
  })
})

describe('coarser than the cells (2^40): the blocks keep their markers', () => {
  it('the selected block the yellow 16 px marker, a block not selected the orange fleet marker', async () => {
    lookAtBlock(COARSE_BLOCK, COARSE)
    selectStopInScene(COARSE_BLOCK)
    await draw()
    const cam = r.state().camera as PerspectiveCamera
    const proj = projScaleOf(r.state().size.height, cam.fov)
    const depth = (m: Mesh): number => cam.position.distanceTo(m.getWorldPosition(m.position.clone()))
    const m = cubes().get(COARSE_BLOCK)!
    expect(m.userData.stopLook).toBe('marker')
    expect(colourOf(m)).toBe('#ffff00')
    expect(m.scale.x).toBeCloseTo(markerSide(2 ** -COARSE, DEST_CUBE_PX, depth(m), proj), 6)
    const n = cubes().get(COARSE_NEIGHBOUR)!
    expect(n.userData.stopLook).toBe('marker')
    expect(colourOf(n)).toBe('#f7931a')
    expect((n.material as MeshBasicMaterial).blending).toBe(NormalBlending)
    // The orange fleet marker draws the plain shader (no gold define; the shader that can be gold keeps the studio
    // bound either way, goldEnv.test.ts); it goes through the tone map as it always did.
    expect((n.material as MeshBasicMaterial).defines ?? {}).not.toHaveProperty('ONOSENDAI_GOLD')
    expect((n.material as MeshBasicMaterial).toneMapped).toBe(true)
    expect(n.scale.x).toBeCloseTo(markerSide(2 ** -COARSE * 0.5, FLEET_CUBE_PX, depth(n), proj), 6)
  })
})

describe('a landfall on Earth at a small scale (the owner\'s block 218921)', () => {
  it('selected by a tap alone: the yellow cube, one cell', async () => {
    lookAtBlock(LAND, ZOOM)
    expect(useCyberspace.getState().anchorPlane).toBe(0)
    selectStopInScene(LAND)
    await draw()
    const m = cubes().get(LAND)!
    expectSelectedCube(m)
    expect(await spins(m)).toBe(true)
  })

  it('nothing selected: a gold cube, not its dot alone', async () => {
    lookAtBlock(LAND, ZOOM)
    await draw()
    const n = cubes().get(LAND)!
    expect(n.userData.stopLook).toBe('gold')
    expect(n.scale.x).toBe(1)
  })
})

describe('the far glints\' shells (scene/blockShells.ts)', () => {
  it('are written each frame, one per cube drawn: its centre, half its edge, and its turn inverted', async () => {
    lookAtBlock()
    selectStopInScene(BLOCK)
    await draw()
    const drawn = [...cubes().values()]
    expect(blockShells.count).toBe(drawn.length)
    expect(drawn.length).toBeGreaterThan(1)
    for (const m of drawn) {
      const at = m.getWorldPosition(new Vector3())
      const q = m.getWorldQuaternion(m.quaternion.clone())
      let found = false
      for (let i = 0; i < blockShells.count; i++) {
        const b = blockShells.boxes, t = blockShells.turns, j = i * 4
        if (Math.abs(b[j]! - at.x) > 1e-4 || Math.abs(b[j + 1]! - at.y) > 1e-4 || Math.abs(b[j + 2]! - at.z) > 1e-4) continue
        expect(b[j + 3]).toBeCloseTo(m.scale.x / 2, 6)
        expect([t[j], t[j + 1], t[j + 2], t[j + 3]].map((x) => +x!.toFixed(5))).toEqual([-q.x, -q.y, -q.z, q.w].map((x) => +x.toFixed(5)))
        found = true
      }
      expect(found).toBe(true)
    }
    // The selected cube spins: its shell turns with it.
    const sel = cubes().get(BLOCK)!
    expect(sel.quaternion.w).not.toBe(1)
  })

  it('are none once StopCubes is gone', async () => {
    lookAtBlock()
    await draw()
    expect(blockShells.count).toBeGreaterThan(0)
    await r.unmount()
    expect(blockShells.count).toBe(0)
    r = await r3fRoot()
  })
})
