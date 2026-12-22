/**
 * podPutDownMidHold.test.tsx - the joystick put down mid-hold (review of #1321). All the held things share one canvas
 * (scene/heldStage.tsx), and a view out of hand runs no frames. Hold LAUNCH until the stick is up with its lid open,
 * then choose another slot: store/useSwarm.ts lets go of LAUNCH, but the stick, out of hand, gets no frame to drop
 * and shut its lid in. Chosen again, it must show at rest from its first frame (the one heldStage draws as it places
 * the canvas, before any frame callback runs), not the stale lifted frame and then the drop, late. Let go while
 * still in hand, it drops as ever, over its frames.
 *
 * PodHold and JoystickScene run in a real R3F root (test/r3fRoot.ts); the slot is a stand-in for useTerrain's,
 * read by useSwarm.ts's own put-down rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { Material, Mesh, Object3D } from 'three'

const hand = vi.hoisted(() => ({ pod: true }))
// A dev build hands its readouts to the page (window.__joystick, window.__podSpots): a stand-in page here.
if (typeof window === 'undefined') (globalThis as { window?: unknown }).window = globalThis
vi.mock('../../store/useTerrain', async () => {
  const { create } = await import('zustand')
  const useTerrain = create(() => ({ active: true, inventory: { hotbar: [], slot: 0 } as unknown }))
  return {
    useTerrain,
    podInHand: () => hand.pod,
    missilesInHand: () => 0,
    terrainSession: () => null,
    strikeResists: () => false,
  }
})
// Every sound a no-op (no audio here).
vi.mock('../../lib/swarm/swarmSound', async (orig) => {
  const real = await orig<Record<string, unknown>>()
  return Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' ? () => {} : v]))
})

import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { useTerrain } from '../../store/useTerrain'
import { holdLaunch, releaseLaunch, useSwarm } from '../../store/useSwarm'
import { PodHold } from '../HeldLaunchPanel'
import { JoystickScene } from '../HeldJoystick'

/** The page's clock, moved by the test. */
let now = 1000
/** Everything of the stick and its hold that shows, as one string: where each part is, and each material's look. */
function look(r: R3fRoot): string {
  const out: string[] = []
  r.state().scene.traverseVisible((o: Object3D) => {
    o.updateMatrix()
    out.push(o.matrix.elements.map((e) => e.toFixed(4)).join(','))
    const m = (o as Mesh).material as (Material & Record<string, unknown>) | undefined
    if (m && !Array.isArray(m)) for (const k of ['opacity', 'emissiveIntensity']) if (typeof m[k] === 'number') out.push(`${k}:${(m[k] as number).toFixed(4)}`)
    if (m && !Array.isArray(m)) for (const k of ['color', 'emissive']) { const c = m[k] as { getHexString?: () => string } | undefined; if (c?.getHexString) out.push(`${k}:${c.getHexString()}`) }
  })
  return out.join('|')
}
/** Frames over `ms`, one each 16 ms, as the canvas in hand draws them. */
async function frames(r: R3fRoot, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 16) { now += 16; await r.frame() }
}
/** Another slot chosen: a new inventory, the pod no longer the chosen slot (useSwarm.ts lets go of LAUNCH then). */
function chooseAnother(): void {
  hand.pod = false
  useTerrain.setState({ inventory: { hotbar: [], slot: 1 } as never })
}

describe('the joystick put down mid-hold', () => {
  let r: R3fRoot
  let rest = ''
  beforeEach(async () => {
    now = 1000
    hand.pod = true
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    useSwarm.setState({ phase: 'idle', since: null, firingAt: null, launched: 0, lastLaunchAt: null })
    r = await r3fRoot({ width: 420, height: 880 })
    await r.render(createElement(PodHold, { still: false, spots: [], children: createElement(JoystickScene, { still: false }) }))
    // The stand-in renderer has no counters; the stick's dev readout reads them.
    ;(r.state().gl as unknown as { info: unknown }).info = { render: { calls: 0, triangles: 0 } }
    // At rest after one whole hold and let go in hand: the look every hold ends in (the bar's first show sets it).
    holdLaunch()
    await frames(r, 1500)
    releaseLaunch()
    await frames(r, 1000)
    rest = look(r)
  })
  afterEach(async () => {
    releaseLaunch()
    await r.unmount()
    vi.restoreAllMocks()
  })

  it('chosen again, it is at rest from the first frame drawn, lid shut, with nothing left to play', async () => {
    holdLaunch()
    await frames(r, 1500)
    const lifted = look(r)
    expect(lifted).not.toBe(rest)
    expect(useSwarm.getState().phase).toBe('spinning')

    chooseAnother()
    expect(useSwarm.getState().phase).toBe('idle')
    // Out of hand: no frames. What the stage draws as it places the canvas again is the scene as it stands.
    now += 5000
    expect(look(r)).toBe(rest)
    // Its first frame back in hand: still at rest, nothing moving late.
    hand.pod = true
    await frames(r, 16)
    expect(look(r)).toBe(rest)
    await frames(r, 600)
    expect(look(r)).toBe(rest)
  })

  it('let go while still in hand, it drops and shuts over its frames, as before', async () => {
    holdLaunch()
    await frames(r, 1500)
    releaseLaunch()
    expect(useSwarm.getState().phase).toBe('idle')
    // Not snapped: the next frames are on the way down.
    await frames(r, 48)
    expect(look(r)).not.toBe(rest)
    await frames(r, 800)
    expect(look(r)).toBe(rest)
  })
})
