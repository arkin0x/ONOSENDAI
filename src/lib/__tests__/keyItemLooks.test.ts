/**
 * keyItemLooks.test.ts: a key item may carry its own model in a `look` tag,
 * inline or sealed, as a chest does (DECK-0004 §2.5), and items that name a
 * `model` keep reading as they always did.
 *
 * - Read: the first `look` tag of exactly two elements counts, and then the
 *   `model` is never read, not even when the look fails or its sealed look
 *   cannot be had (no fallback). A three-element `look` tag never counts.
 * - Written: a look or a model, never both; motions ride with either.
 * - Inline vs sealed: a look a tag carries stays inline; a larger one goes as
 *   its own hidden object sealed with the bag's key, and the tag names it.
 *   Nothing sent is ever in the clear: every object sent is encrypted, and the
 *   model's payload is in no event as plain text.
 * - Sealed again when the bag's key changes; a sealed look from a bag whose
 *   key is not known is refused, never carried where it would never open.
 * - Into a chest a sealed look is opened and carried inline.
 *
 * Synthetic models only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { toPayload, type ShardModel } from 'sno-core/shards'
import { keyInnerTemplate, keyItemOf, type KeyItem } from '../hidden'
import { forgeKey } from '../chests'
import { itemLookOf, wearOf, wornTags, isLookWear } from '../itemModel'
import { forgetSealedLooks, MAX_LOOK_BYTES, setSealedLookFetch } from '../looks'
import { inlineKeyLook, KEY_LOOK_CHEST_SIZE, KEY_LOOK_NO_KEY, sealKeyLook, sealedLookAddresses, type SealLooksIo } from '../sealedLooks'
import { lookModel } from '../../hooks/useItemModel'
import { heldWear } from '../inventory'
import { bytesToHex, type EventTemplate, type NostrEvent } from '../events'

const sk = generateSecretKey()
const PK = getPublicKey(sk)
const sign = async (t: EventTemplate): Promise<NostrEvent> => finalizeEvent(t, sk) as NostrEvent
const bagKey = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32))
let counter = 0
const newD = (): string => (++counter).toString(16).padStart(32, '0')
const AT = { x: 1n, y: 2n, z: 3n }
const MODEL = { address: `33331:${'cd'.repeat(32)}:lantern`, relay: 'wss://relay.test' }

/** A model whose payload is about `kb` kilobytes: points along a line, one face. */
function sized(name: string, kb: number): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const base = JSON.stringify(toPayload({ id: name, name, unit: 0, extent: 8, mode: 'solid', up: false, spin: 0, updatedAt: 0, vertices: [], faces: [] })).length
  let n = 0
  while (base + n * 14 < kb * 1024) n++
  for (let i = 0; i < n; i++) vertices.push({ p: [(i % 60) - 30, Math.floor(i / 60) % 60, Math.floor(i / 3600)], c: [1, 0.5, 0] })
  return { id: name, name, unit: 0, extent: 64, mode: 'solid', up: false, spin: 0, updatedAt: 0, vertices, faces: [[0, 1, 2]] }
}
const payloadOf = (m: ShardModel): string => JSON.stringify(toPayload(m))
const bytes = (s: string): number => new TextEncoder().encode(s).length
const PLATE = payloadOf({ id: 'plate', name: 'Plate', unit: 0, extent: 1, mode: 'solid', up: false, spin: 0, updatedAt: 0, vertices: [{ p: [0, 0, 0], c: [0.5, 0.5, 0.5] }, { p: [1, 0, 0], c: [0.5, 0.5, 0.5] }, { p: [1, 1, 0], c: [0.5, 0.5, 0.5] }, { p: [0, 1, 0], c: [0.5, 0.5, 0.5] }], faces: [[0, 1, 2], [0, 2, 3]] })

function io(key: Uint8Array, extra: Partial<SealLooksIo> = {}): SealLooksIo & { sent: NostrEvent[] } {
  const sent: NostrEvent[] = []
  return { key, owner: PK, createdAt: 1_700_000_000, newD, sign, send: async (o) => { sent.push(o); return 'wss://relay.test' }, sent, ...extra }
}

/** A relay of signed events by address, as lib/references.ts would answer. */
function relayOf(events: NostrEvent[]): (ref: string[]) => Promise<NostrEvent | null> {
  return async (ref) => events.find((e) => `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1]}` === ref[1]) ?? null
}
const opener = (events: NostrEvent[]) => async (address: string, keyHex: string) => (await import('../sealedLooks')).openSealedLookPayload(address, keyHex, relayOf(events))

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => { forgetSealedLooks() })
afterEach(() => { setSealedLookFetch(null); forgetSealedLooks() })

describe('reading an item\'s look', () => {
  it('a counted look is read and the model is ignored; a three-element look never counts on an item', () => {
    const key = forgeKey('Lantern key')
    const both = { kind: 3340, content: '', tags: [...keyInnerTemplate(key, AT, 0, 1).tags, ['model', MODEL.address], ['look', PLATE]] }
    const read = keyItemOf(both)!
    expect(read.look).toBe(PLATE)
    expect(read.model).toBeUndefined()
    const opened = { kind: 3340, content: '', tags: [...keyInnerTemplate(key, AT, 0, 1).tags, ['look', PLATE, 'open'], ['model', MODEL.address]] }
    const byModel = keyItemOf(opened)!
    expect(byModel.look).toBeUndefined()
    expect(byModel.model).toEqual({ address: MODEL.address })
    expect(itemLookOf([['look', 'x', 'open'], ['look', 'y'], ['look', 'z']])).toBe('y')
  })

  it('an item with only a model reads as it always did, motions and all', () => {
    const key: KeyItem = { ...forgeKey('Old key'), model: MODEL, animation: ['bob'] }
    const read = keyItemOf(keyInnerTemplate(key, AT, 0, 1))!
    expect(read.model).toEqual(MODEL)
    expect(read.look).toBeUndefined()
    expect(read.animation).toEqual(['bob'])
    expect(wearOf(read, PK)).toEqual(MODEL)
  })

  it('no fallback: a look whose payload fails draws nothing, and the model beside it is not read', () => {
    const key = forgeKey('Broken key')
    const ev = { kind: 3340, content: '', tags: [...keyInnerTemplate(key, AT, 0, 1).tags, ['look', '{not json'], ['model', MODEL.address]] }
    const read = keyItemOf(ev)!
    const wear = wearOf(read, PK, bytesToHex(bagKey()))!
    expect(isLookWear(wear)).toBe(true)
    expect(lookModel(wear as Parameters<typeof lookModel>[0])).toBeNull()
  })

  it('motions ride with a look, and are read with it', () => {
    const key: KeyItem = { ...forgeKey('Spinner'), look: PLATE, animation: ['spin-y', 'bob'] }
    const read = keyItemOf(keyInnerTemplate(key, AT, 0, 1))!
    expect(read.animation).toEqual(['bob', 'spin-y'])
  })
})

describe('writing an item\'s look', () => {
  it('a look or a model, never both', () => {
    const key: KeyItem = { ...forgeKey('Both'), model: MODEL, look: PLATE, animation: ['bob'] }
    const tags = keyInnerTemplate(key, AT, 0, 1).tags
    expect(tags.filter((t) => t[0] === 'look')).toEqual([['look', PLATE]])
    expect(tags.some((t) => t[0] === 'model')).toBe(false)
    expect(tags.filter((t) => t[0] === 'animate')).toEqual([['animate', 'bob']])
    expect(wornTags({ model: MODEL })).toEqual([['model', MODEL.address, MODEL.relay]])
  })
})

describe('inline and sealed', () => {
  it('a look a tag carries stays inline, drawn from the tag', async () => {
    const key = bagKey()
    const t = keyInnerTemplate({ ...forgeKey('Inline'), look: PLATE }, AT, 0, 1)
    const out = io(key)
    const sealed = await sealKeyLook(t, out)
    expect(sealed.template).toBe(t)
    expect(out.sent).toEqual([])
    const shard = lookModel({ look: PLATE, author: PK })
    expect(shard?.vertices).toHaveLength(4)
  })

  it('a larger look goes as its own hidden object sealed with the bag key: nothing sent is in the clear', async () => {
    const key = bagKey()
    const big = payloadOf(sized('Datashard', 40))
    expect(bytes(big)).toBeGreaterThan(MAX_LOOK_BYTES)
    const t = keyInnerTemplate({ ...forgeKey('Sealed'), look: big }, AT, 0, 1)
    const out = io(key)
    const sealed = await sealKeyLook(t, out)
    expect(sealed.objects).toHaveLength(1)
    expect(out.sent).toEqual(sealed.objects)
    // Every object that goes out is encrypted to the bag's key, and the model is in none of them as plain text.
    for (const o of out.sent) {
      expect(o.tags.find((x) => x[0] === 'encrypted')?.[3]).toBe('cyberspace:region')
      expect(JSON.stringify(o)).not.toContain('Datashard')
    }
    // The key names it from a small wrapper, under the key's signer; only the counted tag changed.
    const tag = sealed.template.tags.find((x) => x[0] === 'look')!
    expect(bytes(tag[1])).toBeLessThan(400)
    expect(sealedLookAddresses([tag], PK)).toHaveLength(1)
    expect(sealed.template.tags.filter((x) => x[0] !== 'look')).toEqual(t.tags.filter((x) => x[0] !== 'look'))
    // Read back: drawn once fetched and opened with the bag's key; with no key, never fetched as a public object.
    const signed = finalizeEvent(sealed.template, sk) as NostrEvent
    const read = keyItemOf(signed)!
    let asked = 0
    setSealedLookFetch(async (ref) => { asked++; return relayOf(sealed.objects)(ref) })
    expect(lookModel({ look: read.look!, author: PK })).toBeNull()
    expect(asked).toBe(0)
    const wear = { look: read.look!, author: PK, keyHex: bytesToHex(key) }
    expect(lookModel(wear)).toBeNull()
    await settle()
    expect(lookModel(wear)?.vertices.length).toBe(sized('Datashard', 40).vertices.length)
    // Another bag's key opens nothing, and another signer's sealed look is not honoured.
    expect(lookModel({ ...wear, keyHex: bytesToHex(bagKey()) })).toBeNull()
    await settle()
    expect(lookModel({ ...wear, keyHex: bytesToHex(bagKey()) })).toBeNull()
  })

  it('no fallback to the model when its sealed look cannot be fetched', async () => {
    const key = bagKey()
    const t = keyInnerTemplate({ ...forgeKey('Lost'), look: payloadOf(sized('Lost', 40)) }, AT, 0, 1)
    const sealed = await sealKeyLook(t, io(key))
    const ev = finalizeEvent({ ...sealed.template, tags: [...sealed.template.tags, ['model', MODEL.address]] }, sk) as NostrEvent
    const read = keyItemOf(ev)!
    expect(read.model).toBeUndefined()
    setSealedLookFetch(async () => null)
    const wear = wearOf(read, PK, bytesToHex(key))!
    expect(isLookWear(wear)).toBe(true)
    lookModel(wear as Parameters<typeof lookModel>[0])
    await settle()
    expect(lookModel(wear as Parameters<typeof lookModel>[0])).toBeNull()
  })
})

describe('sealed again when the key changes', () => {
  async function sealedUnder(key: Uint8Array): Promise<{ template: EventTemplate; objects: NostrEvent[] }> {
    const s = await sealKeyLook(keyInnerTemplate({ ...forgeKey('Mover'), look: payloadOf(sized('Mover', 40)) }, AT, 0, 1), io(key))
    return { template: s.template, objects: s.objects }
  }

  it('moved into a bag with another key, it is opened and sealed again under the new key at a fresh address', async () => {
    const from = bagKey()
    const to = bagKey()
    const was = await sealedUnder(from)
    const out = io(to, { fromKeyHex: bytesToHex(from), open: opener(was.objects) })
    const next = await sealKeyLook(was.template, out)
    expect(next.objects).toHaveLength(1)
    const [oldAddress] = sealedLookAddresses(was.template.tags, PK)
    const [newAddress] = sealedLookAddresses(next.template.tags, PK)
    expect(newAddress).not.toBe(oldAddress)
    expect(next.dropped).toEqual([oldAddress])
    setSealedLookFetch(relayOf(next.objects))
    const wear = { look: next.template.tags.find((t) => t[0] === 'look')![1], author: PK, keyHex: bytesToHex(to) }
    lookModel(wear)
    await settle()
    expect(lookModel(wear)?.name).toBe('Mover')
  })

  it('in a bag with the same key it stays as it is', async () => {
    const key = bagKey()
    const was = await sealedUnder(key)
    const out = io(key, { fromKeyHex: bytesToHex(key), open: opener(was.objects) })
    const next = await sealKeyLook(was.template, out)
    expect(next.template).toBe(was.template)
    expect(out.sent).toEqual([])
  })

  it('from a bag whose key this device does not know, it is refused in words', async () => {
    const was = await sealedUnder(bagKey())
    await expect(sealKeyLook(was.template, io(bagKey(), { unknownSource: true }))).rejects.toThrow(KEY_LOOK_NO_KEY)
  })
})

describe('into a chest', () => {
  it('a sealed look is opened with its bag\'s key and carried inline; one too large for a tag is refused', async () => {
    const key = bagKey()
    const small = payloadOf(sized('Small', 10))
    // Sealed as if it were large (a chest near its cap seals every look), then carried back inline into a chest.
    const s = await sealKeyLook(keyInnerTemplate({ ...forgeKey('Small'), look: small }, AT, 0, 1), io(key, { sealAll: true }))
    expect(s.objects).toHaveLength(1)
    const inline = await inlineKeyLook(s.template, PK, bytesToHex(key), opener(s.objects))
    expect(inline.tags.find((t) => t[0] === 'look')).toEqual(['look', small])
    await expect(inlineKeyLook(s.template, PK, undefined, opener(s.objects))).rejects.toThrow(KEY_LOOK_NO_KEY)
    const big = await sealKeyLook(keyInnerTemplate({ ...forgeKey('Big'), look: payloadOf(sized('Big', 40)) }, AT, 0, 1), io(key))
    await expect(inlineKeyLook(big.template, PK, bytesToHex(key), opener(big.objects))).rejects.toThrow(KEY_LOOK_CHEST_SIZE)
  })
})

describe('a held key', () => {
  it('is drawn with the key of the bag it was read in, under its signer only when that is a fact', () => {
    const key: KeyItem = { ...forgeKey('Held'), look: PLATE }
    const event = finalizeEvent(keyInnerTemplate(key, AT, 0, 1), sk) as NostrEvent
    const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 3, keyHex: 'ab'.repeat(32) }
    expect(heldWear({ key, event, verified: true, place })).toEqual({ look: PLATE, author: PK, keyHex: 'ab'.repeat(32) })
    expect(heldWear({ key, event, verified: false, place })).toEqual({ look: PLATE, author: null, keyHex: 'ab'.repeat(32) })
    expect(heldWear({ key: { ...forgeKey('Old'), model: MODEL } })).toEqual(MODEL)
  })
})
