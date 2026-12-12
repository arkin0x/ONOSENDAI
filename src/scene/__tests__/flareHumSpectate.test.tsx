/**
 * flareHumSpectate.test.tsx - the burn's hum heard while you spectate
 * (scene/Flares.tsx useFlareHum; owner, 2026-12-11: "make the active flare
 * sound audible in a 64 gibson radius" and "make it audible while
 * spectating"): from the avatar you watch, not your own far-away one;
 * silent when the one you watch is more than 64 gibsons from any flare;
 * heard as you begin spectating mid-burn and gone as you stop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const heard = vi.hoisted(() => ({ levels: [] as number[] }))
vi.mock('../../lib/flare/flareSound', async (orig) => ({
  ...(await orig<typeof import('../../lib/flare/flareSound')>()),
  flareHum: { set: (l: number) => { heard.levels.push(l) }, stop: () => { heard.levels.push(0) }, on: () => false },
}))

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
// A flare a long way from you.
const THERE = { x: HOME.x + 0x40000000n, y: HOME.y, z: HOME.z + 0x40000000n }
const LIGHTER = 'b'.repeat(64)

let r: R3fRoot
/** A frame, then past the hum's next setting (it is set four times a second). */
const after = async (): Promise<void> => { await r.frame(); await new Promise((res) => setTimeout(res, 320)) }
const last = (): number => heard.levels[heard.levels.length - 1] ?? 0
const watch = async (dx: bigint): Promise<void> => {
  useCyberspace.getState().beginSpectate(LIGHTER, false, { position: { x: THERE.x + dx, y: THERE.y, z: THERE.z }, plane: 0, lastActive: Math.floor(Date.now() / 1000) })
  await after()
}

beforeEach(async () => {
  heard.levels.length = 0
  useTutorial.setState({ active: false } as never)
  useCyberspace.setState({ anchor: HOME, position: HOME, cursor: HOME, plane: 0, anchorPlane: 0, scaleExp: 0, walking: false, spectate: null } as never)
  commitAnchor(HOME)
  const now = Math.floor(Date.now() / 1000)
  const f = { id: 'f'.repeat(64), pubkey: LIGHTER, at: THERE, plane: 0, block: 42, chainId: '0'.repeat(64), createdAt: now - 10, expiresAt: now - 10 + FLARE_LIFE_S } as Flare
  useFlares.setState({ live: [f], own: null })
  r = await r3fRoot()
  await r.render(createElement(Flares, { axes: AXES }))
})
afterEach(async () => {
  if (useCyberspace.getState().spectate) useCyberspace.getState().endSpectate()
  await r.unmount()
  useFlares.setState({ live: [], own: null })
})

describe('the hum while you spectate', () => {
  it('is silent from your own far-away avatar, heard as you begin spectating the lighter mid-burn, and gone as you stop', async () => {
    expect(last()).toBe(0)
    await watch(10n)
    expect(last()).toBeGreaterThan(0)
    useCyberspace.getState().endSpectate()
    await after()
    expect(last()).toBe(0)
  })

  it('is silent while the one you watch is more than 64 gibsons from it, and heard within', async () => {
    await watch(70n)
    expect(last()).toBe(0)
    useCyberspace.getState().endSpectate()
    await after()
    await watch(60n)
    expect(last()).toBeGreaterThan(0)
  })
})
