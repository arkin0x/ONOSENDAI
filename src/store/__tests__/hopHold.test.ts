/**
 * hopHold.test.ts - HOP HERE, a press and hold in VIEW (owner, 2026-12-01 and 2026-12-02; PROPOSAL-v2.md 2.1;
 * store/hopHold.ts): the bar fills for HOP_HOLD_MS (two seconds, slow at first; Shift+Enter takes it as full); full, a free route commits to the view's cursor and VIEW stays, a
 * route with a HOSAKA step opens today's HOSAKA card instead; let go early and nothing is sent; a hold that cannot hop
 * says why and sends nothing.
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

const posted: Array<{ mode: string; to: unknown }> = []
// The route a press works out, forced for a paid or a too-far case; null: the real one.
const offer = vi.hoisted(() => ({ force: null as null | { action: string; step: null; cursorKey: string } }))
vi.mock('../useOffer', async (orig) => {
  const real = await orig() as typeof import('../useOffer')
  return { ...real, nextAction: () => (offer.force ?? real.nextAction()) as ReturnType<typeof real.nextAction> }
})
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
  postProof: (m: { mode: string; to: unknown }) => { posted.push(m) },
  cancelProof: () => {},
}))

import { useCyberspace } from '../useCyberspace'
import { currentPadMode, switchMode } from '../padMode'
import { nextAction, useOffer } from '../useOffer'
import { HOP_HOLD_MS, commitHopHoldNow, hopHoldProgress, releaseHopHold, resetHopHold, startHopHold, useHopHold } from '../hopHold'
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

afterEach(() => { resetHopHold(); vi.useRealTimers() })

describe('HOP HERE: press and hold', () => {
  it('a full bar on a free route commits to the view\'s cursor, and VIEW stays', async () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    vi.useFakeTimers()
    expect(startHopHold()).toBe(true)
    expect(useHopHold.getState()).toMatchObject({ phase: 'holding', route: 'free' })
    vi.advanceTimersByTime(HOP_HOLD_MS - 50)
    expect(posted).toEqual([])
    vi.advanceTimersByTime(60)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBe('done')
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(aimed)
    expect(currentPadMode()).toBe('view')
    S().cancel()
  })

  it('a full bar whose commit is refused (a chain on the relays to choose first) shows that reason, not HOP COMMITTED (review of #1093)', async () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.useFakeTimers()
    expect(startHopHold()).toBe(true)
    useCyberspace.setState({ chainConflict: { kind: 'held' } as never })
    try {
      vi.advanceTimersByTime(HOP_HOLD_MS + 10)
      expect(useHopHold.getState().phase).toBe('refused')
      expect(useHopHold.getState().message).toMatch(/Choose which to keep first/)
      expect(posted).toEqual([])
    } finally {
      useCyberspace.setState({ chainConflict: null })
    }
  })

  it('let go before the bar is full: nothing is sent and the panel goes', () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.useFakeTimers()
    startHopHold()
    vi.advanceTimersByTime(HOP_HOLD_MS / 2)
    releaseHopHold()
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    expect(posted).toEqual([])
  })

  it('a paid route: the bar is HOSAKA\'s and a full bar opens today\'s HOSAKA card, nothing committed', () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const key = nextAction()!.cursorKey
    offer.force = { action: 'offload', step: null, cursorKey: key }
    try {
      useOffer.setState({ requestedFor: null, dismissedFor: null })
      vi.useFakeTimers()
      startHopHold()
      expect(useHopHold.getState().route).toBe('paid')
      vi.advanceTimersByTime(HOP_HOLD_MS + 10)
      expect(useOffer.getState().requestedFor).toBe(key)
      expect(posted).toEqual([])
    } finally { offer.force = null }
  })

  it('the cursor on your avatar, too far, a proof running or the other plane: the reason, no bar, nothing sent', () => {
    switchMode('view')
    vi.useFakeTimers()
    expect(startHopHold()).toBe(false)
    expect(useHopHold.getState()).toMatchObject({ phase: 'refused', refusal: 'home' })
    S().moveCursor(moveDirection(S().axes(), 'right'))
    useCyberspace.setState({ anchorPlane: S().plane === 0 ? 1 : 0 })
    expect(startHopHold()).toBe(false)
    expect(useHopHold.getState().refusal).toBe('plane')
    useCyberspace.setState({ anchorPlane: S().plane })
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    expect(startHopHold()).toBe(false)
    expect(useHopHold.getState().refusal).toBe('busy')
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' } })
    const key = nextAction()!.cursorKey
    offer.force = { action: 'too-far', step: null, cursorKey: key }
    try {
      expect(startHopHold()).toBe(false)
      expect(useHopHold.getState().refusal).toBe('far')
    } finally { offer.force = null }
    vi.advanceTimersByTime(HOP_HOLD_MS * 3)
    expect(posted).toEqual([])
  })

  it('leaving VIEW while held ends the hold with nothing sent', () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.useFakeTimers()
    startHopHold()
    S().clearFocus()
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    expect(posted).toEqual([])
  })

  it('the bar takes two seconds (owner, 2026-12-04: "Let\'s do 2 seconds, not 3"): just short of that, nothing is sent', () => {
    expect(HOP_HOLD_MS).toBe(2000)
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.useFakeTimers()
    startHopHold()
    vi.advanceTimersByTime(1950)
    expect(useHopHold.getState().phase).toBe('holding')
    expect(posted).toEqual([])
  })

  it('the bar starts slow: a quadratic ease-in over the hold', () => {
    expect(hopHoldProgress(0)).toBe(0)
    expect(hopHoldProgress(HOP_HOLD_MS / 2)).toBeCloseTo(0.25)
    expect(hopHoldProgress(HOP_HOLD_MS / 4)).toBeCloseTo(0.0625)
    expect(hopHoldProgress(HOP_HOLD_MS)).toBe(1)
    expect(hopHoldProgress(HOP_HOLD_MS * 2)).toBe(1)
    expect(hopHoldProgress(-5)).toBe(0)
  })

  it('commit now (Shift+Enter) while held: the same commit as a full bar, at once; with no hold, nothing', async () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const aimed = { ...S().cursor }
    expect(commitHopHoldNow()).toBe(false)
    expect(posted).toEqual([])
    vi.useFakeTimers()
    startHopHold()
    vi.advanceTimersByTime(100)
    expect(commitHopHoldNow()).toBe(true)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBe('done')
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(aimed)
    expect(currentPadMode()).toBe('view')
    S().cancel()
  })

  it('commit now goes through a full bar\'s checks: a paid route opens the HOSAKA card, nothing committed', () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const key = nextAction()!.cursorKey
    offer.force = { action: 'offload', step: null, cursorKey: key }
    try {
      useOffer.setState({ requestedFor: null, dismissedFor: null })
      vi.useFakeTimers()
      startHopHold()
      commitHopHoldNow()
      expect(useOffer.getState().requestedFor).toBe(key)
      expect(posted).toEqual([])
    } finally { offer.force = null }
  })

  it('moving the cursor while held cancels at once, nothing sent', () => {
    switchMode('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.useFakeTimers()
    startHopHold()
    S().moveCursor(moveDirection(S().axes(), 'right'))
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    expect(posted).toEqual([])
  })
})
