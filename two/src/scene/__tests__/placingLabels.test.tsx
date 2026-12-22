/**
 * placingLabels.test.tsx: what floats at the cursor while a message is placed
 * in BUILD (owner, 2026-11-29: "also the message text probably doesnt need to
 * be there. it only shows up in this mode but its kinda annoying. also the
 * Name of the room we are in shows up on it over the message text too").
 *
 * - The message's words no longer float at the cursor: the hide panel holds
 *   them. A key, a sound and a seed keep their names there.
 * - The cube's "BUILD · 2^n" label (the one read as the room's name) is
 *   hidden while anything is being placed, so it never lies across the
 *   letter; with nothing being placed it is back.
 *
 * Mounted for real (elementRoot.ts), each label a host element to count.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@react-three/fiber', async (real) => ({
  ...(await real<object>()),
  useFrame: () => undefined,
  useThree: (pick: (s: unknown) => unknown) => pick({ gl: {}, invalidate: () => undefined }),
}))
vi.mock('../WorldLabel', async (real) => {
  const { createElement } = await import('react')
  return { ...(await real<object>()), WorldLabel: (props: object) => createElement('worldlabel', props) }
})

import { createElement } from 'react'
import { mount, settled, type Mounted } from '../../test/elementRoot'
import type { Position, ViewAxes } from '../../lib/space'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { ShardGhost } from '../ShardGhost'
import { Cursor } from '../Cursor'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const CURSOR: Position = { x: (1n << 60n) + 5n, y: (1n << 60n) + 5n, z: (1n << 60n) + 5n }
const WORDS = 'Welcome to the plaza! Grab an espresso and look up'

const labels = (m: Mounted): string[] => m.all().filter((h) => h.type === 'worldlabel').map((h) => String(h.props.text))

let m: Mounted | null = null
afterEach(async () => {
  await m?.unmount()
  m = null
  useShards.setState({ pending: null })
  useBuilder.setState({ active: false, quiet: false })
})

describe('placing a message in BUILD', () => {
  it('floats none of its words at the cursor', async () => {
    useCyberspace.setState({ cursor: CURSOR, anchor: CURSOR, position: CURSOR, scaleExp: 0 })
    useShards.getState().startDeployMessage(WORDS)
    m = await mount(createElement(ShardGhost, { axes: AXES }))
    expect(labels(m).some((t) => t.includes('Welcome') || t.includes('espresso'))).toBe(false)
    expect(labels(m)).toEqual([])
  })

  it('a key still has its name at the cursor', async () => {
    useCyberspace.setState({ cursor: CURSOR, anchor: CURSOR, position: CURSOR, scaleExp: 0 })
    useShards.setState({ pending: { type: 'key', key: { name: 'Gate key' } } as never })
    m = await mount(createElement(ShardGhost, { axes: AXES }))
    expect(labels(m)).toEqual(['Gate key'])
  })
})

describe('the BUILD cube’s label', () => {
  it('shows with nothing being placed, is hidden while a message is placed, and is back after', async () => {
    useCyberspace.setState({ cursor: CURSOR, anchor: CURSOR, position: CURSOR, scaleExp: 0 })
    useBuilder.setState({ active: true })
    m = await mount(createElement(Cursor, { axes: AXES }))
    expect(labels(m)).toContain('BUILD · 2^0')
    useShards.getState().startDeployMessage(WORDS)
    await settled()
    expect(labels(m).some((t) => t.startsWith('BUILD'))).toBe(false)
    useShards.setState({ pending: null })
    await settled()
    expect(labels(m)).toContain('BUILD · 2^0')
  })

  it('says BUILD in a placing session past the tour too, as the BUILD chooser over it does (owner, 2026-12-05: "I think BUILD was better")', async () => {
    useCyberspace.setState({ cursor: CURSOR, anchor: CURSOR, position: CURSOR, scaleExp: 0 })
    useBuilder.setState({ active: true, quiet: true })
    m = await mount(createElement(Cursor, { axes: AXES }))
    expect(labels(m)).toContain('BUILD · 2^0')
    expect(labels(m).some((t) => t.startsWith('PLACE'))).toBe(false)
  })
})
