/**
 * planeSwitchLayers.test.tsx - every scene layer that follows the plane, drawn
 * in a real R3F root (test/r3fRoot.ts) while the plane is switched once and
 * then 50 times, a frame between each: at your head, viewing EARTH, and in
 * a free view. None may throw in render, in a frame or in an effect
 * (arkinox, 2026-11-29: "switching planes can cause crashes").
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Component, createElement, type ComponentType, type ReactNode } from 'react'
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
  // StopField, StopCubes and SphereOfInterest read the window (DEV handles, the page's size).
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
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { useCyberspace } from '../../store/useCyberspace'
import { viewHyperspace } from '../../store/useHyperspace'
import { Earth } from '../Earth'
import { EarthPatch } from '../EarthPatch'
import { EarthHorizon } from '../EarthHorizon'
import { EarthPin } from '../EarthPin'
import { StopField } from '../StopField'
import { StopCubes } from '../StopCubes'
import { StopBurst } from '../StopBurst'
import { WorldShards } from '../WorldShards'
import { PresenceAvatars } from '../PresenceAvatars'
import { TargetAvatars } from '../TargetAvatars'
import { Cursor } from '../Cursor'
import { SphereOfInterest } from '../SphereOfInterest'
import { AudioSpheres } from '../AudioSpheres'
import { ChestLooks } from '../ChestLooks'
import { GameRegionBox } from '../GameRegionBox'
import { SecretRegions } from '../SecretRegions'
import { WorldSeeds } from '../WorldSeeds'
import { StarredMarks } from '../StarredMarks'
import { TourLine } from '../TourLine'
import { TransitAvatar } from '../TransitAvatar'
import { CoveringBox } from '../CoveringBox'
import { ScanRegionBox } from '../ScanRegionBox'
import { TutorialTarget } from '../TutorialTarget'
import { PrizeToys } from '../PrizeToys'
import { QuarryFx } from '../QuarryFx'
import { TerrainLayer } from '../TerrainLayer'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const EARTH = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }

const LAYERS: Array<[string, ComponentType<{ axes: ViewAxes }>]> = [
  ['Earth', Earth], ['EarthPatch', EarthPatch], ['EarthHorizon', EarthHorizon], ['EarthPin', EarthPin], ['StopField', StopField], ['StopCubes', StopCubes],
  ['StopBurst', StopBurst], ['WorldShards', WorldShards], ['PresenceAvatars', PresenceAvatars], ['TargetAvatars', TargetAvatars],
  ['Cursor', Cursor], ['SphereOfInterest', SphereOfInterest], ['AudioSpheres', AudioSpheres], ['ChestLooks', ChestLooks],
  ['GameRegionBox', GameRegionBox], ['SecretRegions', SecretRegions], ['WorldSeeds', WorldSeeds], ['StarredMarks', StarredMarks],
  ['TourLine', TourLine], ['TransitAvatar', TransitAvatar], ['CoveringBox', CoveringBox], ['ScanRegionBox', ScanRegionBox],
  ['TutorialTarget', TutorialTarget], ['PrizeToys', PrizeToys], ['QuarryFx', QuarryFx], ['TerrainLayer', TerrainLayer],
]

/** Catches what a layer throws in render, so the test can name it. */
class Catch extends Component<{ onError: (e: Error) => void; children?: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  componentDidCatch(e: Error): void { this.props.onError(e) }
  render(): ReactNode { return this.state.failed ? null : this.props.children }
}

let r: R3fRoot | null = null
afterEach(async () => {
  await r?.unmount()
  r = null
  const s = useCyberspace.getState()
  if (s.focus) s.clearFocus()
  if (s.plane !== s.headPlane || s.anchorPlane !== s.headPlane) s.setPlane(s.headPlane)
})

const CONTEXTS: Array<[string, () => void]> = [
  ['at your head', () => {}],
  ['viewing EARTH', () => { useCyberspace.getState().setPlane(0); viewHyperspace(EARTH, 0, 'EARTH', 52, null) }],
  ['in a free view', () => { const p = useCyberspace.getState().position; useCyberspace.getState().viewAt({ ...p, x: p.x + 300n }, useCyberspace.getState().headPlane, 'PROBE') }],
]

describe('scene layers through a plane switch', () => {
  for (const [where, setUp] of CONTEXTS) {
    it(`none throws ${where}`, async () => {
      const thrown: string[] = []
      const logged: string[] = []
      const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(' ').slice(0, 300)) })
      try {
        setUp()
        r = await r3fRoot()
        await r.render(createElement('group', null, ...LAYERS.map(([name, L]) => createElement(Catch, { key: name, onError: (e: Error) => { thrown.push(`${name}: ${e.message}`) } }, createElement(L, { axes: AXES })))))
        for (let i = 0; i < 51; i++) {
          useCyberspace.getState().togglePlane()
          await r.frame()
        }
        await r.frame()
      } finally {
        spy.mockRestore()
      }
      expect(thrown).toEqual([])
      expect(logged.filter((l) => !/act\(|not wrapped/.test(l))).toEqual([])
    })
  }
})
