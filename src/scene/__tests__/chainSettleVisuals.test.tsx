/**
 * chainSettleVisuals.test.tsx - Settings > Chain settling in the scene
 * (owner, 2026-12-02: "eliminate the region highlights and ghost avatar
 * icosahedron that visualizes your movements as your chain settles, or turn
 * them off by default for all users behind a setting").
 *
 * With the real Avatar and CrossingFlash in a real R3F root: off by default,
 * a WALK running ahead of the chain draws no outline at the proven head and a
 * landing lights no box, and neither has a frame callback running; switched
 * on, both are drawn as before; switched off again, both are gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

// The avatar's shape as a named group: the outline (the proven head) apart from the avatar itself.
vi.mock('../AvatarShape', async () => {
  const { createElement } = await import('react')
  return { AvatarShape: (props: { outline?: boolean }) => createElement('group', { name: props.outline ? 'proven-outline' : 'avatar-shape' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: () => null }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => null }))

import { createElement } from 'react'
import { LineSegments } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Avatar } from '../Avatar'
import { CrossingFlash } from '../CrossingFlash'
import { useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { CHAIN_SETTLE_PREFIX, forgetChainSettleSwitch, setChainSettleShown } from '../../store/chainSettleSwitch'
import type { Position, ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const PK = 'c'.repeat(64)
const HEAD: Position = { x: 0x1000000n + 7n, y: 0x2000000n + 3n, z: 0x3000000n + 3n }
/** Three steps ahead on x, across an aligned boundary. */
const AHEAD: Position = { ...HEAD, x: HEAD.x + 3n }
const NEXT: Position = { ...HEAD, x: HEAD.x + 1n }

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>

const flashes = (): LineSegments[] => {
  const out: LineSegments[] = []
  r.state().scene.traverse((o) => { if (o instanceof LineSegments) out.push(o) })
  return out
}
const outline = () => r.state().scene.getObjectByName('proven-outline')
const callbacks = (): number => r.state().internal.subscribers.length

beforeEach(async () => {
  before = useCyberspace.getState()
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + PK)
  forgetChainSettleSwitch()
  useCyberspace.setState({
    identity: { ...before.identity, pubkey: PK },
    anchor: HEAD, position: HEAD, cursor: AHEAD, scaleExp: 0, plane: 0, walking: true, focus: null, spectate: null,
  })
  commitAnchor(HEAD)
  commitScale(0)
  // The walk's eye ahead of the chain (set apart: a change of identity or head brings the cursor home).
  useCyberspace.setState({ cursor: AHEAD })
  expect(useCyberspace.getState().cursor).toEqual(AHEAD)
  r = await r3fRoot()
  await r.render(createElement('group', null, createElement(Avatar), createElement(CrossingFlash, { axes: AXES })))
  await r.frame()
})

afterEach(async () => {
  await r?.unmount()
  localStorage.removeItem(CHAIN_SETTLE_PREFIX + PK)
  forgetChainSettleSwitch()
  useCyberspace.setState({ identity: before.identity, anchor: before.anchor, position: before.position, cursor: before.cursor, walking: false })
})

/** One move lands on the chain: the proven head steps on, the walk still ahead. */
async function land(): Promise<void> {
  useCyberspace.setState({ position: NEXT, anchor: NEXT })
  useCyberspace.setState({ cursor: AHEAD })
  commitAnchor(NEXT)
  await r.render(createElement('group', null, createElement(Avatar), createElement(CrossingFlash, { axes: AXES })))
  await r.frame()
}

describe('Chain settling, off by default', () => {
  it('draws no outline at the proven head while WALK runs ahead, and no box when a move lands', async () => {
    expect(useCyberspace.getState().atHead()).toBe(true)
    expect(r.state().scene.getObjectByName('avatar-shape')).toBeDefined()
    expect(outline()).toBeUndefined()
    await land()
    expect(outline()).toBeUndefined()
    expect(flashes()).toHaveLength(0)
  })

  it('runs fewer frame callbacks than with it on: nothing hidden is still updating', async () => {
    const off = callbacks()
    setChainSettleShown(true)
    await r.frame()
    expect(callbacks()).toBeGreaterThan(off)
    setChainSettleShown(false)
    await r.frame()
    expect(callbacks()).toBe(off)
  })
})

describe('Chain settling switched on', () => {
  it('draws the outline at the proven head and lights the box as a move lands, as before', async () => {
    setChainSettleShown(true)
    await r.frame()
    await r.frame()
    const o = outline()
    expect(o).toBeDefined()
    // The ghost stands at the proven head, behind the eye: its group is shown.
    expect(o!.parent!.visible).toBe(true)
    await land()
    expect(flashes().length).toBeGreaterThan(0)

    // Off again: both are gone at once.
    setChainSettleShown(false)
    await r.frame()
    expect(outline()).toBeUndefined()
    expect(flashes()).toHaveLength(0)
  })
})
