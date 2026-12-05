/**
 * returnPortalPlace.test.ts: MAKE on RETURN PORTAL (hud/PortalChip.tsx makeReturnPortal; review of #1105). It opens
 * the bag on SHARDS › MINE (unified BAG plan, PR 6): the shard PLACEd from there is placed where every PLACE places it,
 * and its portal cards take the way back (store/portalDraft.ts prefill). Closed with nothing placed, the way back is
 * dropped. No network.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { makeReturnPortal } from '../PortalChip'
import { usePortals } from '../../store/usePortals'
import { usePortalDraft } from '../../store/portalDraft'
import { useTerrain } from '../../store/useTerrain'
import { useShards } from '../../store/useShards'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { placeFromBag } from '../../terrain/bagPlace'

const offer = (): void => { usePortals.setState({ returnOffer: { to: { hex: 'ab' } as never, boxes: [], near: { x: 0n, y: 0n, z: 0n }, nearPlane: 0 } as never }) }
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null, source: 'feed' })
  usePortalDraft.setState({ prefill: null })
  offer()
})

describe('MAKE on RETURN PORTAL', () => {
  it('opens the bag on SHARDS › MINE, the portal back kept for the next portal placed', () => {
    makeReturnPortal()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'shards', source: 'mine', forSlot: false })
    expect(usePortalDraft.getState().prefill).toMatchObject({ to: { hex: 'ab' }, label: '' })
    expect(usePortals.getState().returnOffer).toBeNull()
  })

  it('the bag closed with nothing placed: the portal back is not carried to another portal later', async () => {
    makeReturnPortal()
    useTerrain.setState({ sheet: false })
    await tick()
    expect(usePortalDraft.getState().prefill).toBeNull()
  })

  it('a shard placed from the bag keeps it, for the portal cards to take', async () => {
    makeReturnPortal()
    expect(placeFromBag('shards', () => { useShards.setState({ pending: { type: 'shard', shardId: 'x' } as never }); return null })).toBeNull()
    expect(useTerrain.getState().sheet).toBe(false)
    await tick()
    expect(usePortalDraft.getState().prefill).not.toBeNull()
    useShards.setState({ pending: null })
  })
})
