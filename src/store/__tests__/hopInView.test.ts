/**
 * hopInView.test.ts - HOP in VIEW (owner, 2026-12-03: "Hop mode shouldn't be a separate mode. It should just be the
 * current view mode, but there's a commit button to travel to where that view cursor is"): a commit from your own VIEW
 * sends the move to the view's cursor and VIEW stays; a VIEW of the other plane sends it to the cursor in that plane
 * (owner, 2026-12-06); a VIEW of history or of someone else sends nothing.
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

const posted: Array<{ mode: string; to: unknown; plane?: number }> = []
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: (m: { mode: string; to: unknown; plane?: number }) => { posted.push(m) },
  cancelProof: () => {},
}))

import { hopHome, useCyberspace } from '../useCyberspace'
import { currentPadMode, switchMode } from '../padMode'
import { nextAction } from '../useOffer'
import { placeSpawn } from '../fixtures/placeSpawn'
import { moveDirection } from '../../lib/moves'

const S = () => useCyberspace.getState()

beforeEach(async () => {
  posted.length = 0
  S().cancel()
  S().clearFocus()
  useCyberspace.setState({ proof: { ...S().proof, status: 'idle', message: null } })
  await placeSpawn()
})

describe('HOP in VIEW', () => {
  it('a commit from VIEW goes to the view\'s cursor, and VIEW stays', async () => {
    switchMode('view')
    expect(currentPadMode()).toBe('view')
    expect(hopHome(S())).toBe(true)
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    expect(nextAction()).not.toBeNull()
    await S().commit()
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(aimed)
    expect(currentPadMode()).toBe('view')
    S().cancel()
  })

  it('a VIEW turned to the other plane hops to the cursor in that plane (owner, 2026-12-06)', async () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const other = S().headPlane === 0 ? 1 : 0
    S().togglePlane()
    expect(S().anchorPlane).toBe(other)
    expect(hopHome(S())).toBe(true)
    expect(nextAction()?.cursorKey.endsWith(`:${other}`)).toBe(true)
    const aimed = { ...S().cursor }
    await S().commit()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ mode: 'hop', to: aimed, plane: other })
    expect(currentPadMode()).toBe('view')
    S().cancel()
  })

  it('a view of history, or of someone else, is no place to hop from', () => {
    switchMode('view')
    expect(hopHome({ ...S(), exploreIndex: 0, atHead: () => false })).toBe(false)
    expect(hopHome({ ...S(), spectate: { pubkey: 'x' } as never, atHead: () => false })).toBe(false)
    // At your head, as ever.
    S().clearFocus()
    expect(hopHome(S())).toBe(true)
  })
})
