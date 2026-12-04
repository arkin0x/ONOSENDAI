/**
 * returnPortalPlace.test.ts: MAKE on RETURN PORTAL (hud/PortalChip.tsx makeReturnPortal; review of #1105). Past the
 * tour it opens the placing view as every other PLACE does (store/placeSession.ts openPlacingView: from MAIN at its
 * crosshair, remembered, so MAIN comes back when the session ends) before the session starts; on the teaching list
 * BUILD starts as before. No network.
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

const seen = vi.hoisted(() => ({ past: true, order: [] as string[], active: false }))
vi.mock('../../store/placeSession', () => ({
  buildRetired: () => seen.past,
  openPlacingView: () => { seen.order.push('view'); return true },
}))
vi.mock('../../store/useBuilder', () => ({
  useBuilder: { getState: () => ({ active: seen.active, enter: (via: string) => { seen.order.push(`enter:${via}`) } }) },
}))
vi.mock('../stash', () => ({ useStash: { getState: () => ({ openModels: () => { seen.order.push('models') } }) } }))

import { makeReturnPortal } from '../PortalChip'
import { usePortals } from '../../store/usePortals'

const offer = (): void => { usePortals.setState({ returnOffer: { to: {} as never, boxes: [], near: { x: 0n, y: 0n, z: 0n }, nearPlane: 0 } as never }) }

beforeEach(() => {
  seen.past = true
  seen.active = false
  seen.order = []
  offer()
})

describe('MAKE on RETURN PORTAL', () => {
  it('past the tour: the placing view first (MAIN remembered there), then the session, then the models', () => {
    makeReturnPortal()
    expect(seen.order).toEqual(['view', 'enter:build', 'models'])
    expect(usePortals.getState().returnOffer).toBeNull()
  })

  it('on the teaching list: BUILD as before, no placing view', () => {
    seen.past = false
    makeReturnPortal()
    expect(seen.order).toEqual(['enter:build', 'models'])
  })

  it('a session already on: no new view, no new session', () => {
    seen.active = true
    makeReturnPortal()
    expect(seen.order).toEqual(['models'])
  })
})
