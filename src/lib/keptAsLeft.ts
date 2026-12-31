/**
 * keptAsLeft.ts - a list's own settings that stay how the player left them (owner, 2026-12-21, of the BAG's SHARDS:
 * "I want this to stay how I left it in the bag modal - no matter what. Search stays, picked folder stays. Until I
 * reset it."; and 2026-12-25: "we need this in the workshop menu!"). One way of keeping them, for both
 * (terrain/shardsKept.ts, workshop/menuKept.ts).
 *
 * The settings live in the list's own store, which nothing but the player's own hand changes. This keeps them in step
 * with one record per pubkey, `<prefix><pubkey>`, in IndexedDB through lib/kvStore.ts (each prefix is in its
 * MOVED_PREFIXES), read synchronously from memory. Another identity finds its own, or a plain list when it has none,
 * and nothing is deleted.
 */

import { kvGet, kvSet } from './kvStore'
import { useCyberspace } from '../store/useCyberspace'

export interface KeptAsLeft<T> {
  /** What `pubkey` left, or a plain list where there is no record or it does not read. */
  keptFor: (pubkey: string) => T
  /** Show what the identity on screen left. */
  show: () => void
}

/**
 * Keep a list's settings per identity from now on, and show what the identity on screen left.
 * `read` makes the settings of whatever a record held (null: none), always whole and with its fields in one order;
 * `shown` is what the list has now, `show` puts settings in it, and `onChange` tells of every change to it.
 */
export function keepAsLeft<T>(o: { prefix: string; read: (record: unknown) => T; shown: () => T; show: (kept: T) => void; onChange: (changed: () => void) => void }): KeptAsLeft<T> {
  const keptFor = (pubkey: string): T => {
    try { return o.read(JSON.parse(kvGet(o.prefix + pubkey) ?? 'null')) } catch { return o.read(null) }
  }
  const text = (kept: T): string => JSON.stringify(o.read(kept))
  /** Whose the list on screen is: a change is written under that pubkey and no other. */
  let owner = ''
  /** The settings as last shown or written, so a change to anything else in the store costs nothing. */
  let last = ''
  const show = (): void => {
    owner = useCyberspace.getState().identity.pubkey
    const kept = keptFor(owner)
    last = text(kept)
    o.show(kept)
  }
  show()
  useCyberspace.subscribe((s) => { if (s.identity.pubkey !== owner) show() })
  o.onChange(() => {
    const now = text(o.shown())
    if (now === last) return
    last = now
    if (now === text(keptFor(owner))) return
    // Refused (storage full, private mode): it still stands for this page.
    try { kvSet(o.prefix + owner, now) } catch { /* as above */ }
  })
  return { keptFor, show }
}
