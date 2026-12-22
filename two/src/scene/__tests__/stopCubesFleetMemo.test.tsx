/**
 * stopCubesFleetMemo.test.tsx - the ideaspace fleet's exact nearest search (station.ts nearestPortsToView) runs once
 * per anchor, not on every change that only re-places the cubes (review of #1309). It costs milliseconds on the real
 * line, and the cube memo also reruns on every zoom step, a turn, a draw-reach change, the selected block, the
 * destination, the NEAREST mark and the scrubber, which drags at pointer rate: a phone would stutter.
 *
 * StopCubes on R3F's own frame loop (test/r3fRoot.ts), with the search spied on: zoom, scrub, select and pick a
 * destination with the same anchor, and it ran once; move the anchor (a block tapped in the scene views it), and it
 * runs again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { xyzToCoord } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { Position, ViewAxes } from '../../lib/space'
import type { Stop } from '../../lib/hyperspace/stops'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))
vi.mock('../../lib/hyperspace/station', async (real) => {
  const mod = await real<typeof import('../../lib/hyperspace/station')>()
  return { ...mod, nearestPortsToView: vi.fn(mod.nearestPortsToView) }
})

import { useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { nearestPortsToView } from '../../lib/hyperspace/station'
import { selectStopInScene, viewStop } from '../../hud/HyperspacePanel'
import { useStopMarks } from '../../store/useStopMarks'
import { StopCubes } from '../StopCubes'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const BASE = { x: (1n << 83n) + (91n << 40n), y: (3n << 82n) + (17n << 40n), z: (1n << 84n) + (5n << 40n) }
const FIRST = 810001

function port(height: number, dx: bigint, dy = 0n, dz = 0n): Stop {
  const c = xyzToCoord(BASE.x + dx, BASE.y + dy, BASE.z + dz, 1)
  return { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c }
}

const spy = vi.mocked(nearestPortsToView)
let r: R3fRoot

beforeEach(async () => {
  const index = getStopIndex()
  if (getStopByHeight(FIRST) === undefined) {
    const stops: Stop[] = []
    for (let i = 0; i < 12; i++) stops.push(port(FIRST + i, BigInt(i * 3) << 40n, BigInt(i % 3) << 40n, BigInt(i % 5) << 40n))
    appendStops(index, stops)
    mergeAll(index)
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
  }
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.getState().clearFocus()
  r = await r3fRoot()
})

afterEach(async () => { await r.unmount() })

async function draw(frames = 2): Promise<void> {
  await r.render(createElement(StopCubes, { axes: AXES }))
  for (let i = 0; i < frames; i++) await r.frame()
}

describe('the fleet search runs once per anchor', () => {
  it('not again for a zoom, the scrubber, a selection, a destination or the NEAREST mark; again for a new anchor', async () => {
    viewStop(getStopByHeight(FIRST)!, 'LOOK', 44)
    useHyperspace.setState({ viewOwned: false, viewedStop: null })
    const anchor: Position = { ...useCyberspace.getState().anchor }
    expect(useCyberspace.getState().anchorPlane).toBe(1)
    spy.mockClear()
    await draw()
    expect(spy).toHaveBeenCalledTimes(1)

    // Zoom steps, out and back in.
    for (const z of [45, 46, 47, 46, 45]) {
      useCyberspace.setState({ scaleExp: z })
      await draw(1)
    }
    // The scrubber dragged along the line, at pointer rate.
    for (let i = 0; i < 8; i++) {
      useHyperspace.getState().setScrubHeight(FIRST + i)
      await draw(1)
    }
    useHyperspace.getState().setScrubHeight(null)
    // A block selected without the view moving (the HYPERSPACE chip's), a destination picked, the NEAREST mark moved.
    // (A tap in the scene, selectStopInScene, views the block: a new anchor, and rightly a new search.)
    useHyperspace.setState({ viewOwned: true, viewedStop: FIRST + 2 })
    await draw(1)
    useHyperspace.setState({ destination: FIRST + 5 })
    await draw(1)
    useStopMarks.getState().setNearest(FIRST + 1)
    await draw(1)
    // The same anchor, as a new object: still the same place.
    useCyberspace.setState({ anchor: { ...useCyberspace.getState().anchor } })
    await draw(1)

    expect(useCyberspace.getState().anchor).toEqual(anchor)
    expect(spy).toHaveBeenCalledTimes(1)

    // A new anchor is a new search: a tap in the scene views the block.
    selectStopInScene(FIRST + 9)
    await draw()
    expect(useCyberspace.getState().anchor).not.toEqual(anchor)
    expect(spy).toHaveBeenCalledTimes(2)
  })
})
