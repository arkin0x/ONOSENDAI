/**
 * earthHoldRig.test.tsx - the real rig (Scene.tsx Rig) round a pick on Earth (owner, 2026-12-13: "tapping on 3D
 * compass > Earth > a block, it will zoom way out when tapped ... it shouldnt zoom out, if anything it should zoom in a
 * bit"), and the cases the review of #1275 found the first hold got wrong:
 *   - a pick facing the camera: the globe stays its size (the camera as far from Earth's centre as it was, 26);
 *   - then the HYPERSPACE chip scrubbed to a block on the far side: the camera stays outside Earth, as far from its
 *     centre as it was (the first hold kept the shortened orbit, 14, and put the camera 3 cells from the centre);
 *   - then compass EARTH again: the globe framed at its standard 26 (the first hold left it at 15);
 *   - a dolly in or out, or a drag (the controls' start), while the hold eases: the camera stays where it was put (the
 *     first hold pushed it back to its own mark).
 *
 * In an R3F root with no WebGL (test/r3fRoot.ts) at 390 by 844, the rig's clock driven a 60th of a second a frame.
 * Each control runs in act(), so the rig's effects have run before the next frame, as a click's do in the browser.
 */

/** A control used, its effects run (as a tap's or a button's are before the next frame). */
const use = async (f: () => void): Promise<void> => { await act(async () => { f() }) }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const quiet = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
    }
  }
  return { addEventListener: () => {}, removeEventListener: () => {} }
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { createElement } from 'react'
import { act } from '@react-three/fiber'
import { Vector3, type PerspectiveCamera } from 'three'
import { Rig } from '../Scene'
import { CAMERA_FAR, CAMERA_NEAR, FOV } from '../camera'
import { earthInRender } from '../Earth'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { landfallCoordApprox } from '../../lib/hyperspace/landfall'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'
import { markerCentre } from '../../lib/space'
import { selectStopInScene, stopPosition, viewEarth, viewStop } from '../../hud/HyperspacePanel'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

const FIRST = 730000
const COUNT = 400
const STANDARD = 26

let root: R3fRoot | null = null
let clock = 0
let loaded = false
let near = 0
let far = 0

beforeEach(() => {
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  if (!loaded) {
    const stops = []
    for (let i = 0; i < COUNT; i++) {
      const hash = (FIRST + i).toString(16).padStart(8, '0').repeat(8)
      stops.push({ height: FIRST + i, kind: 'landfall' as const, merkleRoot: '0'.repeat(64), blockHash: hash, coordExact: null, coordApprox: landfallCoordApprox(hash) })
    }
    appendStops(getStopIndex(), stops)
    mergeAll(getStopIndex())
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
    loaded = true
  }
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.setState({ walking: false })
})

afterEach(async () => {
  await root?.unmount()
  root = null
  vi.restoreAllMocks()
})

interface Controls { object: PerspectiveCamera; target: Vector3; dispatchEvent: (e: { type: string }) => void }
const controls = (): Controls => root!.state().controls as unknown as Controls

async function frames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    clock += 1000 / 60
    await root!.frame()
  }
}

/** Earth's centre and radius as the rig draws it now, render cells. */
function globe(): { centre: Vector3; radius: number } {
  const s = useCyberspace.getState()
  const g = earthInRender(s.anchor, s.scaleExp, s.anchorPlane, s.axes())!
  return { centre: new Vector3(...g.centre), radius: g.radius }
}

const fromCentre = (): number => controls().object.position.distanceTo(globe().centre)
const orbit = (): number => controls().object.position.distanceTo(controls().target)

/** Compass EARTH, the rig on it: the camera on the planet's centre, the standard distance off. */
async function atEarth(): Promise<void> {
  root = await r3fRoot({ width: 390, height: 844 })
  await root.render(createElement('group'))
  ;(root.state().gl.domElement as unknown as { ownerDocument: unknown }).ownerDocument = quiet
  const cam = root.state().camera as PerspectiveCamera
  cam.fov = FOV
  cam.near = CAMERA_NEAR
  cam.far = CAMERA_FAR
  cam.aspect = 390 / 844
  cam.updateProjectionMatrix()
  viewEarth()
  await root.render(createElement(Rig))
  await frames(30)
  // The landfall facing the camera most squarely, and the one turned furthest away from it.
  const s = useCyberspace.getState()
  const g = globe()
  const eye = controls().object.position.clone().sub(g.centre).normalize()
  let best = -Infinity, worst = Infinity
  for (let i = 0; i < COUNT; i++) {
    const p = markerCentre(stopPosition(getStopByHeight(FIRST + i)!), alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, s.axes())
    const facing = new Vector3(...p).sub(g.centre).normalize().dot(eye)
    if (facing > best) { best = facing; near = FIRST + i }
    if (facing < worst) { worst = facing; far = FIRST + i }
  }
  expect(best).toBeGreaterThan(0.9)
  expect(worst).toBeLessThan(-0.9)
}

describe('the rig round a pick on Earth (390 by 844)', () => {
  it('EARTH: the camera 26 cells from the planet\'s centre', async () => {
    await atEarth()
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(fromCentre()).toBeCloseTo(STANDARD, 0)
  })

  it('a pick facing the camera, then the chip to the far side, then EARTH again: the globe never shrinks, the camera never inside it', async () => {
    await atEarth()
    const radius = globe().radius
    await use(() => selectStopInScene(near))
    await frames(180)
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)
    expect(fromCentre()).toBeCloseTo(STANDARD, 0)
    expect(orbit()).toBeLessThan(STANDARD - radius / 2)

    // The HYPERSPACE chip scrubbed to a block on the far side (LineScrubber: viewStop at the stop's own zoom).
    await use(() => viewStop(getStopByHeight(far)!))
    for (let i = 0; i < 12; i++) {
      await frames(15)
      expect(fromCentre()).toBeGreaterThan(radius)
    }
    expect(fromCentre()).toBeCloseTo(STANDARD, 0)

    // Compass EARTH again: the globe at its standard distance.
    await use(viewEarth)
    await frames(180)
    expect(orbit()).toBeCloseTo(STANDARD, 0)
    expect(fromCentre()).toBeCloseTo(STANDARD, 0)
  })

  it('a pick, then compass EARTH again: the globe at its standard 26, not where the pick left the orbit', async () => {
    await atEarth()
    await use(() => selectStopInScene(near))
    await frames(180)
    await use(viewEarth)
    await frames(180)
    expect(orbit()).toBeCloseTo(STANDARD, 0)
    expect(fromCentre()).toBeCloseTo(STANDARD, 0)
  })

  for (const [name, to] of [['in to 5', 5], ['out to 40', 40]] as const) {
    it(`a dolly ${name} 0.3 s after a pick stays where it was put`, async () => {
      await atEarth()
      await use(() => selectStopInScene(near))
      await frames(18)
      const c = controls()
      const dir = c.object.position.clone().sub(c.target).normalize()
      c.object.position.copy(c.target).addScaledVector(dir, to)
      await frames(180)
      expect(orbit()).toBeCloseTo(to, 1)
    })
  }

  it('a drag, a pinch or the wheel (the controls\' start) during the hold leaves the orbit where it was', async () => {
    await atEarth()
    await use(() => selectStopInScene(near))
    await frames(12)
    controls().dispatchEvent({ type: 'start' })
    await frames(1)
    const held = orbit()
    await frames(180)
    expect(orbit()).toBeCloseTo(held, 1)
    expect(held).toBeGreaterThan(STANDARD - globe().radius + 2)
  })
})
