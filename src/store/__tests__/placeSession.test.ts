/**
 * placeSession.test.ts - placing without a BUILD mode past the tour (store/placeSession.ts; owner, 2026-12-03: only
 * MAIN and VIEW; PROPOSAL-v2.md phase 5). A deploy opens VIEW at its cursor and the Builder works under the cards as
 * a quiet session; a door just sealed keeps the session for its room (MAKE comes back over it, hud/BagMake.tsx); the
 * teaching list keeps the BUILD mode. CREATE's BUILD opens the bag on MAKE now (tested in hud/__tests__/bagMake.test.tsx).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

import { useCyberspace, VIEW_FOCUS_LABEL } from '../useCyberspace'
import { useBuilder } from '../useBuilder'
import { useShards } from '../useShards'
import { useWalk } from '../useWalk'
import { useScan } from '../useScan'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../modeOrder'
import { currentPadMode } from '../padMode'
import { pressView } from '../viewToggle'
import { usePlacing } from '../placeSession'
import { againName } from '../useShards'
import { useTerrain } from '../useTerrain'
import { moveDirection } from '../../lib/moves'
import { donePlacing, useStash } from '../../hud/stash'
import { makeTile } from '../../hud/BagMake'
import { useBagOpen, bagClosed } from '../../terrain/bagOpen'
import { openBagOnMake } from '../../terrain/openBag'
import { forgeKey } from '../../lib/chests'
import { crosshairSpot } from '../../lib/terrain/terrainCursor'
import { stopSpectating } from '../../lib/spectator'
import { placeSpawn } from '../fixtures/placeSpawn'

const S = () => useCyberspace.getState()
const B = () => useBuilder.getState()
const away = () => ({ ...S().position, x: S().position.x + 7n })
const message = { type: 'message', text: 'hi' } as never

beforeEach(async () => {
  stopSpectating()
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  useShards.setState({ mine: [], pending: null, placedLast: null, deployStatus: 'idle', deployError: null, deployInto: null })
  useWalk.getState().exit()
  B().exit()
  useScan.getState().exit()
  S().clearFocus()
  usePlacing.setState({ fromMain: false })
  await placeSpawn()
  S().cancel()
})
afterEach(() => {
  useStash.getState().close()
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
  useShards.setState({ pending: null, placedLast: null })
  B().exit()
  S().clearFocus()
})

describe('placing past the tour: VIEW, never a BUILD mode (owner, 2026-12-03)', () => {
  it('a deploy lined up in VIEW places at VIEW\'s cursor: the pad stays VIEW, nothing says BUILD', () => {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    useShards.setState({ pending: message })
    expect(B().active).toBe(true)
    expect(B().quiet).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(S().viewing()).toBe(true)
    expect(S().cursor).toEqual(away())
  })

  it('the session ends with what it placed (CANCEL): VIEW stays where it was, no old HOP', () => {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    useShards.setState({ pending: message })
    useShards.getState().cancelDeploy()
    expect(B().active).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(away())
  })

  it('VIEW again waits while something is lined up, then ends the session first', () => {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    useShards.setState({ pending: message })
    pressView()
    expect(B().active).toBe(true)
    expect(useShards.getState().pending).not.toBeNull()
  })

  it('a deploy from the old HOP (nothing on screen) opens VIEW first, at your head', () => {
    expect(currentPadMode()).toBe('hop')
    useShards.setState({ pending: message })
    expect(B().quiet).toBe(true)
    expect(S().viewing()).toBe(true)
    expect(currentPadMode()).toBe('view')
  })

  it('a door just sealed keeps the session for its room; it ends once nothing goes into a room', () => {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    useShards.setState({ pending: message })
    expect(B().quiet).toBe(true)
    // useBuilder sets the room from the same change that ends the door's deploy.
    useShards.setState({ pending: null, deployStatus: 'done', deployInto: 1 })
    expect(B().active).toBe(true)
    expect(currentPadMode()).toBe('view')
    // Closing the bag over the room (hud/BagMake.tsx) lets go of it, and the quiet session ends with it.
    useShards.setState({ deployInto: null })
    B().exit()
    expect(B().active).toBe(false)
    expect(S().cursor).toEqual(away())
  })
})

describe('AGAIN in VIEW, as in MAIN (review of #1147)', () => {
  it('a real place, HIDE and DONE in VIEW from MAKE: the session ends, AGAIN stays, and MAKE\'s AGAIN lines it up again', async () => {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    // MAKE's MESSAGE, its composer's PLACE MESSAGE: the session starts at VIEW's cursor.
    openBagOnMake()
    makeTile('message')
    expect(useStash.getState().message).toBe(true)
    useShards.getState().startDeployMessage('meet at the skyway')
    expect(B().quiet).toBe(true)
    // Off your avatar, then HIDE.
    S().moveCursor(moveDirection(S().axes(), 'up'))
    await useShards.getState().deploy()
    expect(useShards.getState().deployError).toBeNull()
    expect(useShards.getState().mine).toHaveLength(1)
    // DONE on the copy lined up again: the quiet session ends with it, and AGAIN outlives it.
    donePlacing()
    expect(B().active).toBe(false)
    expect(againName(useShards.getState())).toBe('meet at the skyway')
    // Back on MAKE, AGAIN lines up the same message again.
    await new Promise((r) => setTimeout(r, 5))
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')
    makeTile('again')
    expect(useShards.getState().pending).toMatchObject({ type: 'message', text: 'meet at the skyway' })
    expect(B().quiet).toBe(true)
  })
})

describe('AGAIN is one identity\'s (review of #1147)', () => {
  const other = 'c3'.repeat(32)
  let was: { pubkey: string; npub: string }
  beforeEach(() => { was = { ...S().identity } })
  afterEach(() => { useCyberspace.setState({ identity: was }) })

  /** Everything this device keeps in localStorage, key by key: a switch deletes none of it. */
  const storedNow = (): Record<string, string | null> => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map((k) => [k, localStorage.getItem(k)]))

  /**
   * MAKE's MESSAGE in VIEW, placed with HIDE: its copy lined up again for AGAIN. (A key is never lined up again, being
   * one item; what AGAIN carries is what any repeatable placement carries, hidden audio's file key among them.)
   */
  async function placeOne(): Promise<void> {
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    openBagOnMake()
    makeTile('message')
    useShards.getState().startDeployMessage('only mine')
    expect(B().quiet).toBe(true)
    S().moveCursor(moveDirection(S().axes(), 'up'))
    await useShards.getState().deploy()
    expect(useShards.getState().deployError).toBeNull()
  }

  it('after DONE: another identity finds no AGAIN, so the old one\'s placement cannot be placed again', async () => {
    await placeOne()
    donePlacing()
    expect(B().active).toBe(false)
    expect(useShards.getState().placedLast?.pending).toMatchObject({ type: 'message', text: 'only mine' })
    useCyberspace.setState({ identity: { pubkey: other, npub: 'npub-other' } })
    expect(useShards.getState().placedLast).toBeNull()
    expect(againName(useShards.getState())).toBeNull()
  })

  it('mid-session, the copy lined up: the switch stands it down and AGAIN goes with it', async () => {
    await placeOne()
    expect(B().active).toBe(true)
    expect(useShards.getState().pending).toMatchObject({ type: 'message', text: 'only mine' })
    useCyberspace.setState({ identity: { pubkey: other, npub: 'npub-other' } })
    expect(useShards.getState().pending).toBeNull()
    expect(useShards.getState().placedLast).toBeNull()
    expect(B().active).toBe(false)
    // The copy was placed already: it is never kept as a draft for the next identity's composer.
    expect(useBuilder.getState().messageDraft).toBeNull()
  })

  it('a switch while one is on its way: refused, it stands down with its error, and goes back to the identity that lined it up', async () => {
    const me = S().identity.pubkey
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    openBagOnMake()
    makeTile('message')
    useShards.getState().startDeployMessage('on its way')
    S().moveCursor(moveDirection(S().axes(), 'up'))
    const going = useShards.getState().deploy()
    useCyberspace.setState({ identity: { pubkey: other, npub: 'npub-other' } })
    await going
    // The new identity sees none of it: nothing lined up, no error, no AGAIN, no draft.
    expect(useShards.getState().pending).toBeNull()
    expect(useShards.getState().deployError).toBeNull()
    expect(useShards.getState().deployStatus).toBe('idle')
    expect(useShards.getState().placedLast).toBeNull()
    expect(useBuilder.getState().messageDraft).toBeNull()
    // Back as the first identity: its message waits in the composer.
    useCyberspace.setState({ identity: { pubkey: me, npub: was.npub } })
    expect(useBuilder.getState().messageDraft).toBe('on its way')
  })

  it('an item lined up in VIEW: the switch takes its forged key away from the new identity, and switching back finds it', async () => {
    const me = S().identity.pubkey
    S().viewAt(away(), S().plane, VIEW_FOCUS_LABEL)
    openBagOnMake()
    makeTile('key')
    const key = forgeKey('Silver Key')
    useShards.getState().startDeployKey(key)
    expect(B().active).toBe(true)
    const stored = storedNow()
    useCyberspace.setState({ identity: { pubkey: other, npub: 'npub-other' } })
    expect(useShards.getState().pending).toBeNull()
    expect(useBuilder.getState().itemDraft).toBeNull()
    expect(useBuilder.getState().messageDraft).toBeNull()
    // With no draft, the new identity's ITEM composer forges a key of its own (hud/KeyCompose.tsx), and nothing stored changed.
    expect(useBuilder.getState().takeItemDraft('key')).toBeNull()
    expect(storedNow()).toEqual(stored)
    // Back as the first identity: its item, the same keypair, waits for its composer; nothing stored was lost.
    useCyberspace.setState({ identity: { pubkey: me, npub: was.npub } })
    expect(useBuilder.getState().itemDraft).toMatchObject({ type: 'key', key: { itemPubkey: key.itemPubkey, name: 'Silver Key' } })
    expect(storedNow()).toEqual(stored)
  })

  it('a composer open at the switch closes, so nothing typed or forged as one identity is placed as another', () => {
    useStash.getState().openKey()
    expect(useStash.getState().key).toBe(true)
    useCyberspace.setState({ identity: { pubkey: other, npub: 'npub-other' } })
    expect(useStash.getState().key).toBe(false)
  })
})

describe('the teaching list keeps BUILD as a mode', () => {
  it('a deploy enters BUILD, as before', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    useShards.setState({ pending: message })
    expect(B().active).toBe(true)
    expect(B().quiet).toBe(false)
    expect(currentPadMode()).toBe('build')
  })
})

describe('MAIN\'s crosshair as a place (crosshairSpot)', () => {
  const origin = { x: 1000n, y: 2000n, z: 3000n }
  it('the cell a block would go into: the hit\'s cell plus its face', () => {
    expect(crosshairSpot(origin, { hit: { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }, air: null })).toEqual({ x: 1001n, y: 2003n, z: 3003n })
  })
  it('with no block in reach, the air ghost\'s cell; with neither, or no field, nothing', () => {
    expect(crosshairSpot(origin, { hit: null, air: { cell: [4, 0, -2], eye: null } })).toEqual({ x: 1004n, y: 2000n, z: 2998n })
    expect(crosshairSpot(origin, { hit: null, air: null })).toBeNull()
    expect(crosshairSpot(null, { hit: { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }, air: null })).toBeNull()
  })
})
