/**
 * blockTapField.test.tsx - a selected block's cube and a landfall's dot beside it, under one finger (blockTap.ts): the
 * one nearer the finger on screen has the tap, whichever is nearer the eye.
 *
 * The selected block's cube (StopCubes) takes a tap within a fingertip of its middle (24 px). A landfall's dot just
 * beside it (StopField) sits inside that reach, a little farther from the eye, round the planet's curve. A finger
 * beside the dot, off the cube's faces but inside its reach: the cube leaves the tap (nearerBlockUnder), and the dot's
 * own pick must read past the cube's hit to its dot (StopField nearestDot: another block's hit is no wall). Before,
 * the cube's hit, met first, ended the dots, and the tap selected nothing.
 *
 * The real StopCubes and StopField on R3F's own click path (test/r3fRoot.ts), at Earth's zoom (2^52), 390 by 844.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment } from 'react'
import { Mesh, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { coordToXyz } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { markerCentre, type ViewAxes } from '../../lib/space'
import type { Stop } from '../../lib/hyperspace/stops'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))
vi.mock('../../hooks/useCanvasTap', async (real) => ({ ...(await real<object>()), markSceneTapHandled: () => {} }))

import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { landfallCoordApprox } from '../../lib/hyperspace/landfall'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'
import { selectStopInScene, stopPosition, viewEarth } from '../../hud/HyperspacePanel'
import { setFingerInput } from '../../hooks/useFingerInput'
import { BLOCK_FINGER_REACH_PX } from '../blockTap'
import { earthInRender } from '../Earth'
import { StopCubes } from '../StopCubes'
import { StopField } from '../StopField'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const SELECTED = 740001
const BESIDE = 740002
const CENTRE = 1n << 84n

let r: R3fRoot

beforeEach(() => { setFingerInput(true) })
afterEach(async () => { await r?.unmount() })

/** Where an object's middle is on screen, CSS pixels. */
function project(p: Vector3): { x: number; y: number } {
  const v = p.clone().project(r.state().camera)
  return { x: (v.x + 1) / 2 * r.state().size.width, y: (1 - v.y) / 2 * r.state().size.height }
}

function cubeOf(height: number): Mesh {
  let m: Mesh | null = null
  r.state().scene.traverse((o: Object3D) => { if ((o as Mesh).isMesh && o.userData.height === height) m = o as Mesh })
  expect(m).not.toBeNull()
  return m!
}

describe('a selected cube and a dot beside it', () => {
  it('a finger beside the dot, off the cube and inside its reach: the dot\'s block, though the cube is met first', async () => {
    // Two landfalls a little apart round the planet (1.0 to 1.7 degrees, a cube's reach on screen from 14 cells off):
    // a pair found among real block hashes, so the dot and the cube stand where the app puts them.
    const hashes: string[] = []
    const dirs: number[][] = []
    for (let i = 0; i < 3000; i++) {
      const h = (0x5e000000 + i).toString(16).padStart(8, '0').repeat(8)
      const { x, y, z } = coordToXyz(landfallCoordApprox(h))
      const v = [Number(x - CENTRE), Number(y - CENTRE), Number(z - CENTRE)]
      const n = Math.hypot(v[0], v[1], v[2])
      hashes.push(h)
      dirs.push([v[0] / n, v[1] / n, v[2] / n])
    }
    let pair: [number, number] | null = null
    for (let i = 0; i < dirs.length && !pair; i++) {
      for (let j = i + 1; j < dirs.length; j++) {
        const angle = Math.acos(Math.min(1, dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] + dirs[i][2] * dirs[j][2]))
        if (angle > 0.018 && angle < 0.03) { pair = [i, j]; break }
      }
    }
    expect(pair).not.toBeNull()
    const landfall = (height: number, hash: string): Stop =>
      ({ height, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: hash, coordExact: null, coordApprox: landfallCoordApprox(hash) })
    appendStops(getStopIndex(), [landfall(SELECTED, hashes[pair![0]]), landfall(BESIDE, hashes[pair![1]])])
    mergeAll(getStopIndex())
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1, scrubHeight: null, viewOwned: false, viewedStop: null, destination: null }))
    useCyberspace.getState().setPlane(0)

    r = await r3fRoot({ width: 390, height: 844 })
    await r.render(createElement('group'))
    viewEarth()
    selectStopInScene(SELECTED)
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(useHyperspace.getState().viewedStop).toBe(SELECTED)
    await r.render(createElement(Fragment, null, createElement(StopField, { axes: AXES }), createElement(StopCubes, { axes: AXES })))

    // The camera on the planet's side the selected block faces, 14 cells off it, looking at it.
    const s = useCyberspace.getState()
    const g = earthInRender(s.anchor, s.scaleExp, 0, AXES)!
    const cube = cubeOf(SELECTED)
    const at = cube.getWorldPosition(new Vector3())
    const out = at.clone().sub(new Vector3(...g.centre)).normalize()
    const cam = r.state().camera as PerspectiveCamera
    cam.position.copy(at).addScaledVector(out, 14)
    cam.lookAt(at)
    cam.updateMatrixWorld()
    for (let i = 0; i < 4; i++) await r.frame()

    const dots = r.state().scene.getObjectsByProperty('type', 'Points')
    expect(dots.length).toBeGreaterThan(0)
    const ca = project(at)
    const cubePx = Math.abs(project(at.clone().add(new Vector3(cube.scale.x, 0, 0).applyQuaternion(cam.quaternion))).x - ca.x)
    // The dot beside: the second landfall's marker, projected.
    const bp = new Vector3(...markerCentre(stopPosition(getStopByHeight(BESIDE)!), alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, AXES))
    const cb = project(bp)
    const gap = Math.hypot(cb.x - ca.x, cb.y - ca.y)
    // Within one reach of each other, and the dot well clear of the cube's faces.
    expect(gap).toBeGreaterThan(cubePx + 6)
    expect(gap).toBeLessThan(BLOCK_FINGER_REACH_PX + 4)
    // The dot farther from the eye than the cube's middle (round the curve): the cube's hit is met first.
    expect(cam.position.distanceTo(bp)).toBeGreaterThan(cam.position.distanceTo(at))

    // A finger just past the dot from the cube: off the cube's faces, inside its reach, nearest the dot.
    const ux = (cb.x - ca.x) / gap, uy = (cb.y - ca.y) / gap
    const nearDot = { x: ca.x + ux * Math.min(gap + 2, BLOCK_FINGER_REACH_PX - 2), y: ca.y + uy * Math.min(gap + 2, BLOCK_FINGER_REACH_PX - 2) }
    await r.tap(nearDot.x, nearDot.y)
    expect(useHyperspace.getState().viewedStop).toBe(BESIDE)
  })
})
