/**
 * onSite.ts: whether you are where a thing is, which taking it, or opening a
 * chest or a door, asks for (owner, 2026-12-21: "To take or open a chest or
 * door you must be inside the same h12"). The app's own rule: the protocol
 * lets anyone holding the key open from anywhere.
 *
 * Inside: the aligned box of 2^12 gibsons a side holding the thing holds you
 * too, in the same plane. You are where your chain stands (useCyberspace
 * chainStand), never the camera, VIEW's cursor, history or who you spectate.
 *
 * Asked where each act happens, not where it is tapped, so every way there is
 * asked: useShards takeFound, useInventory take, useBlueprints addFound,
 * hud/ItemRows openChestHere, and rooms openDoorNow and reopenClosedDoor. The
 * buttons ask the same question (useReach) to show whether they will answer.
 *
 * | Thing | Where it is |
 * |---|---|
 * | yours: a chest or a door you signed and all it holds, or a thing you placed | wherever you are: your own work never asks for a trip |
 * | a chest in your ITEMS, and all it holds | with you |
 * | out of a chest, or a chest in one | where the outermost chest stands: a chest's contents are taken, not placed (DECK-0004 §3.4), whatever `C` they carry |
 * | anything else in the world | where it stands |
 *
 * The same signed item loose in the world and in a chest opened here is in
 * both places: either will do.
 *
 * Not asked: reading, what this identity opened before (it stays open), and a
 * game's own key and gate, which ask for your place in the game (store/useGame.ts).
 *
 * Nothing but your own answers while your chain is on its way, from this device
 * or, with none saved here, from the relays; only when that failed is there no
 * telling, and nothing refused.
 */

import { useSyncExternalStore } from 'react'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { inRoom, roomOf } from '../lib/doors'
import { chainRead, chainStand, onChainRead, useCyberspace } from './useCyberspace'
import { useInventory } from './useInventory'
import { openedKey, useOpenedChests } from './useOpenedChests'
import { useShards } from './useShards'

/** The region you share with a thing you take or open: an aligned box of 4,096 gibsons a side. */
export const ON_SITE_HEIGHT = 12

/** A place, its coordinates as bigints or as a kept place writes them, and who hid what is there, when known. */
export interface Place { at: { x: bigint | string; y: bigint | string; z: bigint | string }; plane: Plane; author?: string }

/** What a taking comes from: a find's or a deployment's id, or a chest's for what is inside it, and the place its row names, used when the id is not at hand. */
export interface TakenFrom { id: string; place: Place | null }

/** Whether a thing answers from where you are; `reading` until there is a telling where that is. */
export type Reach = 'here' | 'away' | 'reading'

/** Whether two places are in one h12: the same aligned box, in the same plane. */
export function sameH12(a: { at: Position; plane: Plane }, b: Place): boolean {
  return a.plane === b.plane && inRoom(a.at, ON_SITE_HEIGHT, { x: BigInt(b.at.x), y: BigInt(b.at.y), z: BigInt(b.at.z) })
}

/** Where a thing answers from: `anywhere` for one of yours or one with you, else each place it is at. */
function placesOf(id: string, place: Place | null): Place[] | 'anywhere' {
  const { discovered, mine } = useShards.getState()
  const { items } = useInventory.getState()
  const { opened } = useOpenedChests.getState()
  const me = useCyberspace.getState().identity.pubkey
  // Every deployment in `mine` is this identity's own.
  const own = new Set(mine.map((d) => d.eventId))
  const places: Place[] = []
  const seen = new Set<string>()
  /** Whether this, or a chest it is in, is yours or with you; the places it is at join `places`. */
  const anywhere = (at: string): boolean => {
    if (seen.has(at)) return false
    seen.add(at)
    if (own.has(at)) return true
    const held = items[at]
    if (held && held.type === 'chest' && !held.cleared) return true
    const h = discovered[at]
    // One you signed, a claim aside (Hidden `claim`): a chest wherever it is, anything else when it is loose.
    const signed = !!h && !h.claim && h.inner?.pubkey === me
    if (h && signed && h.type === 'chest') return true
    if (h && !h.chestId) {
      if (signed || h.author === me) return true
      places.push(h)
    }
    // A chest in ITEMS that has no place files nothing in the world: only its opened contents say what is in it.
    const holders = Object.entries(opened).filter(([k, list]) => k.startsWith(openedKey(me, '')) && list.some((e) => e.id === at)).map(([k]) => k.slice(openedKey(me, '').length))
    if (h?.chestId) holders.push(h.chestId)
    if (!h && holders.length === 0 && place) {
      if (place.author === me) return true
      places.push(place)
    }
    return holders.some(anywhere)
  }
  return anywhere(id) ? 'anywhere' : places
}

/** Whether what this names answers from where you are. */
export function reach(id: string, place: Place | null): Reach {
  const places = placesOf(id, place)
  if (places === 'anywhere') return 'here'
  const you = chainStand()
  if (you === 'reading') return 'reading'
  return you === 'unknown' || places.some((p) => sameH12(you, p)) ? 'here' : 'away'
}

/** Whether you are where this is: what taking it or opening it asks for. */
export const onSite = (id: string, place: Place | null): boolean => reach(id, place) === 'here'

/** The h12 you stand in, as one string, so a list is drawn again only when you cross into another. */
function standingIn(): string {
  const you = chainStand()
  return typeof you === 'string' ? you : roomOf(you.at, you.plane, ON_SITE_HEIGHT)
}

/** reach, drawn again whenever its answer may change. */
export function useReach(id: string, place: Place | null): Reach {
  useSyncExternalStore(onChainRead, chainRead, chainRead)
  useCyberspace(standingIn)
  const ask = (): Reach => reach(id, place)
  useInventory(ask)
  useOpenedChests(ask)
  return useShards(ask)
}
