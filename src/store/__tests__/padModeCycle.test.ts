/**
 * padModeCycle.test.ts - the mode button's ring, HOP, VIEW, BUILD, SCAN and
 * back to HOP (arkinox, 2026-11-11; BUILD joined on 2026-11-02, SCAN between
 * BUILD and HOP on 2026-11-14), with WALK out of
 * it: a toggle that remembers the mode it was entered from and goes back to
 * it, and RECALL that stays in VIEW and BUILD (arkinox, 2026-11-12). Every
 * other way in and out of BUILD still works beside it: B, Esc, EXIT, a
 * deploy lined up, and spectating.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  // No relay is ever dialed from here: a socket that never opens.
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

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// A spectated avatar with nothing on the relay: the scene watches their spawn.
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

import { useCyberspace } from '../useCyberspace'
import { useBuilder } from '../useBuilder'
import { useShards } from '../useShards'
import { useWalk } from '../useWalk'
import { useToast } from '../useToast'
import { useRegion } from '../useRegion'
import { currentPadMode, enterWalk, leaveWalk, padMode, recall } from '../padMode'
import { useScan } from '../useScan'
import { resetModes, setModeOn, updateModes } from '../modeOrder'
import { escapeTop } from '../../hooks/useEscape'
import { stopSpectating } from '../../lib/spectator'
import { placeSpawn } from '../fixtures/placeSpawn'
import { takeCameraSnap } from '../../lib/cameraSnap'

const S = () => useCyberspace.getState()
const B = () => useBuilder.getState()

beforeEach(async () => {
  stopSpectating()
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployError: null })
  useWalk.getState().exit()
  B().exit()
  useScan.getState().exit()
  S().clearFocus()
  useToast.getState().dismiss()
  await placeSpawn()
  S().cancel()
  useCyberspace.setState({ scaleExp: 0 })
  // These walk the ring as it was before TERRAIN joined it (after WALK, on by default); the default ring is its own test.
  resetModes()
  updateModes((s) => setModeOn(s, 'terrain', false))
  expect(currentPadMode()).toBe('hop')
})


describe('the other ways in and out still work', () => {

  it('B goes from WALK into BUILD and back out, and Esc leaves BUILD', () => {
    useWalk.getState().enter()
    B().toggle()
    expect(S().walking).toBe(false)
    expect(B().active).toBe(true)
    B().toggle()
    expect(B().active).toBe(false)
    expect(currentPadMode()).toBe('hop')

    B().toggle()
    expect(B().active).toBe(true)
    escapeTop()
    expect(B().active).toBe(false)
  })


  it('names the mode with WALK first, then BUILD, then VIEW', () => {
    expect(padMode(true, false, false)).toBe('walk')
    expect(padMode(false, true, false)).toBe('build')
    expect(padMode(false, true, true)).toBe('build')
    expect(padMode(false, false, true)).toBe('view')
    expect(padMode(false, false, false)).toBe('hop')
    // SCAN only while its view is up, and never over WALK or BUILD.
    expect(padMode(false, false, true, true)).toBe('scan')
    expect(padMode(false, false, false, true)).toBe('hop')
    expect(padMode(false, true, true, true)).toBe('build')
    expect(padMode(true, false, true, true)).toBe('walk')
  })
})

describe('WALK, a toggle that remembers the mode (arkinox, 2026-11-12)', () => {


  it('keeps the zoom in and out of WALK', () => {
    useCyberspace.setState({ scaleExp: 4 })
    S().viewHere()
    enterWalk()
    expect(S().scaleExp).toBe(4)
    leaveWalk()
    expect(S().scaleExp).toBe(4)
  })

  it('does not start from BUILD while a deploy is lined up: the deploy and BUILD stay', () => {
    B().enter('build')
    const pending = { type: 'message' as const, text: 'hi' }
    useShards.setState({ pending })
    enterWalk()
    expect(S().walking).toBe(false)
    expect(B().active).toBe(true)
    expect(useShards.getState().pending).toEqual(pending)
  })

})

describe('RECALL stays in the mode (arkinox, 2026-11-12)', () => {
  it('in VIEW: the cursor and the view come home, VIEW stays, at the zoom you are at', () => {
    const home = { ...S().position }
    S().viewHere()
    for (let i = 0; i < 3; i++) S().moveCursor({ axis: 'x', dir: 1 })
    useCyberspace.setState({ scaleExp: 3 })
    recall()
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(home)
    expect(S().focus?.position).toEqual(home)
    expect(S().anchor).toEqual(home)
    expect(S().scaleExp).toBe(3)
  })

  // Owner, 2026-12-07 (item 20): "Recall is instant, with no lerp". RECALL asks the scene for one cut home
  // (lib/cameraSnap.ts); moving the cursor, and leaving VIEW, ask for none, so their eases stay.
  it('in VIEW asks the camera to cut home at once; a cursor step and a mode change do not', () => {
    takeCameraSnap()
    S().viewHere()
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(takeCameraSnap()).toBe(false)
    recall()
    expect(takeCameraSnap()).toBe(true)
    expect(takeCameraSnap()).toBe(false)
    S().moveCursor({ axis: 'x', dir: 1 })
    S().clearFocus()
    expect(takeCameraSnap()).toBe(false)
  })

  it('in VIEW lets go of what the view was a look at: the pin and a Nearby list a later RETURN would reopen', () => {
    S().viewHere()
    S().moveCursor({ axis: 'x', dir: 1 })
    useShards.getState().setNearbyReturn({ spectate: null, exploreIndex: null, anchor: { ...S().position }, anchorPlane: S().plane })
    S().dropPin({ ...S().cursor }, 'a pin')
    recall()
    expect(currentPadMode()).toBe('view')
    expect(useShards.getState().nearbyReturn).toBeNull()
    expect(S().pin).toBeNull()
  })

  it('stops a proof before it touches a grown region, as its STOP says', () => {
    S().viewHere()
    useRegion.getState().enter()
    useRegion.setState({ prefix: 'grown' })
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    recall()
    expect(S().proof.status).not.toBe('computing')
    expect(useRegion.getState().prefix).toBe('grown')
    useRegion.getState().exit()
  })

  it('in BUILD: the build cursor comes home, BUILD stays', () => {
    const home = { ...S().position }
    B().enter('build')
    S().moveCursor({ axis: 'x', dir: 1 })
    recall()
    expect(currentPadMode()).toBe('build')
    expect(S().cursor).toEqual(home)
  })

  it('in HOP: the cursor comes home, as before', () => {
    const home = { ...S().position }
    S().moveCursor({ axis: 'x', dir: 1 })
    recall()
    expect(currentPadMode()).toBe('hop')
    expect(S().cursor).toEqual(home)
  })

  it('in region mode: RESET a grown region, then back to the entry cell as X, then home with region mode ended, VIEW staying', () => {
    const home = { ...S().position }
    S().viewHere()
    S().moveCursor({ axis: 'x', dir: 1 })
    useRegion.getState().enter()
    const entry = { ...useRegion.getState().entry! }
    for (let i = 0; i < 40; i++) S().moveCursor({ axis: 'y', dir: 1 })
    expect(useRegion.getState().prefix).not.toBe(useRegion.getState().entryPrefix)
    recall()
    expect(useRegion.getState().prefix).toBe(useRegion.getState().entryPrefix)
    expect(useRegion.getState().active).toBe(true)
    recall()
    expect(useRegion.getState().active).toBe(true)
    expect(S().cursor).toEqual(entry)
    recall()
    expect(useRegion.getState().active).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(home)
  })
})
