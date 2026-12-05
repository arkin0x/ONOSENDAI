/**
 * stash.test.ts - bags in the Stash (arkinox, 2026-09-26): deployments group
 * into bags by lookup id, newest first; a deploy started from the BAG returns
 * to it when cancelled and not when placed, but for a door sealed from MAKE,
 * whose room takes what is placed next.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import type { MyDeployment } from '../../store/useShards'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { bagsOf, doorSealed, useStash } from '../stash'
import { lendReopen, useBagOpen } from '../../terrain/bagOpen'

const dep = (eventId: string, lookupId: string, createdAt: number, over: Partial<MyDeployment> = {}): MyDeployment => ({
  eventId, lookupId, createdAt, type: 'message', text: eventId, height: 12, plane: 0, published: true,
  at: { x: '1', y: '2', z: '3' }, keyHex: '', relays: [], bagId: 'b', inner: {} as never, ...over,
} as MyDeployment)

describe('bagsOf', () => {
  it('groups by lookup id, newest bag first, newest item first, and is LIVE only when every item is', () => {
    const bags = bagsOf([
      dep('a1', 'A', 10), dep('b1', 'B', 30), dep('a2', 'A', 20, { published: false }), dep('c1', 'C', 5),
    ])
    expect(bags.map((b) => b.lookupId)).toEqual(['B', 'A', 'C'])
    expect(bags[1].items.map((d) => d.eventId)).toEqual(['a2', 'a1'])
    expect(bags[1].published).toBe(false)
    expect(bags[0].published).toBe(true)
  })
})

describe('the way back to the bag after something lined up from it', () => {
  const reopened: string[] = []
  beforeEach(() => {
    useShards.setState({ mine: [], deleted: {}, discovered: {}, pending: null, deployStatus: 'idle', deployError: null })
    useStash.setState({ bags: false, bag: null, returnToChest: false, doneTo: null })
    useWorkshop.setState({ shards: [], currentId: null })
    reopened.length = 0
    lendReopen((view) => { reopened.push(view.tab) })
  })

  const from = (tab: 'make' | 'shards'): void => { useBagOpen.setState({ returnTo: { tab, query: '', folder: null, itemsChip: 'loot', blueprintsList: null } }) }

  it('CANCEL brings the bag back on the tab it came from', () => {
    const id = useWorkshop.getState().create('tile')
    from('shards')
    useShards.getState().startDeployShard(id)
    useShards.getState().cancelDeploy()
    expect(reopened).toEqual(['shards'])
    expect(useBagOpen.getState().returnTo).toBeNull()
  })

  it('a placement that lines up no copy does not bring it back', () => {
    const id = useWorkshop.getState().create('tile')
    from('make')
    useShards.getState().startDeployShard(id)
    useShards.setState({ deployStatus: 'done', pending: null })
    expect(reopened).toEqual([])
  })

  it('a door sealed from MAKE brings MAKE back, for what goes into its room', () => {
    from('make')
    useShards.getState().startPlaceDoor()
    expect(useShards.getState().pending).toMatchObject({ type: 'chest', door: expect.anything() })
    useShards.setState({ deployStatus: 'done', pending: null })
    expect(reopened).toEqual(['make'])
  })

  it('a deploy started anywhere else never opens it', () => {
    const id = useWorkshop.getState().create('tile')
    useBagOpen.setState({ returnTo: null })
    useShards.getState().startDeployShard(id)
    useShards.getState().cancelDeploy()
    expect(reopened).toEqual([])
  })

  it('doorSealed: a door being sealed, not a door moved, nor a chest', () => {
    expect(doorSealed({ type: 'chest', door: 1 } as never)).toBe(true)
    expect(doorSealed({ type: 'chest', door: 1, move: 'e1' } as never)).toBe(false)
    expect(doorSealed({ type: 'chest' } as never)).toBe(false)
    expect(doorSealed(null)).toBe(false)
  })
})
