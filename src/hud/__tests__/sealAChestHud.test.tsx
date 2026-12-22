/**
 * sealAChestHud.test.tsx: the three distinct buttons (arkinox, 2026-10-26:
 * "buttons should be forge an item / seal a chest / seal a door"; 2026-10-31:
 * "i thought we talked about these being distinct"), the chest modal after
 * PLACE CHEST, and EDIT · MOVE · ADD · DELETE on a chest of yours, for you
 * alone (4.8). Rendered to a string, each store brought up to date first.
 */
import { renderToStaticMarkup } from 'react-dom/server'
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

// The card's one shared canvas lives outside the card (scene/CardSpin): here, what it is asked to draw.
vi.mock('../../scene/CardSpin', () => ({ CardSpin: ({ shard, wide }: { shard: { name: string } | null; wide?: boolean }) => <div aria-label={`${shard?.name}, turning`} style={{ width: wide ? '100%' : 160 }} /> }))
vi.mock('../../lib/relay', () => ({
  // The backup relay's sign-in line (RelayTrouble BackupTrouble): signed in.
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { forgeKey, sealEntries } from '../../lib/chests'
import { chestInnerTemplate, chestItemOf, keyInnerTemplate, messageInnerTemplate, type ChestItem } from '../../lib/hidden'
import { heldFromForged } from '../../lib/inventory'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards, type MyDeployment } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useBuilder } from '../../store/useBuilder'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { SecretModal } from '../SecretModal'
import { ShardsPanel } from '../ShardsPanel'
import { ChestCompose } from '../ChestCompose'

const at = { x: 1n, y: 2n, z: 3n }

function render(el: JSX.Element): string {
  for (const store of [useShards, useInventory, useCyberspace, useWorkshop, useBuilder, useNewcomer] as const) Object.assign(store.getInitialState(), store.getState())
  return renderToStaticMarkup(el)
}

function chestEvent(sk: Uint8Array): { event: NostrEvent; chest: ChestItem } {
  const lock = getPublicKey(generateSecretKey())
  const sealed = sealEntries([finalizeEvent(messageInnerTemplate('inside', at, 0, 1), sk) as NostrEvent], lock)
  const item: ChestItem = { name: 'Wind Chest', lockPubkey: lock, senderPubkey: sealed.senderPubkey, requires: 'the Wind Key', payload: sealed.payload }
  const event = finalizeEvent(chestInnerTemplate(item, at, 0, 1), sk) as NostrEvent
  return { event, chest: chestItemOf(event)! }
}

beforeEach(() => {
  useShards.setState({ mine: [], discovered: {}, deleted: {}, deletedBags: {}, selectedSecret: null, curated: null, pending: null })
})

/** The card's action buttons, in order. */
const actions = (html: string): string[] => {
  const row = html.slice(html.indexOf('secret__actions'))
  return [...row.slice(0, row.indexOf('</div>')).matchAll(/<button[^>]*>(?:<svg.*?<\/svg>)?([^<]*)<\/button>/g)].map((m) => m[1])
}

// The Create panel places nothing itself; BUILD has every one (arkinox, 2026-11-11), in the bag's MAKE now.
describe('the Create panel', () => {
  it('has no place buttons of its own, and keeps BUILD: past the tour a plain button that opens the bag on MAKE', () => {
    const html = render(<ShardsPanel />)
    for (const t of ['DEPLOY AN OBJECT', 'WRITE A MESSAGE', 'FORGE AN ITEM', 'SEAL A CHEST', 'SEAL A DOOR', 'PLACE AUDIO', 'shards__textarea', 'SHARD FEED']) expect(html).not.toContain(t)
    // Its word is BUILD (owner, 2026-12-05: "you renamed BUILD to PLACE. I think BUILD was better."); no mode to press in.
    expect(html).toMatch(/shards__build[^"]*"[^>]*>(?:<svg.*?<\/svg>)? BUILD<\/button>/)
    expect(html).not.toMatch(/shards__build[^"]*" aria-pressed/)
    expect(html).toMatch(/title="Build: what you have and what you can make \(B\)"/)
  })

  it('on the teaching list, while BUILD is open, its button says EXIT BUILD', () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    // The static renderer reads a store as it was made, not as it is.
    useTeachingList.getInitialState().on = true
    useBuilder.setState({ active: true })
    try {
      const html = render(<ShardsPanel />)
      expect(html).toMatch(/shards__build[^"]*"[^>]*>(?:<svg.*?<\/svg>)? ?EXIT BUILD<\/button>/)
      expect(html).not.toContain('DONE PLACING')
    } finally { useBuilder.setState({ active: false }); useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false }); useTeachingList.getInitialState().on = false }
  })
})

describe('the chest modal after PLACE CHEST', () => {
  it('shows the chest in 3D, its name, lock and label, ADD, and SEAL; never AIM', () => {
    const lock = forgeKey('Wind Key')
    useCyberspace.setState({ live: false })
    useShards.getState().startPlaceChest({ name: 'Wind Chest', lock: { pubkey: lock.itemPubkey, label: 'a pasted key' }, requires: '', contents: [{ kind: 'message', text: 'inside' }] })
    useShards.getState().placeChest()
    const html = render(<ChestCompose onDone={() => undefined} />)
    expect(html).toContain('secret__spin--look')
    expect(html.indexOf('secret__spin--look')).toBeLessThan(html.indexOf('aria-label="Chest name"'))
    for (const t of ['+ MESSAGE', '+ SHARD', '+ ITEM', '+ AUDIO', 'MOVE', 'CANCEL', 'SEAL (LOCAL)']) expect(html).toContain(t)
    expect(html).not.toContain('>AIM<')
    useShards.getState().cancelDeploy()
  })
})

describe('the lock: keys you hold, and keys you placed and never picked up (arkinox, 2026-11-06)', () => {
  it('lists a key you placed and never picked up beside one you hold, and nobody else’s', () => {
    const me = useCyberspace.getState().identity
    const sk = generateSecretKey()
    useCyberspace.setState({ identity: { ...me, pubkey: getPublicKey(sk) }, live: false })
    const placed = forgeKey('Placed Key')
    const event = finalizeEvent(keyInnerTemplate(placed, at, 0, 5), sk) as NostrEvent
    const row: MyDeployment = { eventId: event.id, inner: event, type: 'key', key: placed, bagId: 'bag', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4, lookupId: 'lookup', keyHex: 'aa'.repeat(32), relays: [], createdAt: 5, published: false }
    const theirs = forgeKey('Their Key')
    const theirEvent = finalizeEvent(keyInnerTemplate(theirs, at, 0, 6), generateSecretKey()) as NostrEvent
    const held = forgeKey('Held Key')
    const heldEvent = finalizeEvent(keyInnerTemplate(held, at, 0, 2), sk) as NostrEvent
    useShards.setState({ mine: [row, { ...row, eventId: theirEvent.id, inner: theirEvent, key: theirs }] })
    useInventory.setState({ owner: getPublicKey(sk), items: { [heldEvent.id]: heldFromForged(getPublicKey(sk), heldEvent, held, { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }, 2) }, storage: 'memory' })
    useShards.getState().startPlaceChest({ name: 'Wind Chest', lock: null, requires: '', contents: [{ kind: 'message', text: 'inside' }] })
    useShards.getState().placeChest()
    const html = render(<ChestCompose onDone={() => undefined} />)
    const select = html.slice(html.indexOf('aria-label="Seal to an item you hold or made"'))
    const options = [...select.slice(0, select.indexOf('</select>')).matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1])
    expect(options).toEqual(['paste a public key below', 'Placed Key', 'Held Key'])
    useShards.getState().cancelDeploy()
    useInventory.setState({ items: {} })
    useCyberspace.setState({ identity: me })
  })
})

describe('EDIT · MOVE · ADD · DELETE on a chest', () => {
  it('a chest you hid: EDIT, MOVE, ADD, then DELETE, in that order', () => {
    const me = useCyberspace.getState().identity
    const sk = generateSecretKey()
    useCyberspace.setState({ identity: { ...me, pubkey: getPublicKey(sk) } })
    const { event, chest } = chestEvent(sk)
    const row: MyDeployment = { eventId: event.id, inner: event, type: 'chest', chest, bagId: 'bag', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4, lookupId: 'lookup', keyHex: 'aa'.repeat(32), relays: [], createdAt: 1, published: false }
    useShards.setState({ mine: [row], selectedSecret: event.id })
    const a = actions(render(<SecretModal />))
    expect(a.slice(1)).toEqual(['EDIT', 'MOVE', 'ADD', 'CONVERT TO DOOR', 'DELETE'])
    useCyberspace.setState({ identity: me })
  })

  it('someone else’s chest has none of them', () => {
    const { event, chest } = chestEvent(generateSecretKey())
    useShards.setState({ discovered: { [event.id]: { eventId: event.id, inner: event, keyHex: 'aa'.repeat(32), bagId: 'bag', lookupId: 'lookup', author: event.pubkey, at, plane: 0, height: 4, createdAt: 1, type: 'chest', chest } }, selectedSecret: event.id })
    const a = actions(render(<SecretModal />))
    for (const t of ['EDIT', 'MOVE', 'ADD', 'DELETE']) expect(a).not.toContain(t)
  })
})
