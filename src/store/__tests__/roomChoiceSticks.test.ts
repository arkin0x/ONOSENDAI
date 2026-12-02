/**
 * IN ROOM or OUTSIDE is a setting of the placement, like SCALE (the deploy
 * cards, owner 2026-11-30): the copy lined up again after a placement keeps
 * it; anything newly lined up asks again.
 */
import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { outsideHeight, useShards, type DeployPending, type PlacedLast } from '../useShards'

const ROOM = '0:6:0:0:0'
const S = () => useShards.getState()

beforeEach(() => { useShards.setState({ pending: null, placedLast: null, deployLeaveOut: [], deploySealMove: false }) })

describe('the ROOM card\'s choice', () => {
  it('sticks through AGAIN: the copy lined up again keeps OUTSIDE', () => {
    const first: DeployPending = { type: 'message', text: 'one' }
    useShards.setState({ pending: first })
    S().setDeployLeaveOut(ROOM)
    const again: DeployPending = { type: 'message', text: 'one' }
    const placedLast = { pending: again, settings: {}, step: null, spot: '', count: 1 } as unknown as PlacedLast
    useShards.setState({ pending: again, placedLast })
    expect(S().deployLeaveOut).toEqual([ROOM])
  })

  it('is asked again for anything newly lined up', () => {
    useShards.setState({ pending: { type: 'message', text: 'one' } })
    S().setDeployLeaveOut(ROOM)
    expect(S().deployLeaveOut).toEqual([ROOM])
    useShards.setState({ pending: { type: 'message', text: 'two' } })
    expect(S().deployLeaveOut).toEqual([])
  })
})

describe('OUTSIDE\'s height (owner ruling 2026-11-30, review of #1030)', () => {
  it('one up; one down at the device\'s limit; none only when neither is a height', () => {
    expect(outsideHeight(6, 20)).toBe(7)
    expect(outsideHeight(6, 6)).toBe(5)
    expect(outsideHeight(0, 0)).toBeNull()
  })
})
