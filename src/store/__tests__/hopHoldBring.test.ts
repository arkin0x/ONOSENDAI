/**
 * hopHoldBring.test.ts - Enter's and HOP HERE's press bring VIEW's cursor to the view first (owner item 58,
 * 2026-12-10; store/hopHold.ts pressHopHold, lib/viewFly.ts bringCursorDown): the route is worked out and the hop goes
 * for the cursor as brought; while held the cursor stays with the view, so a drag ends the bar with nothing sent and it
 * starts again once the cursor rests (REARM_MS); let go, nothing more follows. The scene's bring is stood in for here
 * by a fake that aims the view one cell off (scene/viewCursorStays.test.ts drives the real one).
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
import { switchMode } from '../padMode'
import { HOP_HOLD_MS, REARM_MS, liftHopHold, pressHopHold, resetHopHold, useHopHold } from '../hopHold'
import { placeSpawn } from '../fixtures/placeSpawn'
import { moveDirection } from '../../lib/moves'
import { bringingCursor, setCursorBringer, useViewFly } from '../../lib/viewFly'
import type { Position } from '../../lib/space'

const S = () => useCyberspace.getState()

/** Where the fake bring puts the cursor: the view "flown" one cell to the right of where it was. */
let viewAt: Position | null = null

beforeEach(async () => {
  posted.length = 0
  S().cancel()
  S().clearFocus()
  useCyberspace.setState({ proof: { ...S().proof, status: 'idle', message: null } })
  await placeSpawn()
  viewAt = null
  setCursorBringer(() => { if (viewAt) S().aimView(viewAt, S().anchorPlane) })
})

afterEach(() => {
  resetHopHold()
  setCursorBringer(null)
  useViewFly.setState({ key: 0, button: 0 })
  vi.useRealTimers()
})

/** VIEW up, the cursor on the avatar, and the view flown one cell right of it. */
function viewFlownRight(): Position {
  switchMode('view')
  const right = moveDirection(S().axes(), 'right')
  const to = { ...S().cursor }
  to[right.axis] += BigInt(right.dir)
  viewAt = to
  return to
}

describe('Enter or HOP HERE pressed: the cursor comes first (owner item 58)', () => {
  it('the press brings the cursor, the bar starts on it, and a full bar hops there', async () => {
    const to = viewFlownRight()
    vi.useFakeTimers()
    // With the cursor still on the avatar a plain hold has nowhere to go; the press brings it first.
    expect(pressHopHold(Date.now(), 'pointer')).toBe(true)
    expect(S().cursor).toEqual(to)
    expect(bringingCursor()).toBe(true)
    expect(useHopHold.getState()).toMatchObject({ phase: 'holding', route: 'free' })
    vi.advanceTimersByTime(HOP_HOLD_MS + 10)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 0))
    expect(useHopHold.getState().phase).toBe('done')
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(to)
    // A full bar lets go of the cursor: the hop goes where it stood.
    expect(bringingCursor()).toBe(false)
    S().cancel()
  })

  it('let go before the bar is full: nothing is sent, and the cursor stays where it was brought', () => {
    const to = viewFlownRight()
    vi.useFakeTimers()
    pressHopHold(Date.now(), 'key')
    vi.advanceTimersByTime(HOP_HOLD_MS / 2)
    liftHopHold('key')
    expect(bringingCursor()).toBe(false)
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    expect(posted).toEqual([])
    expect(S().cursor).toEqual(to)
  })

  it('held, a drag ends the bar with nothing sent; once the cursor rests the bar starts again there, and a full bar hops there', async () => {
    viewFlownRight()
    vi.useFakeTimers()
    pressHopHold(Date.now(), 'key')
    // The held press drags the cursor a cell further (as a fly would, scene/ViewFly.ts).
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const dragged = { ...S().cursor }
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(REARM_MS - 50)
    expect(useHopHold.getState().phase).toBeNull()
    vi.advanceTimersByTime(60)
    expect(useHopHold.getState().phase).toBe('holding')
    vi.advanceTimersByTime(HOP_HOLD_MS + 10)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 0))
    expect(posted).toHaveLength(1)
    expect(posted[0].to).toEqual(dragged)
    S().cancel()
  })

  it('still flying when the cursor would have rested: the bar waits for the fly to stop', () => {
    viewFlownRight()
    vi.useFakeTimers()
    pressHopHold(Date.now(), 'key')
    useViewFly.setState({ key: 1 })
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.advanceTimersByTime(REARM_MS * 3)
    expect(useHopHold.getState().phase).toBeNull()
    useViewFly.setState({ key: 0 })
    vi.advanceTimersByTime(REARM_MS + 10)
    expect(useHopHold.getState().phase).toBe('holding')
    vi.advanceTimersByTime(HOP_HOLD_MS * 2)
    liftHopHold('key')
  })

  it('let go, a later move of the cursor starts nothing', () => {
    viewFlownRight()
    vi.useFakeTimers()
    pressHopHold(Date.now(), 'key')
    liftHopHold('key')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    vi.advanceTimersByTime(REARM_MS + HOP_HOLD_MS * 2)
    expect(useHopHold.getState().phase).toBeNull()
    expect(posted).toEqual([])
  })

  it('leaving VIEW while held lets go of the cursor too', () => {
    viewFlownRight()
    vi.useFakeTimers()
    pressHopHold(Date.now(), 'pointer')
    S().clearFocus()
    expect(useHopHold.getState().phase).toBeNull()
    expect(bringingCursor()).toBe(false)
  })

  it('with nothing flown, the press is the hold as before: on the avatar, the reason and no bar', () => {
    switchMode('view')
    vi.useFakeTimers()
    expect(pressHopHold(Date.now(), 'key')).toBe(false)
    expect(useHopHold.getState()).toMatchObject({ phase: 'refused', refusal: 'home' })
    liftHopHold('key')
  })
})
