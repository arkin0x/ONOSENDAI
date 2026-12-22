/**
 * portraitFovLens.test.tsx: the lens gives the main view's camera the angle
 * Field of view (portrait) asks for (scene/PortraitFovLens.tsx), in a real
 * R3F root (test/r3fRoot.ts): only while the screen is taller than wide,
 * never on Cyberspace TV, live as the setting and the screen change, the
 * widest the screen allows when no choice is made, and the camera untouched
 * at FOV on a wide screen.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, createElement } from 'react'
import type { PerspectiveCamera } from 'three'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { PortraitFovLens } from '../PortraitFovLens'
import { PORTRAIT_FOV_PREFIX, resetPortraitFov, sceneFov, setPortraitAcross, useSceneSize } from '../../store/portraitFov'
import { useCyberspace } from '../../store/useCyberspace'
import { useTv } from '../../store/useTv'
import { FOV, FOV_VERTICAL_MAX, acrossFov } from '../camera'

const ALICE = 'c'.repeat(64)
let root: R3fRoot | null = null
let before: { pubkey: string; npub: string }

const camera = (): PerspectiveCamera => root!.state().camera as PerspectiveCamera
const size = async (width: number, height: number): Promise<void> => { await act(async () => { root!.state().setSize(width, height) }) }
const change = async (fn: () => void): Promise<void> => { await act(async () => { fn() }) }

async function mount(width: number, height: number): Promise<void> {
  root = await r3fRoot({ width, height })
  // The app's Canvas makes its camera at FOV (Scene.tsx).
  await root.render(null)
  camera().fov = FOV
  camera().updateProjectionMatrix()
  await root.render(createElement(PortraitFovLens))
}

beforeEach(() => {
  before = useCyberspace.getState().identity
  useCyberspace.setState({ identity: { ...before, pubkey: ALICE } })
  localStorage.removeItem(PORTRAIT_FOV_PREFIX + ALICE)
  resetPortraitFov()
  useTv.setState({ on: false })
})
afterEach(async () => {
  await root?.unmount()
  root = null
  useTv.setState({ on: false })
  localStorage.removeItem(PORTRAIT_FOV_PREFIX + ALICE)
  resetPortraitFov()
  useCyberspace.setState({ identity: before })
})

describe('the portrait lens', () => {
  it('with no choice made gives the widest this upright screen allows: 76 across on 412 by 915', async () => {
    await mount(412, 915)
    expect(Math.round(acrossFov(camera().fov, 412 / 915))).toBe(76)
    expect(Math.round(camera().fov)).toBe(FOV_VERTICAL_MAX)
    expect(sceneFov()).toBe(camera().fov)
  })

  it('leaves the camera at FOV, its projection untouched, with no choice made on a wide screen', async () => {
    let updates = 0
    root = await r3fRoot({ width: 915, height: 412 })
    await root.render(null)
    camera().fov = FOV
    camera().updateProjectionMatrix()
    const update = camera().updateProjectionMatrix.bind(camera())
    camera().updateProjectionMatrix = () => { updates++; update() }
    const projection = camera().projectionMatrix.clone()
    await root.render(createElement(PortraitFovLens))
    expect(updates).toBe(0)
    expect(camera().fov).toBe(FOV)
    expect(sceneFov()).toBe(FOV)
    await root!.frame()
    expect(camera().projectionMatrix.equals(projection)).toBe(true)
  })

  it('gives the chosen angle across while the screen is taller than wide, at once', async () => {
    await mount(412, 915)
    await change(() => setPortraitAcross(60))
    expect(acrossFov(camera().fov, 412 / 915)).toBeCloseTo(60, 6)
    expect(sceneFov()).toBe(camera().fov)
    await change(() => setPortraitAcross(72))
    expect(acrossFov(camera().fov, 412 / 915)).toBeCloseTo(72, 6)
    await change(() => setPortraitAcross(null))
    expect(Math.round(acrossFov(camera().fov, 412 / 915))).toBe(76)
  })

  it('keeps FOV on a screen as wide as tall or wider, and follows a turn of the phone, telling Settings the canvas size', async () => {
    setPortraitAcross(60)
    await mount(915, 412)
    expect(camera().fov).toBe(FOV)
    await size(800, 800)
    expect(camera().fov).toBe(FOV)
    await size(412, 915)
    expect(acrossFov(camera().fov, 412 / 915)).toBeCloseTo(60, 6)
    await size(915, 412)
    expect(camera().fov).toBe(FOV)
    expect(useSceneSize.getState()).toEqual({ width: 915, height: 412 })
  })

  it('never applies on Cyberspace TV', async () => {
    setPortraitAcross(60)
    await mount(412, 915)
    expect(camera().fov).not.toBe(FOV)
    await change(() => useTv.setState({ on: true }))
    expect(camera().fov).toBe(FOV)
    await change(() => setPortraitAcross(70))
    expect(camera().fov).toBe(FOV)
    await change(() => useTv.setState({ on: false }))
    expect(acrossFov(camera().fov, 412 / 915)).toBeCloseTo(70, 6)
  })

  it('takes ?fov=NN over the stored choice', async () => {
    setPortraitAcross(40)
    resetPortraitFov('?fov=70')
    await mount(412, 915)
    expect(acrossFov(camera().fov, 412 / 915)).toBeCloseTo(70, 6)
  })
})
