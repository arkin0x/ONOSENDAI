/**
 * landfallRig.test.tsx - the real rig (Scene.tsx Rig) framing landfalls on Earth's southern side, and the one view
 * turn a stop link makes for them (store/landfallTurn.ts; owner's queue item 44, reviews of 2026-12-17).
 *
 * - Cyberspace TV's focus on southern landfalls, shot after shot, never turns the view and never grows its history;
 *   the camera is outside the planet and does not look along its own up.
 * - A stop link's landing turns the view once, so the landfall is seen from above with the sky up, outside the
 *   planet at 2^52 and after zooming in to 2^49.
 * - BACK after that turn sticks: the rig's reframe of the view change does not turn it again.
 * - SUN and the arrow keys after the turn are not undone, not even by RETURN.
 * - RETURN, or another place, puts back the view from before the turn and takes its history entry off.
 *
 * The landing is made as useCoordRoute's landOnStop makes it: turnForLandfall, viewHyperspace, armLandfallTurn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The rig and the controls listen on the window and the canvas's document; the stores keep settings in localStorage.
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
import { Vector3, type PerspectiveCamera } from 'three'
import { Rig } from '../Scene'
import { earthInRender } from '../Earth'
import { CAMERA_FAR, CAMERA_NEAR, FOV } from '../camera'
import { surfacePosition } from '../../lib/earthSurface'
import { groundRadiusCells } from '../../lib/hyperspace/landfallCamera'
import { canonicalQuaternion, pointCentre, topDownQuaternion, type Position } from '../../lib/space'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { viewHyperspace } from '../../store/useHyperspace'
import { armLandfallTurn, landfallTurnHeld, turnForLandfall } from '../../store/landfallTurn'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

const SOUTH = surfacePosition(-60, 30)
const LABEL = 'BLOCK 12 · LANDFALL'

let root: R3fRoot | null = null

beforeEach(() => {
  const cs = useCyberspace.getState()
  if (cs.focus !== null) cs.clearFocus()
  useCyberspace.setState({ view: canonicalQuaternion(), viewHistory: [], walking: false, scaleExp: 84 })
})
afterEach(async () => { await root?.unmount(); root = null })

async function rig(): Promise<void> {
  root = await r3fRoot({ width: 390, height: 844 })
  await root.render(createElement('group'))
  ;(root.state().gl.domElement as unknown as { ownerDocument: unknown }).ownerDocument = quiet
  const cam = root.state().camera as PerspectiveCamera
  cam.fov = FOV
  cam.near = CAMERA_NEAR
  cam.far = CAMERA_FAR
  cam.aspect = 390 / 844
  cam.position.set(0, 0, 26)
  cam.updateProjectionMatrix()
  await root.render(createElement(Rig))
  await frames(5)
}

async function frames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await root!.frame()
}

/** As useCoordRoute's landOnStop lands a stop link on a landfall. */
function landStopLink(p: Position = SOUTH): void {
  const turned = turnForLandfall(p, 0)
  viewHyperspace(p, 0, LABEL, 52, 12)
  if (turned) armLandfallTurn(LABEL)
}

/** The camera against the planet and the landfall at `p`: how far outside, the sky's lean on screen, the look's angle off the camera's up. */
function measure(p: Position): { outside: number; skyUp: number; offUpDeg: number } {
  const s = useCyberspace.getState()
  const cam = root!.state().camera as PerspectiveCamera
  const axes = s.axes()
  const earth = earthInRender(s.anchor, s.scaleExp, s.anchorPlane, axes)!
  const point = new Vector3(...pointCentre(p, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes))
  const centre = new Vector3(...earth.centre)
  const n = point.clone().sub(centre).normalize()
  const look = point.clone().sub(cam.position).normalize()
  const screenUp = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
  return {
    outside: cam.position.distanceTo(centre) - groundRadiusCells(p, s.scaleExp),
    skyUp: n.dot(screenUp),
    offUpDeg: (Math.acos(Math.min(1, Math.abs(look.y))) * 180) / Math.PI,
  }
}

describe('Cyberspace TV on southern landfalls', () => {
  it('never turns the view nor grows its history over 20 shots, and its first shot is outside the planet, not looking along the camera\'s up', async () => {
    await rig()
    const view = useCyberspace.getState().view
    for (let i = 0; i < 20; i++) {
      const p = surfacePosition(-25 - i * 3, -170 + i * 17)
      useCyberspace.getState().focusOn(p, 0, 'CYBERSPACE TV', 52)
      await frames(3)
      const s = useCyberspace.getState()
      expect(s.view, `shot ${i}`).toBe(view)
      expect(s.viewHistory.length, `shot ${i}`).toBe(0)
      if (i === 0) {
        const m = measure(p)
        expect(m.outside).toBeGreaterThan(5)
        expect(m.offUpDeg).toBeGreaterThan(25)
      }
    }
    expect(landfallTurnHeld()).toBe(false)
  })
})

describe('a stop link to a southern landfall', () => {
  it('turns the view once: sky up, outside the planet at 2^52 and at 2^49', async () => {
    await rig()
    const before = useCyberspace.getState().view
    landStopLink()
    await frames(5)
    const s = useCyberspace.getState()
    expect(s.view).not.toBe(before)
    expect(s.viewHistory.length).toBe(1)
    let m = measure(SOUTH)
    expect(m.outside).toBeGreaterThan(5)
    expect(m.skyUp).toBeGreaterThan(0.5)
    expect(m.offUpDeg).toBeGreaterThan(25)
    for (let i = 0; i < 3; i++) { useCyberspace.getState().adjustScale(-1); await frames(3) }
    expect(useCyberspace.getState().scaleExp).toBe(49)
    m = measure(SOUTH)
    expect(m.outside).toBeGreaterThan(5)
    expect(m.skyUp).toBeGreaterThan(0.5)
  })

  it('BACK after the turn sticks: the view change\'s reframe does not turn it again', async () => {
    await rig()
    const before = useCyberspace.getState().view
    landStopLink()
    await frames(5)
    useCyberspace.getState().popView()
    await frames(5)
    useCyberspace.getState().adjustScale(-1)
    await frames(5)
    const s = useCyberspace.getState()
    // BACK gives the view from before the turn (a copy of it, as the history keeps).
    expect(s.view.equals(before)).toBe(true)
    expect(s.viewHistory.length).toBe(0)
    expect(landfallTurnHeld()).toBe(false)
    // Still framed from outside the planet in the player's own view.
    expect(measure(SOUTH).outside).toBeGreaterThan(0.25)
  })

  it('SUN after the turn is not undone, not even by RETURN', async () => {
    await rig()
    landStopLink()
    await frames(5)
    useCyberspace.getState().resetView()
    await frames(5)
    const sun = useCyberspace.getState().view
    expect(sun.equals(topDownQuaternion())).toBe(true)
    useCyberspace.getState().clearFocus()
    await frames(5)
    expect(useCyberspace.getState().view).toBe(sun)
  })

  it('an arrow key after the turn is not undone, not even by RETURN', async () => {
    await rig()
    landStopLink()
    await frames(5)
    useCyberspace.getState().rotate('left')
    await frames(5)
    const turned = useCyberspace.getState().view
    useCyberspace.getState().clearFocus()
    await frames(5)
    expect(useCyberspace.getState().view).toBe(turned)
  })

  it('RETURN puts back the view from before the turn and takes its history entry off', async () => {
    await rig()
    const before = useCyberspace.getState().view
    landStopLink()
    await frames(5)
    useCyberspace.getState().clearFocus()
    await frames(5)
    const s = useCyberspace.getState()
    expect(s.view).toBe(before)
    expect(s.viewHistory.length).toBe(0)
    expect(landfallTurnHeld()).toBe(false)
  })

  it('another place puts it back too', async () => {
    await rig()
    const before = useCyberspace.getState().view
    landStopLink()
    await frames(5)
    viewHyperspace(surfacePosition(40, -100), 0, 'BLOCK 7 · LANDFALL', 52, 7)
    await frames(5)
    expect(useCyberspace.getState().view).toBe(before)
    expect(useCyberspace.getState().viewHistory.length).toBe(0)
  })

  it('a northern landfall turns nothing', async () => {
    await rig()
    const before = useCyberspace.getState().view
    landStopLink(surfacePosition(45, 10))
    await frames(5)
    expect(useCyberspace.getState().view).toBe(before)
    expect(useCyberspace.getState().viewHistory.length).toBe(0)
    expect(landfallTurnHeld()).toBe(false)
  })
})
