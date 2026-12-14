/**
 * starWorldSize.test.tsx: a Starred Place's star in a real R3F root
 * (test/r3fRoot.ts) is a size in the world, fades out with the fog with its
 * name, and takes a tap only while it shows (arkinox, 2026-12-10: "stars
 * should not be the same size regardless of distance ... this star is about
 * 25nm away and it shouldnt even be visible at this distance").
 *
 * The scene's fog is WALK's (80 to 300 cells) and the layers' reach WALK's
 * (384), the camera at the anchor's
 * cell looking down -Z, and one star straight ahead at the distance a case
 * gives. The name is caught as handed to WorldLabel, so its fade can be read.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, type MutableRefObject } from 'react'
import { Fog, type Object3D } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { Position, ViewAxes } from '../../lib/space'
import { starSide } from '../../lib/starMark'
import { fogFar, fogNear, WALK_FOG_FAR, WALK_FOG_NEAR } from '../fog'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
})
const labels: Array<{ text: string; fade?: MutableRefObject<number> }> = []
vi.mock('../WorldLabel', async (real) => ({
  ...(await real<object>()),
  WorldLabel: (p: { text: string; fade?: MutableRefObject<number> }) => { labels.push(p); return null },
}))

import { StarredMarks, starKey, useStarsShown } from '../StarredMarks'
import { useCyberspace } from '../../store/useCyberspace'
import { useStarred } from '../../store/useStarred'
import { useDrawReach } from '../buildZoom'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const HOME: Position = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
const NM = 2 ** 33 / 1e9

let r: R3fRoot | null = null
afterEach(async () => {
  await r?.unmount()
  r = null
  labels.length = 0
  useStarred.setState({ places: [], selected: null })
})

/** The star group (userData.starMark) in the scene. */
function starGroup(root: R3fRoot): Object3D {
  let found: Object3D | null = null
  root.state().scene.traverse((o) => { if (o.userData?.starMark) found = o })
  if (!found) throw new Error('no star drawn')
  return found
}

/** Puts the camera `cells` straight back from the star along +Z, looking at it, and runs a few frames. */
async function standBack(root: R3fRoot, cells: number): Promise<void> {
  const g = starGroup(root)
  root.state().camera.position.set(g.position.x, g.position.y, g.position.z + cells)
  root.state().camera.lookAt(g.position.x, g.position.y, g.position.z - 10)
  for (let i = 0; i < 3; i++) await root.frame()
}

const shownNow = (): boolean => useStarsShown.getState().shown.has(starKey(firstPlace()))
const firstPlace = () => useStarred.getState().places[0]

/**
 * A star `gibsons` straight ahead of the camera at 2^`scaleExp` (so
 * `gibsons` / 2^scaleExp cells off), after a few frames, in `fog`. With
 * `cameraCells` the star stands at the anchor and the camera that many cells
 * back from it (VIEW's orbit round the cursor).
 */
async function starAhead(gibsons: number, scaleExp = 0, fog: [number, number] = [WALK_FOG_NEAR, WALK_FOG_FAR], cameraCells?: number): Promise<R3fRoot> {
  useCyberspace.setState({ anchor: HOME, anchorPlane: 0, scaleExp })
  // The layers' reach in WALK (buildZoom.ts: 384 beyond WALK's fog), so a star 25 nm off is placed and the fog alone hides it.
  useDrawReach.setState({ reach: 384 })
  const at = { ...HOME, z: HOME.z - BigInt(Math.round(gibsons)) }
  useStarred.setState({ places: [{ input: `${at.x}, ${at.y}, ${at.z}`, label: 'Cool Waterfall', nickname: 'Cool Waterfall', plane: 0, at: 1 }], selected: null })
  const root = await r3fRoot({ width: 390, height: 844 })
  r = root
  await root.render(createElement(StarredMarks, { axes: AXES }))
  root.state().scene.fog = new Fog(0x000000, fog[0], fog[1])
  const g = starGroup(root)
  root.state().camera.position.set(g.position.x, g.position.y, g.position.z + (cameraCells ?? gibsons / 2 ** scaleExp))
  root.state().camera.lookAt(g.position)
  for (let i = 0; i < 3; i++) await root.frame()
  return root
}

describe('a starred place in WALK at 2^0', () => {
  it('1 nm off: whole, one cell across, its name whole, and a tap opens it', async () => {
    const root = await starAhead(1 * NM)
    const g = starGroup(root)
    expect(g.visible).toBe(true)
    expect(g.userData.starShare).toBe(1)
    // A size in the world, not held on screen: within the breathing's 7%.
    expect(g.scale.x).toBeGreaterThan(starSide(0) * 0.92)
    expect(g.scale.x).toBeLessThan(starSide(0) * 1.08)
    expect(labels.at(-1)?.fade?.current).toBe(1)
    await root.tap(195, 422)
    expect(useStarred.getState().selected?.input).toBe(useStarred.getState().places[0].input)
  })

  it('5 nm off: the same size in the world, so smaller on screen, and still a fingertip to tap', async () => {
    const root = await starAhead(5 * NM)
    const g = starGroup(root)
    expect(g.visible).toBe(true)
    expect(g.scale.x).toBeLessThan(starSide(0) * 1.08)
    // 20 px off the star's middle, inside the 44 px fingertip though the star is under 20 px across.
    await root.tap(195 + 18, 422)
    expect(useStarred.getState().selected).not.toBeNull()
  })

  it('25 nm off: not drawn, its name gone, and a tap on it does nothing', async () => {
    const root = await starAhead(25 * NM)
    const g = starGroup(root)
    expect(g.visible).toBe(false)
    expect(g.userData.starShare).toBe(0)
    expect(labels.at(-1)?.fade?.current).toBe(0)
    await root.tap(195, 422)
    expect(useStarred.getState().selected).toBeNull()
  })

  it('half way into the fade: dimmer, its name with it', async () => {
    // WALK's fade runs from 80 to 190 cells: 135 is its middle.
    const root = await starAhead(135)
    const k = starGroup(root).userData.starShare as number
    expect(k).toBeGreaterThan(0.3)
    expect(k).toBeLessThan(0.7)
    expect(labels.at(-1)?.fade?.current).toBe(k)
  })
})

describe('faint, far or up close (review of #1215)', () => {
  it('180 cells off in WALK: drawn faintly but takes no tap, so a shard behind keeps it, and does not count as shown', async () => {
    const root = await starAhead(180)
    const g = starGroup(root)
    expect(g.visible).toBe(true)
    expect(g.userData.starShare).toBeGreaterThan(0)
    expect(g.userData.starShare).toBeLessThan(0.15)
    expect(shownNow()).toBe(false)
    await root.tap(195, 422)
    expect(useStarred.getState().selected).toBeNull()
  })

  it('held near the edge it keeps its tap (hysteresis): shown at 150 cells, still at 158, not from fresh at 158', async () => {
    const root = await starAhead(150)
    expect(shownNow()).toBe(true)
    await standBack(root, 158)
    expect(starGroup(root).userData.starShare).toBeLessThan(0.25)
    expect(shownNow()).toBe(true)
    await root.tap(195, 422)
    expect(useStarred.getState().selected).not.toBeNull()
    await root.unmount()
    r = null
    useStarsShown.setState({ shown: new Set() })
    useStarred.setState({ selected: null })
    const fresh = await starAhead(158)
    expect(shownNow()).toBe(false)
    await fresh.tap(195, 422)
    expect(useStarred.getState().selected).toBeNull()
  })

  it('leaves the shown set when it goes', async () => {
    const root = await starAhead(1 * NM)
    expect(shownNow()).toBe(true)
    await root.unmount()
    r = null
    expect(useStarsShown.getState().shown.size).toBe(0)
  })
})

describe('zoomed out: one gibson, faded by its distance in gibsons (arkinox, 2026-12-11)', () => {
  it('the place 25 nm off, 13 cells off at 2^4, is still 25 nm off: not drawn, no tap', async () => {
    const root = await starAhead(25 * NM, 4)
    const g = starGroup(root)
    expect(g.visible).toBe(false)
    expect(labels.at(-1)?.fade?.current).toBe(0)
    await root.tap(195, 422)
    expect(useStarred.getState().selected).toBeNull()
  })

  /** A star at the VIEW cursor, the camera at the usual 26-cell orbit with the orbit's fog, at 2^`exp`. */
  const atCursor = (exp: number) => starAhead(0, exp, [fogNear('orbit', 26), fogFar('orbit', 26)], 26)

  it('VIEW at 2^0: whole and the cursor\'s size', async () => {
    const g = starGroup(await atCursor(0))
    expect(g.visible).toBe(true)
    expect(g.scale.x).toBeGreaterThan(0.92)
    expect(g.scale.x).toBeLessThan(1.08)
  })

  it('VIEW at 2^1: whole and half the cursor', async () => {
    const g = starGroup(await atCursor(1))
    expect(g.visible).toBe(true)
    expect(g.scale.x).toBeGreaterThan(starSide(1) * 0.92)
    expect(g.scale.x).toBeLessThan(starSide(1) * 1.08)
  })

  it('VIEW at 2^84, the owner\'s screenshot: not drawn, its name gone, a tap on the cursor does nothing', async () => {
    const root = await atCursor(84)
    const g = starGroup(root)
    expect(g.visible).toBe(false)
    expect(g.userData.starShare).toBe(0)
    expect(labels.at(-1)?.fade?.current).toBe(0)
    expect(shownNow()).toBe(false)
    await root.tap(195, 422)
    expect(useStarred.getState().selected).toBeNull()
  })
})
