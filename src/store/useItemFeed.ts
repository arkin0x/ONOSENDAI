/**
 * useItemFeed.ts: the ITEM FEED (lib/itemListing.ts), read and written.
 *
 * Read: every kind 33340 your relays hold, verified (signature and proof),
 * one per item, newest first. Read when the picker opens and after a
 * listing goes out; kept in memory for the session.
 *
 * Write: PUBLISH TO ITEM FEED on an item you forged. Like a shard's PUBLISH
 * (usePublished.ts), deliberately not gated on LIVE: a listing is a
 * standalone public event that says nothing about where you have been, and
 * the button, behind its confirmation, is the decision.
 */

import { composedIn, onSpeakeasySwitch, speakeasyWords } from '../lib/speakeasyRoute'
import { create } from 'zustand'
import { onCanonicalSignIn, publishMany, queryChecked, relaySet, type ReadTrouble } from '../lib/relay'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from './tourBuilds'
import type { KeyItem } from '../lib/hidden'
import { ITEM_LISTING_KIND, feedListings, listingTemplate, type ItemListing } from '../lib/itemListing'
import { useCyberspace } from './useCyberspace'

/** How many listings one read asks for. */
const FEED_LIMIT = 500

interface ItemFeedState {
  listings: ItemListing[]
  loading: boolean
  /** When the feed was last read, or 0 for never. Only an answer from the canonical relay counts. */
  readAt: number
  /** Why the canonical relay gave the last read nothing, if it did not answer (it is not "nothing listed"). */
  trouble: ReadTrouble | null
  /** The item public key being listed right now, or null. */
  publishing: string | null
  /** Read the feed from your relays. */
  load: () => Promise<void>
  /**
   * Read it only if this session has not yet: what a lock shown with its key
   * item asks for (hud/KeyListingRow OpensWith), so opening cards and lists
   * of locked things reads the feed once, not once per card. A read that got
   * no answer is tried again at most once a minute.
   */
  ensure: () => void
  /** List a key item you forged. Null when a relay took it, else the reason. */
  publish: (key: KeyItem) => Promise<string | null>
  /** Whether `itemPubkey` is listed by `lister` in what has been read. */
  listedBy: (itemPubkey: string, lister: string) => boolean
}

/** Refused for want of AUTH: read again once the relay signs this visit in. Set up on the first read. */
let watching = false
function watchSignIn(): void {
  if (watching) return
  watching = true
  onCanonicalSignIn(() => { if (useItemFeed.getState().trouble) void useItemFeed.getState().load() })
}

/** How long ensure waits after a read that got no answer before asking again. */
export const ENSURE_RETRY_MS = 60_000
let ensuredAt = 0

/** Every listing read this session, by event id, so a re-read never loses one a relay forgot. */
const seen = new Map<string, import('../lib/events').NostrEvent>()

/**
 * SPEAKEASY MODE: another source, another feed. What was read from the last
 * one goes, and the feed is read again when it was read before
 * (lib/speakeasyRoute.ts).
 */
let source = 0
onSpeakeasySwitch(() => {
  source++
  seen.clear()
  const was = useItemFeed.getState().readAt > 0
  useItemFeed.setState({ listings: [], readAt: 0, trouble: null })
  ensuredAt = 0
  if (was) { useItemFeed.setState({ loading: false }); void useItemFeed.getState().load().catch(() => {}) }
})

export const useItemFeed = create<ItemFeedState>((set, get) => ({
  listings: [],
  loading: false,
  readAt: 0,
  trouble: null,
  publishing: null,

  load: async () => {
    watchSignIn()
    if (get().loading) return
    set({ loading: true })
    const from = source
    try {
      const { events, trouble } = await queryChecked({ kinds: [ITEM_LISTING_KIND], limit: FEED_LIMIT })
      // Read from a source left since (SPEAKEASY MODE): dropped, never mixed in.
      if (from !== source) return
      for (const ev of events) seen.set(ev.id, ev)
      set({ listings: feedListings([...seen.values()]), trouble, ...(trouble ? {} : { readAt: Date.now() }) })
    } catch {
      // Unreachable relays leave what was read; the picker says so.
      set({ trouble: 'unreachable' })
    } finally {
      if (from === source) set({ loading: false })
    }
  },

  ensure: () => {
    const { readAt, loading } = get()
    if (readAt > 0 || loading || Date.now() - ensuredAt < ENSURE_RETRY_MS) return
    ensuredAt = Date.now()
    // A card drawing a lock never fails for want of the feed: load says what went wrong in `trouble`.
    get().load().catch(() => {})
  },

  publish: async (key) => {
    if (get().publishing) return 'Another listing is going out.'
    // The tour publishes nothing (store/tourBuilds.ts).
    if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
    const cs = useCyberspace.getState()
    const me = cs.identity.pubkey
    set({ publishing: key.itemPubkey })
    try {
      const room = composedIn()
      const signed = await cs.signEvent(listingTemplate(key, me, Math.floor(Date.now() / 1000)))
      const result = await publishMany(relaySet(), signed)
      if (!result.ok) return speakeasyWords(result.reason, room) ?? `No relay took the listing: ${result.reason}`
      seen.set(signed.id, signed)
      set({ listings: feedListings([...seen.values()]) })
      return null
    } catch (err) {
      return `Could not list it: ${err instanceof Error ? err.message : String(err)}`
    } finally {
      set({ publishing: null })
    }
  },

  listedBy: (itemPubkey, lister) => [...seen.values()].some((ev) => ev.pubkey === lister && ev.tags.some((t) => t[0] === 'd' && t[1] === itemPubkey) && feedListings([ev]).length === 1),
}))
