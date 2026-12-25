/**
 * presenceAvatarsInView.test.tsx - the people where VIEW rests are drawn there, as the people round you are (owner,
 * 2026-12-25: "draw people where view? yes"), within the same reach and zoom, each once.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../OtherAvatar', async () => {
  const { createElement } = await import('react')
  return { OtherAvatar: ({ pubkey, center }: { pubkey: string; center: [number, number, number] }) => createElement('other', { pubkey, center }) }
})
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { createElement } from 'react'
import { Quaternion } from 'three'
import { mount, settled, type Mounted } from '../../test/elementRoot'
import { PresenceAvatars } from '../PresenceAvatars'
import { viewAxes, type Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { usePresence, type Person } from '../../store/usePresence'
import { useViewPresence } from '../../store/viewPresence'

const SECTOR = 1n << 30n
const here: Position = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const far: Position = { x: 40n * SECTOR + 100n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const axes = viewAxes(new Quaternion())

const person = (pubkey: string, at: Position): Person => ({ pubkey, position: at, plane: 0, lastActive: 1_800_000_000, type: 'hop', checkedAt: 1_800_000_000, actionId: pubkey.slice(0, 8) })
const drawn = (m: Mounted): string[] => m.all().filter((h) => h.type === 'other').map((h) => h.props.pubkey as string).sort()

let m: Mounted | null = null

beforeEach(() => {
  usePresence.setState({ people: {} })
  useViewPresence.setState({ sector: null, people: {} })
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'f'.repeat(64) }, position: here, targets: {}, spectate: null, scaleExp: 0,
    focus: { position: far, plane: 0, label: 'VIEW', drive: true, view: true }, cursor: far, anchor: far, anchorPlane: 0 })
})
afterEach(async () => { await m?.unmount(); m = null })

describe('the people where VIEW rests, drawn', () => {
  it('someone standing where VIEW looks is drawn there, beside you', async () => {
    useViewPresence.setState({ sector: '40-9-3', people: { ['a'.repeat(64)]: person('a'.repeat(64), { ...far, x: far.x + 3n }) } })
    m = await mount(createElement(PresenceAvatars, { axes }))
    await settled()
    expect(drawn(m)).toEqual(['a'.repeat(64)])
  })

  it('someone in both feeds is drawn once, where presence has them', async () => {
    const pk = 'b'.repeat(64)
    usePresence.setState({ people: { [pk]: person(pk, { ...far, x: far.x + 2n }) } })
    useViewPresence.setState({ sector: '40-9-3', people: { [pk]: person(pk, { ...far, x: far.x + 9n }) } })
    m = await mount(createElement(PresenceAvatars, { axes }))
    await settled()
    const others = m.all().filter((h) => h.type === 'other')
    expect(others).toHaveLength(1)
    expect((others[0].props.center as number[])[0]).toBeCloseTo(2, 0)
  })

  it('the same reach and zoom as everyone else: none past the reach, none at 2^10', async () => {
    useViewPresence.setState({ sector: '40-9-3', people: { ['c'.repeat(64)]: person('c'.repeat(64), { ...far, x: far.x + 3n }), ['d'.repeat(64)]: person('d'.repeat(64), { ...far, x: far.x + 100_000n }) } })
    m = await mount(createElement(PresenceAvatars, { axes }))
    await settled()
    expect(drawn(m)).toEqual(['c'.repeat(64)])
    useCyberspace.setState({ scaleExp: 10 })
    await settled()
    expect(drawn(m)).toEqual([])
  })
})
