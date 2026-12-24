/** What the placeRoom tests share: who is who, where you stand, bags and objects to make, and a fresh place before each. */

import { afterEach, beforeEach } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools/pure'
import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { regionKeyAt } from '../shardCrypto'
import { bagTemplate, referenceTo, type Hidden, type Reference } from '../hidden'
import { forgetOpened, unbagRemembered } from '../foundCache'
import { setRoomHost, type GaveWay, type Turn } from '../placeRoom'

export const me = generateSecretKey()
export const friend = generateSecretKey()
export const stranger = generateSecretKey()
export const at = { x: 90_000n, y: 4_000n, z: 71n }
export const plane = 0 as const
/** Where you stand: moved by a test, and back at `at` before each. */
export const here: { position: typeof at; plane: 0 | 1 } = { position: at, plane }
/** The bags that hold a door whose room is open, by address. */
export const doors = new Set<string>()
export const follows = new Set<string>()
export const gone: GaveWay[] = []
/** How far things are drawn from where you stand. */
export const view = { sight: 0 }
export const keyAt = (h: number) => regionKeyAt(here.position, h, 20)
export const originAt = (h: number, at = here.position) => { const k = BigInt(h); return { at: { x: (at.x >> k) << k, y: (at.y >> k) << k, z: (at.z >> k) << k }, plane } }
export const small: ShardModel = { ...newShard('stone'), mode: 'points', unit: 4, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 2, 3], c: [0, 1, 0] }] }

/** A public object of about this many characters: the rest of its size is in a tag. */
export const object = (d: string, chars = 0, by = stranger, createdAt = 50): NostrEvent =>
  finalizeEvent({ kind: 33331, created_at: createdAt, tags: [['d', d], ...(chars ? [['alt', 'x'.repeat(chars)]] : [])], content: JSON.stringify(toPayload({ ...small, name: d })) }, by)
export const madeOnce = new Map<string, NostrEvent>()
/** `n` large pieces, each signed once in this file. */
export const made = (name: string, n: number, by = stranger, chars = 240_000): NostrEvent[] => Array.from({ length: n }, (_, i) => {
  const k = `${name} ${i} ${chars} ${getPublicKey(by)}`
  if (!madeOnce.has(k)) madeOnce.set(k, object(`${name} ${i}`, chars, by))
  return madeOnce.get(k)!
})
export const refTo = (o: NostrEvent, dx = 0): Reference => referenceTo(o, { ...at, x: at.x + BigInt(dx) }, plane, '')
export const bag = async (entries: (NostrEvent | Reference)[], h = 6, by = stranger, createdAt = 100): Promise<NostrEvent> =>
  finalizeEvent(await bagTemplate(entries, keyAt(h).key, keyAt(h).lookupId, h, createdAt), by)

export function relay(events: NostrEvent[]): { asked: string[]; steps: number[]; resolve: (r: Reference) => Promise<NostrEvent | null> } {
  const byName = new Map(events.map((e) => [`${e.kind}:${e.pubkey}:${e.tags[0][1]}`, e]))
  const asked: string[] = []
  const steps: number[] = []
  let now = 0
  return {
    asked, steps, resolve: async (r) => {
      asked.push(r[1])
      if (now++ === 0) void Promise.resolve().then(() => { steps.push(now); now = 0 })
      return byName.get(r[1]) ?? null
    },
  }
}
export const open = (outer: NostrEvent, from: { resolve: (r: Reference) => Promise<NostrEvent | null> }, h = 6, turn?: Turn): Promise<Hidden[]> => unbagRemembered(outer, keyAt(h).key, from.resolve, originAt(h), h, turn)
export const names = (items: Hidden[]): string[] => items.map((i) => i.shard?.name ?? i.text ?? i.type)

/** A fresh place before each test, with nothing in it, and you at `at`. */
export function freshPlace(): void {
  beforeEach(() => {
    forgetOpened()
    here.position = at
    here.plane = plane
    gone.length = 0
    view.sight = 0
    doors.clear()
    follows.clear()
    setRoomHost({ me: () => getPublicKey(me), trusts: (a) => a === getPublicKey(friend) || follows.has(a), at: () => here, sight: () => view.sight, openDoors: () => doors, letGo: (g) => { gone.push(...g) } })
  })
  afterEach(() => { forgetOpened(); setRoomHost(null) })
}
