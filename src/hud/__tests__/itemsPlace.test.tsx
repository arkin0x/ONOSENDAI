/**
 * itemsPlace.test.tsx: PLACE for an ITEMS row, only for what you made
 * (arkinox, 2026-11-06). It is the BAG's PLACE now (unified BAG plan, PR 5):
 * a row tapped shows PLACE and EQUIP n over the list (terrain/BagPick.tsx),
 * and a row that cannot be placed says why there instead. Mounted, each
 * store brought up to date first.
 */
import { describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear() }
}
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate, messageInnerTemplate } from '../../lib/hidden'
import { heldFromEntry, heldFromFind, heldFromForged, type HeldItem, type HeldPlace } from '../../lib/inventory'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards } from '../../store/useShards'
import { textOf, type Host } from '../../test/elementRoot'
import { mountItemsAndBag, shutBag, tapRow } from '../../test/bagMount'
import { itemEntry } from '../../terrain/bagPlace'
import { useBagOpen } from '../../terrain/bagOpen'

const at = { x: 1n, y: 2n, z: 3n }
const place: HeldPlace = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }
const COIN = 'cashuAeyJ0b2tlbiI6W3sibWludCI6Imh0dHBzOi8vbWludC50ZXN0IiwicHJvb2ZzIjpbXX1dfQ'

/** The bag on `chip`, `name`'s row (its words, or its id) tapped: whether PLACE shows over the list, and what the line says. */
async function tapIn(items: HeldItem[], me: string, chip: 'loot' | 'keys', name: string): Promise<{ place: boolean; line: string; title: string }> {
  useInventory.setState({ owner: me, items: Object.fromEntries(items.map((it) => [it.id, it])), storage: 'memory' })
  const m = await mountItemsAndBag({ open: chip })
  const row = m.all().find((h: Host) => h.type === 'li' && h.props['data-actions-row'] !== undefined && (h.props['data-actions-row'] === name || textOf(h).includes(name)))!
  await tapRow(row)
  const line = textOf(m.all().find((h: Host) => String(h.props.className ?? '').split(' ').includes('bagpick'))!)
  // PLACE is always there; it can be pressed only for what can be placed, and says why not in its tooltip.
  const btn = m.buttons(/^PLACE$/)[0]
  const place = !!btn && !btn.props.disabled
  const title = String(btn?.props.title ?? '')
  await m.unmount()
  return { place, line, title }
}

describe('PLACE in ITEMS', () => {
  it('on an item and a message you made; never on what someone else made, nor on a coin', async () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const them = generateSecretKey()
    const was = useCyberspace.getState().identity
    useCyberspace.setState({ identity: { ...was, pubkey: me } })
    const mine = forgeKey('My Key')
    const mineEv = finalizeEvent(keyInnerTemplate(mine, at, 0, 5), sk) as NostrEvent
    const theirs = forgeKey('Their Key')
    const theirEv = finalizeEvent(keyInnerTemplate(theirs, at, 0, 6), them) as NostrEvent
    const found = heldFromFind(me, { eventId: theirEv.id, inner: theirEv, keyHex: 'aa'.repeat(32), bagId: 'b', lookupId: 'l', author: theirEv.pubkey, at, plane: 0, height: 4, createdAt: 6, type: 'key', key: theirs }, 2)!
    const note = (text: string, sk2: Uint8Array) => {
      const ev = finalizeEvent(messageInnerTemplate(text, at, 0, 7), sk2) as NostrEvent
      return heldFromEntry(me, { event: ev, body: { type: 'message', text }, verified: true } as never, { chestId: 'c', chestName: 'Wind Chest' }, place, 3)
    }
    try {
      const forged = heldFromForged(me, mineEv, mine, place, 1)
      const own = note('my own words', sk)
      const their = note('their words', them)
      const coin = note(COIN, sk)
      const items = [forged, found, own, their, coin]
      // The rule (useShards placeCopyOf): what you made, never what someone else made, nor a coin.
      expect(items.map((it) => itemEntry(it, me).entry !== null)).toEqual([true, false, true, false, false])
      expect(itemEntry({ ...forged, archived: 1 }, me)).toMatchObject({ entry: null, why: expect.stringContaining('Unarchive') })
      // In the bag: PLACE for yours, beside EQUIP; for the rest PLACE is off, why in its tooltip, and the line says no
      // words (owner, 2026-12-05 evening: the name again and "You didn't make this" are gone; the row says who made it).
      expect(await tapIn(items, me, 'keys', 'My Key')).toMatchObject({ place: true, line: 'EQUIPPLACE' })
      expect(await tapIn(items, me, 'keys', 'Their Key')).toMatchObject({ place: false, line: 'EQUIPPLACE', title: "You didn't make this." })
      expect(await tapIn(items, me, 'loot', 'my own words')).toMatchObject({ place: true })
      expect((await tapIn(items, me, 'loot', 'their words')).place).toBe(false)
      expect((await tapIn(items, me, 'loot', coin.id)).place).toBe(false)
    } finally {
      shutBag()
      useBagOpen.setState({ pick: null })
      useShards.setState({ pending: null })
      useCyberspace.setState({ identity: was })
    }
  })
})
