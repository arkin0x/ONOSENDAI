/**
 * flaresAfterJump.test.tsx - a flare's plume drawn the moment the view lands
 * beside it (scene/Flares.tsx; owner, 2026-12-11: "I got the notification,
 * and I see the persistent HUD chip ... what I don't see is the visual").
 *
 * The scene commits a new anchor only after the render that draws it
 * (Scene.tsx commitAnchor), so the flares picked in that render must be
 * picked from the store's anchor: picked from the committed one, a jump
 * (VIEW, SPECTATE, a hyperjump) found nothing near and nothing asked again
 * until the next long move. Found with scripts/flare-two-device.mjs: the
 * witness's store held the flare in reach, and its scene drew none.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Flares } from '../Flares'
import { useCyberspace } from '../../store/useCyberspace'
import { useFlares } from '../../store/useFlares'
import { useTutorial } from '../../store/useTutorial'
import { commitAnchor } from '../../lib/renderFrame'
import { FLARE_LIFE_S, type Flare } from '../../lib/flare/flareEvent'
import type { ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const HOME = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n }
// A flare a long way off: far past PLUME_NEAR, in another sector.
const THERE = { x: HOME.x + 0x40000000n, y: HOME.y, z: HOME.z + 0x40000000n }

let r: R3fRoot

const drawn = (): number => r.state().scene.getObjectByName('beacon-flares')?.children.length ?? -1

beforeEach(async () => {
  useTutorial.setState({ active: false } as never)
  useCyberspace.setState({ anchor: HOME, position: HOME, cursor: HOME, plane: 0, anchorPlane: 0, scaleExp: 0 } as never)
  commitAnchor(HOME)
  const now = Math.floor(Date.now() / 1000)
  const f = { id: 'f'.repeat(64), pubkey: 'b'.repeat(64), at: THERE, plane: 0, block: 42, chainId: '0'.repeat(64), createdAt: now - 10, expiresAt: now - 10 + FLARE_LIFE_S } as Flare
  useFlares.setState({ live: [f], own: null })
  r = await r3fRoot()
  await r.render(createElement(Flares, { axes: AXES }))
})
afterEach(async () => {
  await r.unmount()
  useFlares.setState({ live: [], own: null })
})

describe('a flare a long way off', () => {
  it('is not drawn as a plume from where you stand', () => {
    expect(drawn()).toBe(0)
  })

  it('is drawn the moment the view jumps beside it, before the scene commits the new anchor', async () => {
    // The jump, as VIEW or SPECTATE makes it: the store's anchor moves; the committed one is still home this render.
    useCyberspace.setState({ anchor: { x: THERE.x + 6n, y: THERE.y, z: THERE.z + 6n } } as never)
    await r.frame()
    expect(drawn()).toBe(1)
  })

  it('is drawn round the avatar you spectate: SPECTATE on the flare stands the view where its lighter was last seen', async () => {
    const lighter = 'b'.repeat(64)
    useCyberspace.getState().beginSpectate(lighter, false, { position: { x: THERE.x + 3n, y: THERE.y, z: THERE.z - 2n }, plane: 0, lastActive: Math.floor(Date.now() / 1000) })
    await r.frame()
    expect(useCyberspace.getState().spectate?.pubkey).toBe(lighter)
    expect(drawn()).toBe(1)
    useCyberspace.getState().endSpectate()
  })
})
