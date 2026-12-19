/**
 * stopCubesHorizon.test.tsx - a marker on a landfall is wider than the horizon solid is deep (EarthHorizon), so on the
 * near side it is drawn whole, its depth test always passing, and past the horizon it keeps its depth test so the solid hides it;
 * inside the planet and at small scales it is drawn as it always was (gate review of #1349, 2026-12-18: half the
 * selected block's yellow cube was cut away at 2^50). The cube stays on its landfall.
 *
 * HorizonTest and drawOverHorizon on their own (horizonMarks.ts), then StopCubes on R3F's own frame loop
 * (test/r3fRoot.ts) with a selected landfall at 2^50 and 2^48, the camera put outside, past and inside the planet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { AlwaysDepth, BoxGeometry, BufferGeometry, LessEqualDepth, Mesh, MeshBasicMaterial, Points, PointsMaterial, Vector3, type PerspectiveCamera } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { ViewAxes } from '../../lib/space'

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
import { HORIZON_SINK, horizonRadii } from '../../lib/earthSurface'
import { StopCubes } from '../StopCubes'
import { earthInRender } from '../Earth'
import { HORIZON_DEAD_BAND, HorizonTest, SELECTED, UNDER_SELECTED, drawOverHorizon, horizonSolid, selectedOverHorizon, wasNear } from '../horizonMarks'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const LAND = 700031
const HASH = 'c3'.repeat(32)

describe('HorizonTest: which side of the horizon a marker centre is on', () => {
  // A round planet of radius 100 at the origin, the solid sunk as EarthHorizon sinks it.
  const R = 100
  const test = new HorizonTest()
  test.solid = { centre: [0, 0, 0], scale: [R * (1 - HORIZON_SINK), R * (1 - HORIZON_SINK), R * (1 - HORIZON_SINK)] }
  test.scaleExp = 50

  it('a marker on the ground facing the camera is on the near side, so is one at the limb', () => {
    test.look(new Vector3(0, 0, 3 * R))
    expect(test.on).toBe(true)
    expect(test.nearSide(new Vector3(0, 0, R))).toBe(true)
    // Nearly at the limb from 3R out: the ground 70 degrees round from the point under the camera.
    const a = (70 * Math.PI) / 180
    expect(test.nearSide(new Vector3(R * Math.sin(a), 0, R * Math.cos(a)))).toBe(true)
  })

  it('a marker on the far side is past the horizon', () => {
    test.look(new Vector3(0, 0, 3 * R))
    expect(test.nearSide(new Vector3(0, 0, -R))).toBe(false)
    expect(test.nearSide(new Vector3(R, 0, -0.2 * R).normalize().multiplyScalar(R))).toBe(false)
  })

  it('a marker within the dead band of the limb keeps the side it had, so it never flips frame to frame', () => {
    test.look(new Vector3(0, 0, 3 * R))
    const rs = R * (1 - HORIZON_SINK)
    // Points facing the camera at a squared unit radius of k: the segment comes no nearer the centre than the point.
    const at = (k: number): Vector3 => new Vector3(0, 0, rs * Math.sqrt(k))
    const inBand = at(1 + HORIZON_DEAD_BAND / 2)
    expect(test.nearSide(inBand, true)).toBe(true)
    expect(test.nearSide(inBand, false)).toBe(false)
    const justUnder = at(1 - HORIZON_DEAD_BAND / 2)
    expect(test.nearSide(justUnder, true)).toBe(true)
    expect(test.nearSide(justUnder, false)).toBe(false)
    // Out of the band the side is the side, whatever it was.
    for (const was of [true, false]) {
      expect(test.nearSide(at(1 + 2 * HORIZON_DEAD_BAND), was)).toBe(true)
      expect(test.nearSide(at(1 - 2 * HORIZON_DEAD_BAND), was)).toBe(false)
    }
    // drawOverHorizon records the side for the next frame.
    const o = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    drawOverHorizon(o, test.nearSide(at(1.01), wasNear(o)))
    expect(wasNear(o)).toBe(true)
    expect(test.nearSide(inBand, wasNear(o))).toBe(true)
    drawOverHorizon(o, test.nearSide(at(0.99), wasNear(o)))
    expect(wasNear(o)).toBe(false)
    expect(test.nearSide(inBand, wasNear(o))).toBe(false)
  })

  it('inside the planet, below 2^40 or with no solid, nothing is on the near side: markers drawn as always', () => {
    test.look(new Vector3(0, 0, 0.5 * R))
    expect(test.on).toBe(false)
    expect(test.nearSide(new Vector3(0, 0, R))).toBe(false)
    const small = new HorizonTest()
    small.solid = test.solid
    small.scaleExp = 39
    small.look(new Vector3(0, 0, 3 * R))
    expect(small.nearSide(new Vector3(0, 0, R))).toBe(false)
    const none = new HorizonTest()
    none.scaleExp = 50
    none.look(new Vector3(0, 0, 3 * R))
    expect(none.nearSide(new Vector3(0, 0, R))).toBe(false)
  })

  it('drawOverHorizon: on the near side the depth test always passes and the mark goes before the selected cube; past it, as it was', () => {
    const m = new MeshBasicMaterial()
    const o = new Mesh(new BoxGeometry(), m)
    o.renderOrder = 3
    const version = m.version
    drawOverHorizon(o, true)
    expect(m.depthTest).toBe(true)
    expect(m.depthFunc).toBe(AlwaysDepth)
    expect(o.renderOrder).toBe(UNDER_SELECTED)
    drawOverHorizon(o, false)
    expect(m.depthFunc).toBe(LessEqualDepth)
    expect(o.renderOrder).toBe(3)
    // Render state only: never a shader rebuild.
    expect(m.version).toBe(version)
    const p = new Points(new BufferGeometry(), [new PointsMaterial(), new PointsMaterial()])
    drawOverHorizon(p, true)
    expect((p.material as PointsMaterial[]).map((x) => x.depthFunc)).toEqual([AlwaysDepth, AlwaysDepth])
  })

  it('selectedOverHorizon: the selected cube last of the marks, drawn with the transparent ones at full opacity', () => {
    const m = new MeshBasicMaterial()
    const o = new Mesh(new BoxGeometry(), m)
    selectedOverHorizon(o, true)
    expect(o.renderOrder).toBe(SELECTED)
    expect(SELECTED).toBeGreaterThan(UNDER_SELECTED)
    expect(SELECTED).toBeLessThan(0)
    expect(m.transparent).toBe(true)
    expect(m.opacity).toBe(1)
    const version = m.version
    // Only crossing the horizon rebuilds the shader, never every frame on one side.
    selectedOverHorizon(o, true)
    expect(m.version).toBe(version)
    selectedOverHorizon(o, false)
    expect(m.transparent).toBe(false)
    expect(m.depthFunc).toBe(LessEqualDepth)
    expect(o.renderOrder).toBe(0)
  })

  it('the solid is the one EarthHorizon draws, and none below 2^40 or in ideaspace', () => {
    const anchor = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }
    const s = horizonSolid(anchor, 50, 0, AXES, 1e9)!
    const r = horizonRadii(50)
    expect(s.scale).toEqual([r.equatorial, r.polar, r.equatorial])
    expect(s.centre).toEqual(earthInRender(anchor, 50, 0, AXES)!.centre)
    expect(horizonSolid(anchor, 39, 0, AXES, 1e9)).toBeNull()
    expect(horizonSolid(anchor, 50, 1, AXES, 1e9)).toBeNull()
  })
})

describe('the selected block on a landfall, seen from outside Earth', () => {
  let loaded = false
  let r: R3fRoot

  beforeEach(async () => {
    if (!loaded) {
      const index = getStopIndex()
      appendStops(index, [{ height: LAND, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: HASH, coordExact: null, coordApprox: landfallCoordApprox(HASH) }])
      mergeAll(index)
      useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
      loaded = true
    }
    useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
    useCyberspace.getState().clearFocus()
    r = await r3fRoot({ width: 390, height: 844 })
  })

  afterEach(async () => { await r.unmount() })

  /** Select the landfall at 2^zoom and draw it; `from(k)` puts the camera `k` planet radii from Earth's centre on its ray. */
  async function selected(zoom: number): Promise<{ cube: Mesh; from: (k: number) => Promise<void> }> {
    viewStop(getStopByHeight(LAND)!, 'LOOK', zoom)
    selectStopInScene(LAND)
    await r.render(createElement(StopCubes, { axes: AXES }))
    let cube: Mesh | undefined
    r.state().scene.traverse((o) => { if (o.userData.height === LAND) cube = o as Mesh })
    expect(cube).toBeDefined()
    const cs = useCyberspace.getState()
    const globe = earthInRender(cs.anchor, cs.scaleExp, cs.anchorPlane, AXES)!
    const c = new Vector3(...globe.centre)
    const at = cube!.getWorldPosition(new Vector3())
    const from = async (k: number): Promise<void> => {
      const cam = r.state().camera as PerspectiveCamera
      cam.position.copy(c).addScaledVector(at.clone().sub(c).normalize(), k * globe.radius)
      cam.lookAt(c)
      cam.updateMatrixWorld()
      for (let i = 0; i < 3; i++) await r.frame()
      // Never lifted: the cube stays on its landfall.
      expect(cube!.getWorldPosition(new Vector3()).distanceTo(at)).toBe(0)
    }
    return { cube: cube!, from }
  }

  /** Depth tested as always (the solid hides it where it is behind it), or drawn whole over the solid. */
  const depthTested = (m: Mesh): boolean => {
    const material = m.material as MeshBasicMaterial
    const over = material.depthFunc === AlwaysDepth
    // Drawn whole: last of the marks, with the transparent ones; depth tested: as it was.
    expect(m.renderOrder).toBe(over ? SELECTED : 0)
    expect(material.transparent).toBe(over)
    return !over
  }

  it('at 2^50 from 3 radii out over it: drawn whole, its depth test always passing', async () => {
    const { cube, from } = await selected(50)
    await from(3)
    expect(depthTested(cube)).toBe(false)
  })

  it('at 2^48 too', async () => {
    const { cube, from } = await selected(48)
    await from(3)
    expect(depthTested(cube)).toBe(false)
  })

  it('the camera taken round to the other side of the planet: depth tested again, so the solid hides it', async () => {
    const { cube, from } = await selected(50)
    await from(3)
    expect(depthTested(cube)).toBe(false)
    await from(-3)
    expect(depthTested(cube)).toBe(true)
  })

  it('the camera inside the planet: depth tested as always (no solid there)', async () => {
    const { cube, from } = await selected(50)
    await from(3)
    await from(0.5)
    expect(depthTested(cube)).toBe(true)
  })
})
