/**
 * markerInBag.test.ts - a Region Marker in an opened bag (DECK-0010 §8.19): read, never taken, and named in the bag
 * panels. Until 2026-12-31 a bag's 3346 entry was neither an item (lib/hidden fromInner knows none) nor counted as
 * read, so DISCOVERED showed the bag as empty and its record said one entry "cannot be read by this client". Now the
 * reading carries the owner's one standing Marker (BagReading.placed), the row wears its Signpost (hud/ItemIcon) and
 * the record lists its name and tier (hud/LootDetail).
 */
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { Signpost } from 'lucide-react'
import { regionKeyAt } from '../../shardCrypto'
import { bagReading, bagTemplate, messageInnerTemplate, unbag } from '../../hidden'
import { markerTemplate, markerTierName, pickUpFields, placingFields, markerFieldsOf } from '../markerEntry'
import { openedTitle, placedIn, unreadableTitle } from '../../../hud/DiscoveredPanel'
import { ItemIcon, distinctKinds, itemIconOf } from '../../../hud/ItemIcon'
import { NOTHING_MUTED, type Muted } from '../../muteList'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const at = { x: 90_000n, y: 4_000n, z: 71n }
const rk = regionKeyAt(at, 12, 20)
const bag = async (inners: ReturnType<typeof finalizeEvent>[], height = 12): Promise<ReturnType<typeof finalizeEvent>> =>
  finalizeEvent(await bagTemplate(inners, rk.key, rk.lookupId, height, 100), sk)
const marker = (title = 'Quiet Stacks'): ReturnType<typeof finalizeEvent> => finalizeEvent(markerTemplate(placingFields(at, 0, title, 'A calm corner', 60)), sk)

describe('a Region Marker in an opened bag', () => {
  it('is read, not an item: the reading names it and counts it readable', async () => {
    const m = marker()
    const outer = await bag([m])
    expect(await unbag(outer, rk.key)).toHaveLength(0)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 1, opaque: false, placed: [{ kind: 'marker', id: m.id, owner: pk, title: 'Quiet Stacks', tier: 12, plane: 0 }] })
    expect(openedTitle(outer.id, 0, undefined, bagReading(outer.id)?.placed)).toBe('Opened: a Region Marker, Quiet Stacks')
  })

  it('beside items: both said, and nothing called unreadable', async () => {
    const outer = await bag([finalizeEvent(messageInnerTemplate('hello', at, 1, 2), sk), marker()])
    expect(await unbag(outer, rk.key)).toHaveLength(1)
    expect(bagReading(outer.id)).toMatchObject({ entries: 2, readable: 2 })
    expect(openedTitle(outer.id, 1, undefined, bagReading(outer.id)?.placed)).toBe('Opened: 1 items and a Region Marker, Quiet Stacks')
  })

  it('a picked-up one is read, but nothing stands, so nothing is named', async () => {
    const m = marker()
    const out = finalizeEvent(markerTemplate(pickUpFields(markerFieldsOf(m)!, 80)), sk)
    const outer = await bag([out])
    await unbag(outer, rk.key)
    expect(bagReading(outer.id)).toEqual({ entries: 1, readable: 1, opaque: false })
    expect(unreadableTitle(outer.id)).toBe('Opened: nothing here to show')
  })

  it('a stranger\'s in your bag, or one in a bag of another height, is not read', async () => {
    const stranger = finalizeEvent(markerTemplate(placingFields(at, 0, 'Not yours', '', 60)), generateSecretKey())
    const a = await bag([stranger])
    await unbag(a, rk.key)
    expect(bagReading(a.id)).toEqual({ entries: 1, readable: 0, opaque: false })
    const b = await bag([marker()], 6)
    await unbag(b, rk.key)
    expect(bagReading(b.id)).toEqual({ entries: 1, readable: 0, opaque: false })
  })

  it('is left out where you muted that Marker, or its owner; your own never', async () => {
    const outer = await bag([marker()])
    await unbag(outer, rk.key)
    const it = { bagId: outer.id, lookupId: rk.lookupId }
    expect(placedIn(it, NOTHING_MUTED, '')).toHaveLength(1)
    const markerMuted: Muted = { ...NOTHING_MUTED, markers: new Set([`${pk}:${rk.lookupId}`]) }
    expect(placedIn(it, markerMuted, '')).toEqual([])
    expect(placedIn(it, { ...NOTHING_MUTED, pubkeys: new Set([pk]) }, '')).toEqual([])
    expect(placedIn(it, markerMuted, pk)).toHaveLength(1)
  })
})

describe('the Marker\'s icon and tier', () => {
  it('wears the Signpost its chip wears, once per bag row', () => {
    expect(itemIconOf('marker')).toBe(Signpost)
    expect(renderToString(createElement(ItemIcon, { type: 'marker', size: 10 }))).toContain('class="lucide lucide-signpost item-icon"')
    expect(distinctKinds([{ type: 'message', coin: false }, { type: 'marker', coin: false }, { type: 'marker', coin: false }])).toEqual([{ type: 'message', coin: false }, { type: 'marker', coin: false }])
  })

  it('names its tier by the owner\'s names', () => {
    expect(markerTierName(12)).toBe('Grid')
    expect(markerTierName(16)).toBe('Strata')
    expect(markerTierName(13)).toBe('h13')
  })
})
