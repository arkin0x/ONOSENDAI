/**
 * earthHorizon.test.tsx - EarthHorizon in a real R3F root (test/r3fRoot.ts): the solid that hides Earth's far side is
 * drawn only with the camera outside the planet from 2^40 up, never inside it, never at street or room scale, never
 * in ideaspace, and it takes no tap (arkinox, 2026-12-18; #234's black outs stay gone).
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Raycaster, Vector3, type Mesh } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { ViewAxes } from '../../lib/space'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { useCyberspace } from '../../store/useCyberspace'
import { surfacePosition } from '../../lib/earthSurface'
import { EarthHorizon } from '../EarthHorizon'
import { earthInRender } from '../Earth'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const CORE = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }

let r: R3fRoot | null = null
afterEach(async () => {
  await r?.unmount()
  r = null
  const s = useCyberspace.getState()
  if (s.focus) s.clearFocus()
})

async function mountAt(position: typeof CORE, plane: 0 | 1, scaleExp: number): Promise<R3fRoot> {
  useCyberspace.getState().viewAt(position, plane, 'PROBE', scaleExp)
  const root = await r3fRoot()
  await root.render(createElement(EarthHorizon, { axes: AXES }))
  return root
}

function solid(root: R3fRoot): Mesh | undefined {
  return root.state().scene.getObjectByName('earth-horizon') as Mesh | undefined
}

/** The camera `out` cells from Earth's centre along +Y, one frame run. */
async function cameraFromCentre(root: R3fRoot, out: number): Promise<void> {
  const s = useCyberspace.getState()
  const g = earthInRender(s.anchor, s.scaleExp, 0, AXES)!
  root.state().camera.position.set(g.centre[0], g.centre[1] + out, g.centre[2])
  root.state().camera.lookAt(g.centre[0], g.centre[1], g.centre[2])
  await root.frame()
}

describe('EarthHorizon', () => {
  it('is drawn with the camera outside the planet at 2^50, and not with it inside', async () => {
    r = await mountAt(CORE, 0, 50)
    const radius = earthInRender(useCyberspace.getState().anchor, 50, 0, AXES)!.radius
    await cameraFromCentre(r, radius * 2)
    expect(solid(r)?.visible).toBe(true)
    // Inside: at the core, half way out, and just under the ground at the pole.
    for (const out of [0, radius / 2, radius * 0.995]) {
      await cameraFromCentre(r, out)
      expect(solid(r)?.visible).toBe(false)
    }
    // Out again.
    await cameraFromCentre(r, radius * 1.01)
    expect(solid(r)?.visible).toBe(true)
  })

  it('hides the far side at the ground patch\'s zooms too, outside the planet', async () => {
    for (const scaleExp of [40, 45, 49]) {
      r = await mountAt(surfacePosition(40, -100), 0, scaleExp)
      const radius = earthInRender(useCyberspace.getState().anchor, scaleExp, 0, AXES)!.radius
      await cameraFromCentre(r, radius + 96)
      expect(solid(r)?.visible).toBe(true)
      // Under the ground at the pole (6357 km, a fifth of a percent under the mean radius): 1% down.
      await cameraFromCentre(r, radius * 0.99)
      expect(solid(r)?.visible).toBe(false)
      await r.unmount()
      r = null
    }
  })

  it('is not there at street and room scale, nor anywhere under 2^40', async () => {
    for (const scaleExp of [30, 34, 36, 39]) {
      r = await mountAt(surfacePosition(40, -100), 0, scaleExp)
      await r.frame()
      expect(solid(r)).toBeUndefined()
      await r.unmount()
      r = null
    }
  })

  it('is not there in ideaspace, which has no planet', async () => {
    r = await mountAt(CORE, 1, 50)
    await r.frame()
    expect(solid(r)).toBeUndefined()
  })

  it('takes no tap: a ray through it hits nothing', async () => {
    r = await mountAt(CORE, 0, 50)
    const g = earthInRender(useCyberspace.getState().anchor, 50, 0, AXES)!
    await cameraFromCentre(r, g.radius * 2)
    const from = r.state().camera.position.clone()
    const ray = new Raycaster(from, new Vector3(...g.centre).sub(from).normalize())
    expect(ray.intersectObject(solid(r)!, true)).toEqual([])
  })
})
