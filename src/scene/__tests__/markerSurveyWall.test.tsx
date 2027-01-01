/**
 * markerSurveyWall.test.tsx - the Region Marker's size survey: the glowing grid is the chosen tier's region itself.
 *
 * The owner, 2027-01-01, at every size: "the glowing grid is larger than the outlined cube". The grid was WALK's nest
 * wall (scene/Rooms.tsx), which follows the 2^x zoom (heights scale+3 to scale+5, the one nearest the eye shown), not
 * the tier: with the survey at 2^(h-3) it walled the h+1 or h+2 box round you, two or four times the region's side.
 * Now the survey walls the chosen region from the very box its outline is drawn from, and the nest's walls stand down.
 *
 * Measured at every size, in gibsons: the outline's side and low corner, the wall's side and low corner, and the
 * region's own (2^h, and (v >> h) << h on each axis).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment } from 'react'
import { Quaternion } from 'three'
import type { LineSegments, Mesh, Object3D } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { MarkerSurveyBox } from '../MarkerSurveyBox'
import { Rooms } from '../Rooms'
import { beginSurvey, finishSurvey } from '../../store/markerSurvey'
import { useCyberspace, alignedOrigin } from '../../store/useCyberspace'
import { setMarkerOnForTest } from '../../lib/marker/markerFlag'
import { SURVEY_TIERS } from '../../lib/marker/surveyZoom'
import { viewAxes, type Position } from '../../lib/space'

// The labels load a font (troika) and say nothing about where the box is.
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

const axes = viewAxes(new Quaternion())
// Off every tier's boundary on every axis, and not in the low corner of any tier's region.
const AT: Position = { x: (7n << 40n) + 0x2d5_3c7a9n, y: (3n << 40n) + 0x1a4_e61b3n, z: (5n << 40n) + 0x35b_92c4dn, plane: 0 } as Position
const KEYS = ['x', 'y', 'z'] as const

let root: R3fRoot
beforeEach(async () => {
  // The card is measured on a timer while the survey is up (MarkerSurveyBox): a window to hold it, no page.
  vi.stubGlobal('window', { setInterval: () => 0, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {} })
  setMarkerOnForTest(true)
  useCyberspace.setState({ walking: true, position: AT, cursor: AT, anchor: AT, scaleExp: 0 })
  root = await r3fRoot()
  await root.render(createElement(Fragment, null, createElement(Rooms, { axes }), createElement(MarkerSurveyBox, { axes })))
})
afterEach(async () => {
  finishSurvey()
  await root?.unmount()
  useCyberspace.setState({ walking: false, scaleExp: 0 })
  setMarkerOnForTest(null)
  vi.unstubAllGlobals()
})

const byName = (name: string): Object3D | undefined => root.state().scene.getObjectByName(name)

/** A drawn box's side and low corner in gibsons, on each world axis (render slot i is axes.right, up, out). */
function world(o: Object3D, scaleExp: number): { side: bigint[]; low: bigint[] } {
  const origin = alignedOrigin(AT, scaleExp)
  const slots = [axes.right, axes.up, axes.out]
  const step = 2 ** scaleExp
  const side: bigint[] = [0n, 0n, 0n]
  const low: bigint[] = [0n, 0n, 0n]
  slots.forEach((a, i) => {
    const c = o.position.getComponent(i) * a.dir
    const s = o.scale.getComponent(i)
    const w = KEYS.indexOf(a.axis as 'x' | 'y' | 'z')
    side[w] = BigInt(Math.round(s * step))
    // Cells are drawn centred on their index: cell n spans n - 0.5 to n + 0.5 from the render origin.
    low[w] = origin[a.axis] + BigInt(Math.round((c - s / 2 + 0.5) * step))
  })
  return { side, low }
}

describe('the size survey\'s grid and outline', () => {
  for (const { height, name } of SURVEY_TIERS) {
    it(`are one box at the ${name} (h${height}): 2^${height} gibsons on a side, at the region's own corner`, async () => {
      // The scale the survey frames a region at on a desktop (2^(h-3)) and on a phone (2^(h-4)).
      for (const scaleExp of [height - 3, height - 4]) {
        useCyberspace.setState({ scaleExp })
        beginSurvey(height, AT, 0)
        for (let i = 0; i < 40; i++) await root.frame()
        const lines = byName(`marker-survey-h${height}`)?.children.find((c) => (c as LineSegments).isLineSegments) as LineSegments | undefined
        const wall = byName(`marker-survey-wall-h${height}`) as Mesh | undefined
        expect(lines, 'the outline').toBeDefined()
        expect(wall, 'the wall').toBeDefined()
        expect(wall!.visible, `the wall shows at 2^${scaleExp}`).toBe(true)
        const o = world(lines!, scaleExp)
        const g = world(wall!, scaleExp)
        const want = KEYS.map((k) => (AT[k] >> BigInt(height)) << BigInt(height))
        expect(o.side, 'the outline\'s side').toEqual([1n << BigInt(height), 1n << BigInt(height), 1n << BigInt(height)])
        expect(g.side, 'the grid\'s side').toEqual(o.side)
        expect(o.low, 'the outline\'s corner').toEqual(want)
        expect(g.low, 'the grid\'s corner').toEqual(want)
        // No other grid glows round it: the nest's walls stand down, and no smaller tier walls itself.
        const rooms = byName('rooms')!
        expect(rooms.children.filter((c) => (c as Mesh).isMesh && c.visible)).toEqual([])
        for (const t of SURVEY_TIERS) if (t.height !== height) expect(byName(`marker-survey-wall-h${t.height}`)?.visible ?? false, `h${t.height}'s wall`).toBe(false)
        finishSurvey()
        await root.frame()
      }
    })
  }

  it('gives the nest\'s walls back once the survey is done', async () => {
    useCyberspace.setState({ scaleExp: 9 })
    beginSurvey(12, AT, 0)
    for (let i = 0; i < 10; i++) await root.frame()
    finishSurvey()
    for (let i = 0; i < 3; i++) await root.frame()
    const rooms = byName('rooms')!
    expect(rooms.children.filter((c) => (c as Mesh).isMesh && c.visible).length).toBe(1)
  })
})
