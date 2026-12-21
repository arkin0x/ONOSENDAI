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
 * buttons ask the same question (useOnSite) to show whether they will answer.
 *
 * | Thing | Where it is |
 * |---|---|
 * | in the world, yours or found | where it stands |
 * | out of a chest, or a chest in one | where the outermost chest stands: a chest's contents are taken, not placed (DECK-0004 §3.4), whatever `C` they carry |
 * | a chest in your ITEMS, and all it holds | with you |
 *
 * Not asked: reading, what this identity opened before (it stays open), the
 * room of your own you just placed something into, and a game's own key and
 * gate, which ask for your place in the game (store/useGame.ts).
 *
 * Until your chain is read there is no telling where you stand, and nothing is
 * refused.
 */

import { useSyncExternalStore } from 'react'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { inRoom, roomOf } from '../lib/doors'
import { chainRead, chainStand, onChainRead, useCyberspace } from './useCyberspace'
import { useInventory } from './useInventory'
import { openedKey, useOpenedChests } from './useOpenedChests'
import { positionOf, useShards } from './useShards'

/** The region you share with a thing you take or open: an aligned box of 4,096 gibsons a side. */
export const ON_SITE_HEIGHT = 12

/** A place, its coordinates as bigints or as a kept place writes them. */
export interface Place { at: { x: bigint | string; y: bigint | string; z: bigint | string }; plane: Plane }

/** What a taking comes from: a find's or a deployment's id, or a chest's for what is inside it, and the place its row names, used when the id is not at hand. */
export interface TakenFrom { id: string; place: Place | null }

/** Whether two places are in one h12: the same aligned box, in the same plane. */
export function sameH12(a: { at: Position; plane: Plane }, b: Place): boolean {
  return a.plane === b.plane && inRoom(a.at, ON_SITE_HEIGHT, { x: BigInt(b.at.x), y: BigInt(b.at.y), z: BigInt(b.at.z) })
}

/** Where a thing is, as the table above says: a place, `with you`, or null when nothing says. */
export function whereabouts(id: string, place: Place | null): Place | 'with you' | null {
  const { discovered, mine } = useShards.getState()
  const { items } = useInventory.getState()
  const { opened } = useOpenedChests.getState()
  const me = useCyberspace.getState().identity.pubkey
  // A chest in ITEMS that has no place files nothing in the world: only its opened contents say what is in it.
  const holderOf = (inner: string): string | undefined => discovered[inner]?.chestId
    ?? Object.entries(opened).find(([k, list]) => k.startsWith(openedKey(me, '')) && list.some((e) => e.id === inner))?.[0].slice(me.length + 1)
  const seen = new Set<string>()
  let top = id
  for (let at: string | undefined = id; at && !seen.has(at); at = holderOf(at)) {
    seen.add(at)
    const held = items[at]
    if (held && held.type === 'chest' && !held.cleared) return 'with you'
    top = at
  }
  const found = discovered[top]
  if (found) return found
  const own = mine.find((d) => d.eventId === top)
  return own ? { at: positionOf(own), plane: own.plane } : place
}

/** Whether you are where this is: what taking it or opening it asks for. */
export function onSite(id: string, place: Place | null): boolean {
  const you = chainStand()
  if (!you) return true
  const where = whereabouts(id, place)
  return where === 'with you' || (where !== null && sameH12(you, where))
}

/** The h12 you stand in, as one string, so a list is drawn again only when you cross into another; '' while there is no telling. */
function standingIn(): string {
  const you = chainStand()
  return you ? roomOf(you.at, you.plane, ON_SITE_HEIGHT) : ''
}

/** onSite, drawn again whenever its answer may change. */
export function useOnSite(id: string, place: Place | null): boolean {
  useSyncExternalStore(onChainRead, chainRead, chainRead)
  useCyberspace(standingIn)
  const ask = (): boolean => onSite(id, place)
  useInventory(ask)
  useOpenedChests(ask)
  return useShards(ask)
}
