/**
 * useOpenCeremony.ts: the OPEN ceremonies playing now, by identity and chest
 * (lib/ceremony.ts has the timeline; arkinox, 2026-10-30).
 *
 * OPEN starts one when it opened a chest this identity had not opened by
 * hand before, and the chest stands in the world to be seen: the card it
 * was opened from closes (and any list it was in), and the chest plays its
 * ceremony where it stands (scene/ChestCeremony). Nothing here moves the
 * camera, takes anything, or opens anything: TAKE stays in the card, which
 * a tap on the chest opens again.
 *
 * A ceremony ends by itself once its timeline has run; the chest is then
 * simply open, which is what a reload shows too (store/useOpenedChests).
 */

import { create } from 'zustand'
import { VANISH_MS, afterClose, afterOpen, afterReopen, calmVanish, ceremonyLength, type CeremonyKind } from '../lib/ceremony'
import { ceremonyFeedback, closeFeedback } from '../lib/ceremonySound'
import { openedKey } from './useOpenedChests'
import { useLootView } from './useLootView'
import { useShards } from './useShards'
import { useCyberspace } from './useCyberspace'

/** One ceremony playing: what plays, from when (performance.now() at the decrypt's return), and whether on the calm path. */
export interface Playing {
  kind: CeremonyKind
  at: number
  calm: boolean
  /** A door closing (CLOSE): its open look fading back into the closed one (scene/DoorCeremony DoorCloses). */
  closing?: true
}

interface OpenCeremonyState {
  /** By openedKey(identity, chest id). */
  playing: Record<string, Playing>
  begin: (me: string, chestId: string, kind: CeremonyKind, calm: boolean, at?: number, closing?: true) => void
  end: (key: string) => void
}

export const useOpenCeremony = create<OpenCeremonyState>((set, get) => ({
  playing: {},
  begin: (me, chestId, kind, calm, at = performance.now(), closing) => {
    const key = openedKey(me, chestId)
    set({ playing: { ...get().playing, [key]: { kind, at, calm, ...(closing ? { closing } : {}) } } })
    setTimeout(() => { if (get().playing[key]?.at === at) get().end(key) }, ceremonyLength(kind, calm) + 50)
  },
  end: (key) => {
    if (!get().playing[key]) return
    const playing = { ...get().playing }
    delete playing[key]
    set({ playing })
  },
}))

/** Which chests the world draws as their look right now (scene/ChestLooks keeps it). */
const drawnNow = new Set<string>()
/** Moves whenever that set changes; who waits for a chest to be drawn listens (the tour's finish card). */
let drawnVersion = 0
const drawnListeners = new Set<() => void>()

/** ChestLooks says which chests it draws. Listeners hear only a change: ChestLooks says it again at every WALK step. */
export function setDrawnLooks(ids: Iterable<string>): void {
  const next = new Set(ids)
  if (next.size === drawnNow.size && [...next].every((id) => drawnNow.has(id))) return
  drawnNow.clear()
  for (const id of next) drawnNow.add(id)
  drawnVersion++
  for (const l of drawnListeners) l()
}

/** Hear every change in which chests are drawn (useSyncExternalStore with drawnLooksVersion). */
export function onDrawnLooks(listener: () => void): () => void {
  drawnListeners.add(listener)
  return () => { drawnListeners.delete(listener) }
}

/** The drawn set's version: moves with every change. */
export function drawnLooksVersion(): number {
  return drawnVersion
}

/** Whether the world draws this chest as its look now. */
export function lookDrawn(chestId: string): boolean {
  return drawnNow.has(chestId)
}

/** Close every card and list a chest can be opened from, so the world is seen. */
export function yieldToWorld(): void {
  const shards = useShards.getState()
  if (shards.selectedSecret !== null) shards.selectSecret(null)
  if (shards.nearbyOpen) shards.setNearbyOpen(false)
  if (useLootView.getState().selected) useLootView.getState().select(null)
}

/**
 * After OPEN opened a chest: the card yields and the ceremony plays when
 * this is the first time and the chest is drawn, and the sound and the buzz
 * are offered (each gated), the chime as the loot lands (`landMs`) only
 * when the loot is seen rising. Returns what it did, for the caller and tests.
 */
export function celebrateOpen(o: { me: string; chestId: string; kind: CeremonyKind; first: boolean; calm: boolean; landMs?: number }): ReturnType<typeof afterOpen> {
  const plan = afterOpen(o.first, lookDrawn(o.chestId))
  if (plan.yieldCards) yieldToWorld()
  if (plan.ceremony) useOpenCeremony.getState().begin(o.me, o.chestId, o.kind, o.calm)
  if (plan.feedback) ceremonyFeedback(o.kind, Date.now(), plan.ceremony ? o.landMs : undefined)
  return plan
}

/**
 * OPEN on a door closed with CLOSE (arkinox, 2026-11-01: a SHORT reveal): the card
 * yields when the door is drawn, and the door plays the short crossfade from shut
 * to open (lib/ceremony.ts afterReopen), the calm path's, shorter than the first
 * OPEN's slab decoding away. No sound, no loot, no reveal of the room.
 */
export function celebrateReopen(o: { me: string; chestId: string }): ReturnType<typeof afterReopen> {
  const plan = afterReopen(lookDrawn(o.chestId))
  if (plan.yieldCards) yieldToWorld()
  if (plan.ceremony) useOpenCeremony.getState().begin(o.me, o.chestId, 'door', true)
  return plan
}

/**
 * CLOSE on an opened door: the card yields when the door is drawn, so the door is
 * seen closing, and its open look fades back into the closed one, as briefly. A soft
 * lock tick and the door's short buzz are offered, each through the gate every
 * opening shares (arkinox, 2026-11-09; lib/ceremonySound closeFeedback).
 */
export function celebrateClose(o: { me: string; chestId: string }): ReturnType<typeof afterClose> {
  const plan = afterClose(lookDrawn(o.chestId))
  if (plan.yieldCards) yieldToWorld()
  if (plan.ceremony) useOpenCeremony.getState().begin(o.me, o.chestId, 'door', true, performance.now(), true)
  if (plan.feedback) closeFeedback()
  return plan
}

/** One item going out of the world after TAKE: from when, and whether on the calm path. */
export interface Vanishing {
  at: number
  calm: boolean
}

interface TakeVanishState {
  /** By openedKey(identity, item id). Never kept: a reload draws a held item as its box at once. */
  playing: Record<string, Vanishing>
  begin: (me: string, id: string, calm: boolean, at?: number) => void
}

export const useTakeVanish = create<TakeVanishState>((set, get) => ({
  playing: {},
  begin: (me, id, calm, at = performance.now()) => {
    const key = openedKey(me, id)
    set({ playing: { ...get().playing, [key]: { at, calm } } })
    setTimeout(() => {
      if (get().playing[key]?.at !== at) return
      const playing = { ...get().playing }
      delete playing[key]
      set({ playing })
    }, (calm ? calmVanish() : VANISH_MS) + 50)
  },
}))

/**
 * TAKE on an item where it stands (arkinox, 2026-11-01): held, the list or the
 * card it was tapped in closes, and the item fades out where it stands
 * (scene/ItemVanish). A bag record stays open: it may be far from the item.
 */
export function takeAndVanish(id: string, calm: boolean): void {
  const shards = useShards.getState()
  if (shards.takeFound([id]).length === 0) return
  useTakeVanish.getState().begin(useCyberspace.getState().identity.pubkey, id, calm)
  if (shards.selectedSecret !== null) shards.selectSecret(null)
  if (shards.nearbyOpen) shards.setNearbyOpen(false)
}
