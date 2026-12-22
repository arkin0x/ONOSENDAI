/**
 * hotbarSlotArt.test.tsx - what a typed hotbar slot draws (terrain/SlotStrip.tsx HeldFace; owner, 2026-12-05: "key
 * item in hotbar should have proper preview image", "blueprint in the hotbar should have a proper image preview",
 * "sound in hotbar should have the same icon as it has in the modal row"), one case per kind, rendered on the server
 * with the stores filled:
 * - a shard: its own picture (ShardThumb), the art box round it;
 * - a key item: its own picture, as its ITEMS row draws it (ItemThumb through heldThumbProps); a key with a model is
 *   handed its model as the row's is;
 * - a sound: the waveform its ITEMS row draws;
 * - a blueprint: its drawn model, still (BlueprintModel, as its BLUEPRINTS row), from views read once per card;
 * - a seed, or a thing gone from where it is kept, or a picture not lent yet: the kind's icon, in the same art box.
 * The pictures for items and blueprints are lent by their own modules (terrain/bagPanels.ts lendSlotArt), so the hotbar
 * never loads them (src/hud/__tests__/chainAhead.test.tsx). No network.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { fromPayload, type ShardModel } from 'sno-core/shards'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [], trouble: null })), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { HeldFace, SLOT_ART_PX } from '../SlotStrip'
import { useSlotArt, type SlotArt } from '../bagPanels'
import { fitOf, fitStyle } from '../slotFit'
import { MESSAGE_PICTURE, MESSAGE_PICTURE_SMALL } from '../../hud/MessageThumb'
import { ItemThumb, heldThumbProps } from '../../hud/ItemThumb'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useWorkshop } from '../../store/useWorkshop'
import { useThumbs } from '../../store/useThumbs'
import { useInventory } from '../../store/useInventory'
import { useBlueprints } from '../../store/useBlueprints'
import { thumbKeyOf } from '../../lib/thumbKey'
import { ownThumbKey } from '../../store/localObjects'
import { useCyberspace } from '../../store/useCyberspace'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate, messageInnerTemplate } from '../../lib/hidden'
import { heldFromForged, type HeldItem } from '../../lib/inventory'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE } from '../../lib/itemsSeen'
import type { HeldEntry } from '../../lib/terrain/hotbarSlots'

const SHARD_PNG = 'data:image/png;base64,c2hhcmQ='
const KEY_PNG = 'data:image/png;base64,a2V5'
const BAG_SHARDS = readFileSync(join(__dirname, '..', 'BagShards.tsx'), 'utf8')
const OWN_PNG = 'data:image/png;base64,b3du'
const BOXES_PNG = 'data:image/png;base64,Ym94ZXM='
const GATE: Arrangement = { size: [3, 3, 1], cells: Uint16Array.from([12, 0, 12, 12, 0, 12, 7, 7, 7]) }

let lent: { item?: SlotArt; blueprint?: SlotArt } = {}
let key: HeldItem
let sound: HeldItem
let letter: HeldItem
let coinNote: HeldItem
const COIN = 'cashuAeyJ0b2tlbiI6W3sibWludCI6Imh0dHBzOi8vbWludC50ZXN0IiwicHJvb2ZzIjpbXX1dfQ'
let card: BlueprintCard

const face = (e: HeldEntry, size?: number): string => renderToString(createElement(HeldFace, { e, size }))
/** The art box's own attributes and what is drawn in it, from the markup. */
const artBox = (html: string): string => /^<span class="terrain-slot__art" data-art="[a-z]+">/.exec(html)?.[0] ?? ''

beforeAll(async () => {
  // The modules that lend the pictures, loaded as the app loads them (Hud imports ITEMS, ITEMS imports BLUEPRINTS).
  await import('../../hud/InventoryPanel')
  lent = { ...useSlotArt.getState() }
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  const lantern: ShardModel = { ...fromPayload({ v: 2, name: 'Lantern', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 's0')!, updatedAt: 100 }
  useWorkshop.setState({ shards: [lantern] })
  useThumbs.setState({ urls: { [thumbKeyOf(lantern)]: SHARD_PNG } })
  const at = { x: 1n, y: 2n, z: 3n }
  const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
  const lock = { ...forgeKey('Silver Key'), image: KEY_PNG }
  key = heldFromForged(me, finalizeEvent(keyInnerTemplate(lock, at, 0, 80), sk) as NostrEvent, lock, place, 80)
  const ev = finalizeEvent(messageInnerTemplate('Night Drive', at, 0, 90), sk) as NostrEvent
  sound = {
    rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type: 'audio', name: 'Night Drive', event: ev, author: me, verified: true, source: 'forged', place, at: 90,
    audio: { title: 'Night Drive', about: '', url: `https://blossom.test/${'ab'.repeat(32)}`, mime: 'audio/mpeg', hash: 'ab'.repeat(32), originalHash: '', size: 0, keyHex: '00'.repeat(32), nonceHex: '00'.repeat(12) },
  } as HeldItem
  const note = finalizeEvent(messageInnerTemplate('Meet me at the gate', at, 0, 95), sk) as NostrEvent
  letter = { rowKey: `${me}/${note.id}`, owner: me, id: note.id, type: 'message', name: 'Meet me at the gate', text: 'Meet me at the gate', event: note, author: me, verified: true, source: 'forged', place, at: 95 } as HeldItem
  const cashuEv = finalizeEvent(messageInnerTemplate(COIN, at, 0, 96), sk) as NostrEvent
  coinNote = { rowKey: `${me}/${cashuEv.id}`, owner: me, id: cashuEv.id, type: 'message', name: 'cashu', text: COIN, event: cashuEv, author: me, verified: true, source: 'forged', place, at: 96 } as HeldItem
  useInventory.setState({ owner: me, items: { [key.id]: key, [sound.id]: sound, [letter.id]: letter, [coinNote.id]: coinNote }, storage: 'indexeddb' })
  const sheet: Sheet = { ...sheetShape(GATE, () => true), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: '7'.repeat(64), sheet, sealed: 'AAAA', title: 'Little Gate', createdAt: SEEN_SINCE }), sk) as NostrEvent
  card = { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: SEEN_SINCE + 1, secret: makerSecret(GATE, new Uint8Array(32)) }
  useBlueprints.setState({ owner: me, cards: [card], toys: [], fresh: new Set() })
}, 60_000)
afterEach(() => { useSlotArt.setState(lent, true) })

describe('a typed hotbar slot\'s picture', () => {
  it('ITEMS and BLUEPRINTS lend theirs when loaded', () => {
    expect(typeof lent.item).toBe('function')
    expect(typeof lent.blueprint).toBe('function')
  })

  it('a shard: its own picture in the art box, the slot\'s art size by default', () => {
    const html = face({ kind: 'shard', id: 's0', name: 'Lantern' })
    expect(artBox(html)).toBe('<span class="terrain-slot__art" data-art="shard">')
    expect(html).toContain(`src="${SHARD_PNG}"`)
    expect(html).toContain('terrain-slot__thumb')
    expect(SLOT_ART_PX).toBe(64)
  })

  // Owner, 2026-12-15: "when you put a composite shard (one that has sub-shards) into the hotbar, it only shows the
  // boxes and nothing else". The slot drew it as the world does, its pieces from the relays only, so pieces no relay
  // holds were placeholder boxes. A shard on the hotbar is one of yours: its picture is its SHARDS row's, pieces from
  // your workshop first (ShardThumb `own`, kept under ownThumbKey, never the world's key).
  it('a composite shard of yours: the picture with your own pieces, not the world\'s one of placeholder boxes', () => {
    const me = 'e'.repeat(64)
    const was = { identity: useCyberspace.getState().identity, shards: useWorkshop.getState().shards, urls: useThumbs.getState().urls }
    const pillar: ShardModel = { ...fromPayload({ v: 2, name: 'Pillar', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 6, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 'pillar')!, updatedAt: 100 }
    const gate: ShardModel = { ...fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [] }, 'gate')!, refs: [['a', `33331:${me}:pillar`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }], updatedAt: 100 }
    try {
      useCyberspace.setState({ identity: { ...was.identity, pubkey: me } })
      useWorkshop.setState({ shards: [pillar, gate] })
      const own = ownThumbKey(gate)
      expect(own).not.toBe(thumbKeyOf(gate))
      useThumbs.setState({ urls: { [own]: OWN_PNG, [thumbKeyOf(gate)]: BOXES_PNG } })
      const html = face({ kind: 'shard', id: 'gate', name: 'Gate' })
      expect(html).toContain(`src="${OWN_PNG}"`)
      expect(html).not.toContain(BOXES_PNG)
    } finally {
      useCyberspace.setState({ identity: was.identity })
      useWorkshop.setState({ shards: was.shards })
      useThumbs.setState({ urls: was.urls })
    }
  })

  // BAG SHARDS' MINE tiles are your workshop's shards: drawn with your pieces too (review, 2026-12-16).
  it('ItemThumb `own`: a composite of yours with your pieces; without it, as the world draws it', () => {
    const me = 'e'.repeat(64)
    const was = { identity: useCyberspace.getState().identity, shards: useWorkshop.getState().shards, urls: useThumbs.getState().urls }
    const pillar: ShardModel = { ...fromPayload({ v: 2, name: 'Pillar', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 6, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 'pillar')!, updatedAt: 100 }
    const gate: ShardModel = { ...fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [] }, 'gate')!, refs: [['a', `33331:${me}:pillar`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }], updatedAt: 100 }
    try {
      useCyberspace.setState({ identity: { ...was.identity, pubkey: me } })
      useWorkshop.setState({ shards: [pillar, gate] })
      useThumbs.setState({ urls: { [ownThumbKey(gate)]: OWN_PNG, [thumbKeyOf(gate)]: BOXES_PNG } })
      expect(renderToString(createElement(ItemThumb, { type: 'shard', shard: gate, own: true }))).toContain(`src="${OWN_PNG}"`)
      expect(renderToString(createElement(ItemThumb, { type: 'shard', shard: gate }))).toContain(`src="${BOXES_PNG}"`)
      expect(BAG_SHARDS).toContain('<ItemThumb type="shard" shard={s} own />')
    } finally {
      useCyberspace.setState({ identity: was.identity })
      useWorkshop.setState({ shards: was.shards })
      useThumbs.setState({ urls: was.urls })
    }
  })

  it('a key item: its own picture, as its ITEMS row draws it', () => {
    const html = face({ kind: 'item', id: key.id, name: key.name })
    expect(artBox(html)).toBe('<span class="terrain-slot__art" data-art="item">')
    expect(html).toContain(`src="${KEY_PNG}"`)
    expect(html).toContain('slotart__frame')
    expect(html).not.toContain('terrain-slot__icon')
  })

  it('the row and the slot hand a key the same picture and model; a sound its file; a shard item its shard', () => {
    const model = { address: 'a', lookup: 'l' } as never
    expect(heldThumbProps({ type: 'key', key: { image: KEY_PNG, model } } as never)).toEqual({ type: 'key', image: KEY_PNG, model })
    expect(heldThumbProps(sound)).toEqual({ type: 'audio', coin: false, shard: undefined, audio: sound.audio, picture: false })
    expect(heldThumbProps({ type: 'message' } as never, true)).toEqual({ type: 'message', coin: true, shard: undefined, audio: undefined, picture: false })
    // A message that is no coin: its picture (#1156), on its row and in its slot.
    expect(heldThumbProps({ type: 'message' } as never)).toEqual({ type: 'message', coin: false, shard: undefined, audio: undefined, picture: true })
  })

  it('a sound: the waveform its ITEMS row draws', () => {
    const html = face({ kind: 'item', id: sound.id, name: sound.name })
    expect(artBox(html)).toBe('<span class="terrain-slot__art" data-art="item">')
    expect(html).toMatch(/class="[^"]*bars/)
    expect(html).not.toContain('terrain-slot__icon')
  })

  it('a message: the world\'s sealed letter, the small picture (the letter alone) though drawn at 64px (#1156); a coin message the coin', () => {
    const html = face({ kind: 'item', id: letter.id, name: letter.name })
    expect(artBox(html)).toBe('<span class="terrain-slot__art" data-art="item">')
    expect(html).toContain('messageface')
    expect(html).toContain(`src="${MESSAGE_PICTURE_SMALL}"`)
    expect(html).not.toContain(`src="${MESSAGE_PICTURE}"`)
    // Gone from ITEMS (or not lent yet): still the letter, never the line icon.
    useSlotArt.setState({}, true)
    expect(face({ kind: 'item', id: letter.id, name: letter.name })).toContain(`src="${MESSAGE_PICTURE_SMALL}"`)
    useSlotArt.setState(lent, true)
    const coin = face({ kind: 'item', id: coinNote.id, name: 'cashu' })
    expect(coin).not.toContain('messageface')
    expect(coin).toContain('itemthumb__icon--cashu')
  })

  it('a blueprint: its model drawn on a canvas, as its BLUEPRINTS row', () => {
    const html = face({ kind: 'blueprint', id: card.rowKey, name: 'Little Gate' })
    expect(artBox(html)).toBe('<span class="terrain-slot__art" data-art="blueprint">')
    expect(html).toContain('<canvas')
    expect(html).toContain('bp-model')
    expect(html).not.toContain('terrain-slot__icon')
  })

  it('a seed, an item or a blueprint no longer kept, a shard not in the workshop: the kind\'s icon, in the same art box', () => {
    for (const e of [
      { kind: 'seed', id: 'Fern' },
      { kind: 'item', id: 'gone', name: 'Gone' },
      { kind: 'blueprint', id: 'x/gone', name: 'Gone' },
      { kind: 'shard', id: 'gone', name: 'Gone' },
    ] as HeldEntry[]) {
      const html = face(e)
      expect(artBox(html)).toBe(`<span class="terrain-slot__art" data-art="${e.kind}">`)
      expect(html).toContain('terrain-slot__icon')
    }
  })

  it('before ITEMS or BLUEPRINTS has lent its picture: the icon; once lent, the lent picture is asked with the id, the size and the icon to fall back on', () => {
    useSlotArt.setState({}, true)
    expect(face({ kind: 'item', id: key.id, name: key.name })).toContain('terrain-slot__icon')
    expect(face({ kind: 'blueprint', id: card.rowKey, name: 'Little Gate' })).toContain('terrain-slot__icon')
    const asked: Array<{ id: string; size: number; icon: boolean }> = []
    const stub: SlotArt = ({ id, size, fallback }) => { asked.push({ id, size, icon: !!fallback }); return createElement('i', { 'data-stub': id }) }
    useSlotArt.setState({ item: stub, blueprint: stub })
    expect(face({ kind: 'item', id: 'k9', name: 'K' }, 40)).toContain('data-stub="k9"')
    expect(face({ kind: 'blueprint', id: 'b9', name: 'B' })).toContain('data-stub="b9"')
    expect(asked).toEqual([{ id: 'k9', size: 40, icon: true }, { id: 'b9', size: SLOT_ART_PX, icon: true }])
  })
})

describe('a shard\'s picture fitted by its longest side (terrain/slotFit.ts; review of #1157)', () => {
  it('a tall thin shape is scaled until its height spans the box, and moved so it is centred', () => {
    // The lantern: 56 wide, 100 tall, from (52, 30), in a 160px picture.
    const f = fitOf(160, 160, 52, 30, 108, 130)!
    expect(f.scale).toBeCloseTo(0.96 / (100 / 160), 5)
    expect(f.x).toBeCloseTo(0, 5)
    expect(f.y).toBeCloseTo(((80 - 80) / 160) * 100, 5)
    const off = fitOf(160, 160, 0, 0, 40, 80)!
    expect(off.x).toBeCloseTo(((80 - 20) / 160) * 100, 5)
    expect(off.y).toBeCloseTo(((80 - 40) / 160) * 100, 5)
  })
  it('never shrinks a shape that fills its picture already, never blows a speck past 3x; nothing opaque, no fit', () => {
    expect(fitOf(160, 160, 0, 0, 160, 160)!.scale).toBe(1)
    expect(fitOf(160, 160, 79, 79, 81, 81)!.scale).toBe(3)
    expect(fitOf(160, 160, 160, 160, 0, 0)).toBeNull()
    expect(fitStyle(null)).toBeUndefined()
    expect(fitStyle({ scale: 1.5, x: 2, y: -3 })).toEqual({ '--fit': 1.5, '--fit-x': '2%', '--fit-y': '-3%' })
  })
})
