/**
 * earthIdeaspaceFreeze.test.tsx - EARTH, then I-SPACE, with the hyperspace
 * line loaded: the switch draws at once (arkinox, 2026-11-29: "check
 * switching planes while viewing earth").
 *
 * In ideaspace StopField names the NEAREST port to the view, and the view
 * was still on Earth's centre, where every landfall of the line crowds the
 * planet round it. The search split its way down to each landfall, and the
 * page froze in StopField's render for minutes on the whole line (found in
 * the browser, a stack read off the frozen page: nearestPortToView in
 * StopField's useMemo). A line of 100,000 landfalls here took seconds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { xyzToCoord } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { ViewAxes } from '../../lib/space'
import type { Stop } from '../../lib/hyperspace/stops'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

import { useCyberspace } from '../../store/useCyberspace'
import { getStopIndex, viewHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { StopField } from '../StopField'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const EARTH = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A line of landfalls on the planet's surface (about 2^56.6 G from its centre) and ports scattered far from it. */
function line(): Stop[] {
  const rng = mulberry32(3)
  const R = 2 ** 56.6
  const stops: Stop[] = []
  let height = 0
  for (let i = 0; i < 100_000; i++) {
    const u = 2 * rng() - 1
    const t = 2 * Math.PI * rng()
    const r = Math.sqrt(1 - u * u)
    const c = xyzToCoord(EARTH.x + BigInt(Math.round(R * r * Math.cos(t))), EARTH.y + BigInt(Math.round(R * r * Math.sin(t))), EARTH.z + BigInt(Math.round(R * u)), 0)
    stops.push({ height: height++, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: 'f'.repeat(64), coordExact: c, coordApprox: c })
  }
  for (let i = 0; i < 2_000; i++) {
    const off = (): bigint => (rng() < 0.5 ? -1n : 1n) * ((1n << 80n) + (BigInt(Math.floor(rng() * 2 ** 40)) << 40n))
    const c = xyzToCoord(EARTH.x + off(), EARTH.y + off(), EARTH.z + off(), 1)
    stops.push({ height: height++, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c })
  }
  return stops
}

let r: R3fRoot | null = null
afterEach(async () => {
  await r?.unmount()
  r = null
})

describe('EARTH, then I-SPACE, with the line loaded', () => {
  it('switches and draws in well under a second, and back again', async () => {
    const index = getStopIndex()
    appendStops(index, line())
    mergeAll(index)
    useCyberspace.getState().setPlane(0)
    viewHyperspace(EARTH, 0, 'EARTH', 52, null)
    r = await r3fRoot()
    await r.render(createElement(StopField, { axes: AXES }))
    await r.frame()

    const t0 = performance.now()
    useCyberspace.getState().togglePlane()
    await r.frame()
    const toIdeaspace = performance.now() - t0
    expect(useCyberspace.getState().anchorPlane).toBe(1)

    const t1 = performance.now()
    useCyberspace.getState().togglePlane()
    await r.frame()
    expect(useCyberspace.getState().anchorPlane).toBe(0)
    expect(toIdeaspace).toBeLessThan(1000)
    expect(performance.now() - t1).toBeLessThan(1000)
  }, 60_000)
})
