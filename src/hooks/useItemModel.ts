/**
 * useItemModel.ts: the SNO an item wears, fetched once for the whole app
 * (lib/itemModel.ts says what the tag is).
 *
 * The object comes through lib/parts.ts fetchRef, the one cache every placed
 * object is fetched through, so an item wearing a column the world already
 * drew asks no relay again. Parsed once per address and measured once
 * (extentOf), so ten items wearing one model share one ShardModel and one
 * extent, and a frame never measures anything.
 *
 * Until it arrives, and when it cannot (no relay has it, it is sealed, it
 * does not parse), the item is drawn as the note's cube, as it always was.
 * A miss is not remembered: the next item to mount asks again, as fetchRef
 * does, since a relay that was slow a moment ago may answer now.
 *
 * An item that carries its own object in a `look` tag (DECK-0004 §2.5) is
 * read as a chest's look is read (lib/looks.ts lookTagsOf): its table under
 * the item's signer, and a sealed look fetched and opened with its bag's key,
 * drawn again when it lands (sealedLooksVersion). It is then measured and
 * drawn exactly as a fetched model: same shard, same extent, same box. A look
 * that fails, or a sealed look that cannot be had, is the cube, never the
 * item's `model` (the reader never asks for one beside a look).
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { flatten, fromPayload, type ShardModel } from 'sno-core/shards'
import { parseAddress, placedBounds, resolveParts, type Placed } from 'sno-core/parts'
import { keepOwnTable } from '../lib/carried'
import { fetchOwnFirst, fetchRef } from '../lib/parts'
import { extentOf, isLookWear, ITEM_LOOK_TAG, type ItemLookRef, type ItemModelRef, type ItemWear, type ModelExtent } from '../lib/itemModel'
import { lookTagsOf, onSealedLooks, sealedLookAddress, sealedLooksVersion } from '../lib/looks'

/** A model, ready to draw: the shard and how far it reaches about its centre. */
export interface LoadedModel {
  shard: ShardModel
  extent: ModelExtent
}

/** How long an object that places others waits for its parts before it is measured without them. */
const PARTS_WAIT_MS = 8000

const loading = new Map<string, Promise<LoadedModel | null>>()
const loaded = new Map<string, LoadedModel>()

/**
 * How far a model reaches about its centre with the objects it places: its
 * own points, and its parts as fetched (waiting PARTS_WAIT_MS at most for
 * them). A one-part wrapper (an object placed from the feed) has no points
 * of its own, so it is measured by its part alone. Null when nothing is
 * there at all. Also measures the objects that float out of a chest
 * (scene/ChestLoot). `own`: a shard of yours from your workshop, its pieces
 * read from there first (lib/parts.ts fetchOwnFirst), as the hand draws it.
 */
export async function measureModel(shard: ShardModel, own = false): Promise<ModelExtent | null> {
  let placed: Placed[] = []
  if (shard.refs?.length && shard.parts?.length) {
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), PARTS_WAIT_MS))
    placed = (await Promise.race([resolveParts(shard, own ? fetchOwnFirst : fetchRef).catch(() => null), timeout])) ?? []
  }
  const parts = shard.parts?.length ? placedBounds({ ...shard, vertices: [] }, placed) : null
  return extentOf(flatten(shard).positions, parts)
}

/** The model at `address` from its payload (parsed JSON), measured, or null when it is not one. */
export async function modelFromPayload(address: string, payload: unknown): Promise<LoadedModel | null> {
  const read = payload == null ? null : fromPayload(payload, address)
  // What it carries counts only under the pubkey its address names (DECK-0003 §1.10).
  const shard = read && keepOwnTable(read, parseAddress(address)?.pubkey)
  if (!shard) return null
  const extent = await measureModel(shard)
  return extent ? { shard, extent } : null
}

/** Fetch and measure a model, once per address while it is wanted. */
export function loadItemModel(ref: ItemModelRef): Promise<LoadedModel | null> {
  const held = loading.get(ref.address)
  if (held) return held
  const got = fetchRef(ref.relay ? ['a', ref.address, ref.relay] : ['a', ref.address]).then((p) => modelFromPayload(ref.address, p)).catch(() => null)
  loading.set(ref.address, got)
  void got.then((m) => {
    if (m) loaded.set(ref.address, m)
    else if (loading.get(ref.address) === got) loading.delete(ref.address)
  })
  return got
}

/** A model already in hand, without waiting. */
export function loadedItemModel(address: string): LoadedModel | null {
  return loaded.get(address) ?? null
}

/** Drop a model, so the next draw fetches it again: for tests, and after its author publishes a new version. */
export function forgetItemModel(address: string): void {
  loading.delete(address)
  loaded.delete(address)
}

/** A look's model measured, once per model: each read of one look is the same object (lib/looks.ts ownedLook). */
const lookMeasured = new WeakMap<ShardModel, Promise<LoadedModel | null>>()
const lookLoaded = new WeakMap<ShardModel, LoadedModel>()

/**
 * The model a look reads as now, or null: it fails, its sealed look is still
 * on its way or cannot be had, or it is sealed and there is no key to open
 * it (a wrapper naming a hidden object is never fetched as a public one).
 */
export function lookModel(ref: ItemLookRef): ShardModel | null {
  const shard = lookTagsOf([[ITEM_LOOK_TAG, ref.look]], ref.author, ref.keyHex).closed
  if (!shard || (!ref.keyHex && sealedLookAddress(shard, ref.author))) return null
  return shard
}

/** Measure a look's model as a fetched model is measured, once. */
export function loadLookModel(shard: ShardModel): Promise<LoadedModel | null> {
  let held = lookMeasured.get(shard)
  if (!held) {
    held = measureModel(shard).then((extent) => {
      const m = extent ? { shard, extent } : null
      if (m) lookLoaded.set(shard, m)
      return m
    }).catch(() => null)
    lookMeasured.set(shard, held)
  }
  return held
}

/**
 * The model an item wears, or null while it loads, when it failed, and when
 * the item wears none: in every one of those the caller draws the cube. What
 * it wears is a model by address, or a look it carries (lib/itemModel.ts
 * wearOf), never the one in place of the other.
 */
export function useItemModel(ref: ItemWear | undefined | null): LoadedModel | null {
  const look = ref && isLookWear(ref) ? ref : null
  const byLook = useLookModel(look)
  const byAddress = useAddressModel(look ? null : (ref as ItemModelRef | null | undefined))
  return look ? byLook : byAddress
}

/** A look's model, measured: drawn again whenever a sealed look lands. */
function useLookModel(ref: ItemLookRef | null): LoadedModel | null {
  const version = useSyncExternalStore(onSealedLooks, sealedLooksVersion, sealedLooksVersion)
  const look = ref?.look ?? null
  const author = ref?.author ?? null
  const keyHex = ref?.keyHex
  const [shard, setShard] = useState<ShardModel | null>(null)
  useEffect(() => {
    setShard(look === null ? null : lookModel({ look, author, ...(keyHex ? { keyHex } : {}) }))
  }, [look, author, keyHex, version])
  const [model, setModel] = useState<LoadedModel | null>(null)
  useEffect(() => {
    if (!shard) { setModel(null); return }
    const now = lookLoaded.get(shard)
    if (now) { setModel(now); return }
    setModel(null)
    let live = true
    void loadLookModel(shard).then((m) => { if (live) setModel(m) })
    return () => { live = false }
  }, [shard])
  return model
}

/** A model by address, fetched once for the whole app. */
function useAddressModel(ref: ItemModelRef | undefined | null): LoadedModel | null {
  const address = ref?.address ?? null
  const relay = ref?.relay
  const [model, setModel] = useState<LoadedModel | null>(() => (address ? loadedItemModel(address) : null))
  useEffect(() => {
    if (!address) { setModel(null); return }
    const now = loadedItemModel(address)
    if (now) { setModel(now); return }
    setModel(null)
    let live = true
    void loadItemModel({ address, ...(relay ? { relay } : {}) }).then((m) => { if (live) setModel(m) })
    return () => { live = false }
  }, [address, relay])
  return model
}
