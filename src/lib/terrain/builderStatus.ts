/**
 * builderStatus.ts - whether some of an author's builder keys are valid
 * (DECK-0009 §4.4), asked of one relay through `ask`. Kept apart from the
 * relay so tests hand it a relay that behaves like the real one.
 */

import { builderKeyValid, layerShape, parsePlaintext } from './blockLayer'
import { decryptForRegion } from '../shardCrypto'
import type { KeyStatus } from './layerReader'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'

const ACTION = 3333
/** The block layer's kind (lib/terrain/blockLayer.ts LAYER_KIND; a literal, as ACTION is). */
const LAYER = 33339
/** Pages of an author's movement actions read to find where a key is named. */
export const NAMING_PAGES = 20
export const NAMING_PAGE = 500
/**
 * How many of a key's namings with `b` the `#b` question asks for (keyStatusOn): the newest decides, and a few more
 * cover forged copies and a naming tag carried on several moves before the relay showed one. Each is a whole
 * movement action, about 8 KB with its proof.
 */
export const NAMING_INDEX_PER_KEY = 4

/**
 * One relay's answer: its events, or the trouble that kept it from answering.
 * The events may come with their signatures not checked (lib/relay.ts
 * queryAnyUnverified): keyStatusOn checks the signature of every event it
 * decides anything on, the ones that name or retire a key, and takes the
 * rest only for where the next page starts. A relay can always leave events
 * out, so an unchecked one there gives it no power it did not have. Of an
 * action that names or retires no key, the asker may hand back only its id
 * and created_at (lib/terrain/namingPageClient.ts reads the in-game pages so,
 * in a worker): nothing else of it is read here.
 */
export type AskRelay = (filter: Filter) => Promise<{ events: NostrEvent[]; trouble: unknown }>

/** Whether an event names or retires a builder key: the only events a key's status is decided on (blockLayer.ts builderKeyValid). */
function namesOrRetires(e: NostrEvent): boolean {
  if (!Array.isArray(e.tags)) return false
  for (const t of e.tags) if (Array.isArray(t) && (t[0] === 'builder' || t[0] === 'builder-retire')) return true
  return false
}

/**
 * What is kept of an event that names or retires a key, once its signature
 * has been checked: its id, author, kind and time, and its builder and
 * builder-retire tags, all builderKeyValid reads. A movement action is about
 * 8 KB, nearly all its proof (`mp`): the kept walks of up to 200 authors
 * (KeyChecks) held each such action whole.
 */
function slim(e: NostrEvent): NostrEvent {
  return { id: e.id, pubkey: e.pubkey, kind: e.kind, created_at: e.created_at, tags: e.tags.filter((t) => t[0] === 'builder' || t[0] === 'builder-retire').map((t) => [...t]), content: '', sig: '' } as NostrEvent
}

/** Pages read back from a key's hint (KeyStatusMore `hints`), and their size: a naming close before the key's first layer is found in one or two. */
export const HINT_PAGES = 4
export const HINT_PAGE = 250
/** How far after its hint a key's naming is still looked for (s): a writer may name a key just after it first builds (§4.2). */
export const HINT_AFTER_S = 10 * 60

/**
 * Keys looked for near their first use in one check at most: each costs a
 * question for its layers and a few pages of the author's actions. An
 * author has a key a device, so a few; layers under many throwaway keys
 * that name an author cost no more than this. The rest are left unknown.
 */
export const NEAR_KEYS_MAX = 8

/**
 * In the game ('after'), pages of HINT_PAGE read back from a key's earliest
 * point (its oldest layer on the relay, or the caller's hint when earlier).
 * A layer keeps only its newest version, so a key's oldest layer drifts later
 * every time its chunks are built again: on 2026-12-02 the owner's key with
 * 82 layers had its oldest 2,650 of his moves after its naming, and the
 * survey dates of its chunks lay 439 to 10,456 moves after it, so the four
 * pages a hint gets found it from one chunk of 82. From the oldest layer,
 * 20 pages (5,000 moves) find it from every chunk.
 */
export const NEAR_FAR_PAGES = 20

/** Pages read near first use in one check at most, across all the author's keys (8 throwaway keys never cost more than this). */
export const NEAR_PAGES_MAX = 40

/**
 * The most naming and retiring actions a walk kept between checks holds for
 * one author (AuthorWalk `tagged`, slim: about 200 bytes each), so what the
 * viewer holds for any one author stays small, whatever they publish. An
 * author with more keeps the newest of them, and the walk is kept as if its
 * pages had stopped where they end (capWalk): `capped`, it is not read on.
 */
export const WALK_TAGGED_MAX = 1_000

/**
 * How far ahead of this device's clock (s) an action's created_at may lie and
 * still move a walk's newest second, where its next catch-up asks from. The
 * pages are not checked as they land (AskRelay): one forged action dated a
 * year ahead used to put a walk's newest second there, and every catch-up
 * after it asked from the future, found nothing, and took the walk as up to
 * date, so a key named since read void (review of #1080).
 */
export const FUTURE_ALLOWANCE_S = 10 * 60

/**
 * How far before the newest second of the last due catch-up (s) a kept walk
 * is brought up to date from when it is due again (KeyStatusMore `refresh`,
 * AuthorWalk `checkedTo`). Two devices of one author need not agree on the
 * time (one may run up to FUTURE_ALLOWANCE_S ahead and still move the newest
 * second), and a move can reach the relay a while after it is dated: a
 * naming dated just before the newest second would never be read. Walks are
 * now kept for the whole visit (KeyChecks `catchUpMs`), so that would last.
 * The catch-ups between (a key not yet decided) read from the newest second
 * only, as before. About 77 of the owner's moves in a usual ten minutes (809
 * at his busiest, 2026-12-02): read again every ten minutes, a fraction of a
 * megabyte.
 */
export const CATCH_UP_OVERLAP_S = FUTURE_ALLOWANCE_S

/**
 * The walk kept for later checks: `walk` itself, or, past WALK_TAGGED_MAX,
 * its newest tagged actions with its floor raised to the second of the first
 * one left out, `capped`. Every tagged action after the new floor is still in
 * hand, so it decides as a walk whose pages ended there: a key named after the
 * floor is judged with all of them (and the retirements the R index gives); a
 * key not named after it is left to near first use or unknown, never void (the
 * start of the history is no longer known); a retirement by name written
 * without its R tag older than the floor is missed, as one older than the
 * pages always was. Not read on from its floor: that is what was too big.
 */
function capWalk(walk: AuthorWalk): AuthorWalk {
  if (walk.tagged.length <= WALK_TAGGED_MAX) return walk
  const byTime = [...walk.tagged].sort((a, b) => b.created_at - a.created_at)
  const cut = byTime[WALK_TAGGED_MAX].created_at
  return { ...walk, tagged: byTime.filter((e) => e.created_at > cut), floor: Math.max(walk.floor ?? cut, cut), floorIds: [], start: false, capped: true }
}

/**
 * A walk this short (pages read from the newest) that reached, or would reach, the author's first action is read
 * afresh when due if a key asked for is named nowhere in it (keyStatusOn): a naming that reached the relay long after
 * its date (a move held offline, then sent) lies inside what was read. Longer ones are not: anyone can publish a layer
 * claiming an author under a key they never named, and the whole history read again every ten minutes is the cost
 * the kept walks remove. There such a late naming is found only near first use, or on the next visit.
 */
export const SHORT_REREAD_PAGES = 2

/**
 * Pages of HINT_PAGE read back from a key's newest layer (and HINT_AFTER_S
 * after it), when that lies past what the read from its earliest point
 * covers. Between #1236 and cyberspace #142 a writer named its key again
 * while it built once its naming had fallen 1,000 of the author's moves
 * behind, so a layer of those builds has a naming without `b` at most about
 * 1,000 moves before it, or on the move just after: 2,000 moves back from the
 * newest finds it with room to spare. Since #142 a naming carries `b` and is
 * found by the `#b` filter instead (keyStatusOn), and a key whose namings lack
 * `b` is named again with it on its device's next move while it builds
 * (store/terrainShare.ts checkRename); this read is for the keys whose device
 * has not done that yet.
 */
export const NEWEST_PAGES = 8
/** Pages read back from newest layers in one check at most, across all the author's keys (three keys' worth): apart from NEAR_PAGES_MAX, so the far reads never starve them. */
export const NEWEST_PAGES_MAX = 24

/** Pages of a key's own layers read to find its oldest (each layer is one chunk; most keys have far fewer). */
export const LAYER_PAGES = 3
export const LAYER_PAGE = 100

/**
 * When a builder key's oldest and newest layers on the relay were published
 * (unix s), null when it has none there, 'trouble' when the relay could not
 * say. A layer is signed by the key itself, so this is one question by
 * `authors`. Layers are a few KB each as built (the owner's 144 came to under
 * 1 MB), so a page is small; at the most (LAYER_MAX_BYTES each,
 * lib/terrain/blockLayer) a page could be 24 MB, which is why it is read only
 * for keys not yet named and, on TV, not again for ten minutes when it finds
 * nothing (store/useTvTerrain.ts DEEP_UNKNOWN_MS).
 */
async function layerSpanOf(ask: AskRelay, k: string): Promise<{ oldest: number; newest: number } | null | 'trouble'> {
  let span: { oldest: number; newest: number } | null = null
  let until: number | undefined
  for (let page = 0; page < LAYER_PAGES; page++) {
    const got = await ask({ kinds: [LAYER], authors: [k], limit: LAYER_PAGE, ...(until !== undefined ? { until } : {}) })
    if (got.trouble) return span ?? 'trouble'
    const mine = got.events.filter((e) => e.pubkey === k && e.kind === LAYER)
    if (mine.length === 0) break
    const times = mine.map((e) => e.created_at)
    const m = Math.min(...times)
    const M = Math.max(...times)
    span = span === null ? { oldest: m, newest: M } : { oldest: Math.min(span.oldest, m), newest: Math.max(span.newest, M) }
    if (got.events.length < LAYER_PAGE) break
    until = m - 1
  }
  return span
}

/**
 * Where an author's builder keys were in use (unix s), for keyStatusOn: given
 * outright, or worked out for a key when a check comes to read near its first
 * use (working it out may open a layer for its survey dates, which a key
 * valid on a naming in hand, or one the check has no room for, never needs).
 */
export type KeyHints = ReadonlyMap<string, number> | ((keys: string[]) => Promise<ReadonlyMap<string, number>>)

/**
 * The author's own chain as this device keeps it, whole back to its spawn, up
 * to its newest action confirmed on the canonical relay (lib/eventDb/chainRows.ts
 * chainBuilderTags): only its actions that name or retire a key up to there,
 * each with whether its signature was checked there (or it is compact, which
 * only this device's own store vouches for; one not checked is checked here);
 * how many actions up to the confirmed one, its time, the spawn's id and time,
 * and whether the spawn was found before to begin the author's history on the
 * relay (KeyStatusMore `noteFirstSpawn`). An action only this device holds
 * (made while LOCAL, held, in conflict) is never in it: the relay is asked for
 * everything after the confirmed one.
 */
export interface OwnChain {
  tagged: Array<{ event: NostrEvent; checked: boolean }>
  confirmedLength: number
  confirmedAt: number
  spawnId: string
  spawnAt: number
  spawnKnownFirst: boolean
}

/**
 * The own chain as a check reads it (KeyStatusMore `ownChain`): for the
 * signed-in player alone (`me`), never anyone else, and never longer than
 * `softMs`: a scan that has not answered by then (the event worker busy with a
 * whole chain's check at boot) leaves the check to the relay, as before, and
 * holds the stacking of the chunks round you no longer. One scan serves the
 * checks of `freshMs` (ten minutes by default; a check asks only when no walk
 * is kept for you, so about once a visit); `warm` starts it, once, before it is
 * asked for.
 */
export function ownChainReader(o: { me: () => string | undefined; scan: (pubkey: string) => Promise<OwnChain | null>; softMs: number; freshMs?: number; now?: () => number }): { read: (author: string) => Promise<OwnChain | null>; warm: () => void } {
  const now = o.now ?? Date.now
  let kept: { pubkey: string; at: number; scan: Promise<OwnChain | null> } | null = null
  const scanOf = (pubkey: string): Promise<OwnChain | null> => {
    if (!kept || kept.pubkey !== pubkey || now() - kept.at > (o.freshMs ?? 10 * 60_000)) kept = { pubkey, at: now(), scan: o.scan(pubkey).catch(() => null) }
    return kept.scan
  }
  return {
    // Once: a scan kept from before, even one past `freshMs`, is not made again until a check asks for it.
    warm: () => { const me = o.me(); if (me && kept?.pubkey !== me) void scanOf(me) },
    read: (author) => {
      if (!author || author !== o.me()) return Promise.resolve(null)
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), o.softMs) })
      return Promise.race([scanOf(author), late]).finally(() => clearTimeout(timer))
    },
  }
}

/** What a caller knows besides the keys, and what it is told back. */
export interface KeyStatusMore {
  /**
   * Where to look first, per key: a time it was in use (unix s), such as the
   * earliest `created_at` among the layers it signed that the caller has
   * seen. A device names its key before it publishes a layer with it
   * (ONOSENDAI holds its layers until the naming is on the relay), so the
   * naming is just before that. The author's actions are read back from
   * there first. Only where to look: a key is valid only on a naming found
   * there, by the author's own signature, and the retirements (§4.4).
   * A function is called only when the check looks near first use, a key
   * at a time, for the keys it has room to read for there (KeyHints).
   */
  hints?: KeyHints
  /**
   * Look for each key's naming where it was first used (its oldest layer,
   * and `hints`), as well as in the pages from the newest. Off by default.
   * - 'before' (Cyberspace TV): before the pages from the newest; a key
   *   named there is valid on the retirements the R index gives, and the
   *   pages are not read for it.
   * - 'after' (the in-game viewer): only for keys the pages from the newest
   *   could not reach, and judged with everything those pages hold, so a
   *   retirement written there without its R tag still counts. Read further
   *   back from a key's earliest point (NEAR_FAR_PAGES), within one budget
   *   a check (NEAR_PAGES_MAX).
   * See keyStatusOn for what each gives up.
   */
  nearFirstUse?: 'before' | 'after'
  /** Filled with the keys left unknown because the author's history runs past the pages read (not a failed read): asking again soon finds nothing new. */
  exhausted?: Set<string>
  /**
   * Filled with the keys left unknown because this check had no room to look
   * for them near first use (NEAR_KEYS_MAX, NEAR_PAGES_MAX: other keys of the
   * author took it). Their search never ran: asking again soon may find them.
   * In the game, layers under throwaway keys claiming an author once kept
   * that author's own key waiting 30 s a check behind them (2026-12-02).
   */
  skipped?: Set<string>
  /** The pages from the newest read for each author before, by author: brought up to date and read on from here, and kept here again (KeyChecks). */
  walks?: Map<string, AuthorWalk>
  /** This device's clock (unix s), for FUTURE_ALLOWANCE_S; Date.now() when left out. */
  nowS?: number
  /**
   * Bring the walk kept for the author up to now before any naming kept in
   * `named` is trusted (KeyChecks, every `catchUpMs`), so a naming or a
   * retirement written since without its R tag counts. With no walk to bring
   * up, or one that no longer joins up with now, the namings kept are not
   * trusted this once and the pages are read afresh.
   */
  refresh?: boolean
  /** Filled with the author when the walk kept for them was brought up to now in this check (caught up, or read afresh from the newest) and kept. */
  upToDate?: Set<string>
  /**
   * The author's own chain, when it is the signed-in player's and this device
   * keeps it whole back to its spawn (OwnChain), null otherwise. Asked only
   * when no walk is kept for the author: the chain up to its newest action
   * confirmed on the relay stands for the pages from the newest read to the
   * start, and the relay is asked only for what is newer than that action
   * (from CATCH_UP_OVERLAP_S before it), and, until a spawn is known to begin
   * the history (OwnChain `spawnKnownFirst`, then `noteFirstSpawn`), whether
   * anything of the author's is older than the spawn (a chain before a
   * respawn, whose namings the relay still holds: then the pages are read as
   * ever). A key it names nowhere is looked for near first use once, as on a
   * walk kept to the start. The owner's 20,000 moves were 20 pages of 500 on
   * every app load, about 90 MB and 26.6 s of the main thread, to find what
   * this device already held (2026-12-06).
   */
  ownChain?: () => Promise<OwnChain | null>
  noteFirstSpawn?: (spawnId: string) => void
  /**
   * Namings this viewer found before, by key (NamingMemory, kept on the device
   * per npub): the action's id and when it was made. Each is asked for by id
   * in one request, beside the retirements; one that is still the author's,
   * still names the key, and comes after every `all` makes the key valid
   * without a page of the author's moves read. One missing or not right is
   * told back in `forget`, and that key is looked for as ever. The owner's
   * phone key took 63 s and 99 MB of his moves on every visit (bug #67).
   * Judged on the retirements the R index gives, as TV judges a naming found
   * near first use: one retired by name without its R tag (against §4.3) is
   * missed.
   */
  remembered?: ReadonlyMap<string, RememberedNaming>
  /** Filled, by key, with the newest naming a key was found valid on in this check: for NamingMemory. */
  found?: Map<string, RememberedNaming>
  /** Filled with the keys whose remembered naming was missing or not right: let go of. */
  forget?: Set<string>
}

/** A naming a viewer found: the movement action's id, and its created_at (unix s). */
export interface RememberedNaming { id: string; at: number }

/** What the pages from the newest read of one author, kept between checks. */
export interface AuthorWalk {
  /** The author's own actions read that name or retire a key (all a check needs of them). */
  tagged: NostrEvent[]
  /** The newest second read (null before any page). */
  newest: number | null
  /** The oldest second read: every action of the author after it has been read (null before any page). */
  floor: number | null
  /** The ids read at the floor second (a page may end inside it). */
  floorIds: string[]
  /** Pages read back from the newest, NAMING_PAGES at most. */
  pages: number
  /** The author's first action was reached: a key not named in `tagged` never was. */
  start: boolean
  /** Its oldest tagged actions were let go to keep it small (capWalk): `floor` was raised past them, and it is not read on. */
  capped?: boolean
  /** The newest second when it was last read from now or brought up to date when due (KeyStatusMore `refresh`): the next due catch-up reads from CATCH_UP_OVERLAP_S before it. */
  checkedTo?: number
  /**
   * Keys a read to the author's first action found named nowhere, and when (unix s, this device's clock): void for
   * the visit, without reading for them again, until a naming of one turns up in a catch-up, or RELOOK_S on, when one
   * that reached the relay late may be looked for once more (keyStatusOn). Shared by the copies of the walk.
   */
  voids?: Record<string, number>
  /** The looks for a late naming made in the current RELOOK_WINDOW_S (`at`, unix s, when it began; `n`, how many): RELOOK_KEYS at most. */
  relook?: { at: number; n: number }
}

/** How long a key a read to the author's first action found named nowhere stays void before a late naming of it may be looked for again (s). */
export const RELOOK_S = 60 * 60
/** The looks for a late naming of an author's keys (near first use, NEAR_FAR_PAGES back, or a short history read afresh) made in a RELOOK_WINDOW_S: RELOOK_KEYS at most. */
export const RELOOK_KEYS = 2
export const RELOOK_WINDOW_S = 10 * 60

/**
 * Retirements first; then the namings that carry the `b` index tag, one
 * filter for all the keys (§4.2, cyberspace #142: a key named after every
 * `all` there is valid without a page of moves read); then, for the keys that
 * settles nothing (namings written before the tag carry no `b`), the author's
 * movement actions, newest first, until
 * each key's newest naming is found or there are none left; and, when the
 * caller asks for it (KeyStatusMore `nearFirstUse`), the author's actions
 * just before where the key was in use (its oldest layer on the relay, and
 * the caller's hints). A key never named is void; a read that fails, or a
 * history longer than the pages read, leaves it unknown (asked again later).
 *
 * Near first use is there because the pages from the newest end: the
 * owner's key named on 2026-11-25 lay 19,446 actions back a week later, past
 * the 10,000 the pages read, so none of its 80 layers counted, on Cyberspace
 * TV or in the game (2026-12-02). From the earliest survey date among its
 * layers the naming was 439 actions back: one or two pages. From the key's
 * oldest layer it was 2,650 back, which is why the game reads further from
 * there (NEAR_FAR_PAGES).
 *
 * 'before' (TV) looks there first and takes a naming found there on the
 * retirements the R index gives: one retired without its R tag (against
 * §4.3) is then missed. 'after' (the in-game viewer) reads the pages from
 * the newest first, as it always did, and looks near first use only for the
 * keys they could not reach. A naming found there is judged with everything
 * the pages held: a retirement without its R tag among the newest 10,000
 * actions still voids the key. Only one in the stretch between the two
 * reads is missed. The in-game viewer keeps the pages for the whole visit
 * and brings them up to date every ten minutes (KeyChecks `catchUpMs`), so a
 * naming or such a retirement written since is found then, from what is new.
 *
 * The retirements are asked with two `#R` filters, one for the keys and one
 * for `all`, never one filter holding both (§4.3 writes them as one): the
 * canonical relay keeps a 64-hex tag value as 32 bytes and a short word as
 * text, and one filter mixing the two is refused ("could not query events")
 * when a key comes first (and may not match the keys when `all` does).
 * Refused, every key stayed unknown, so no one else's layer was ever drawn
 * (2026-11-25).
 *
 * `named` holds when each key's newest naming was found before, by
 * `${author}|${key}` (a naming never changes once on the relay): a key named
 * after every `all` is valid on the retirements alone (TV), or on them and
 * the pages kept (the game, KeyStatusMore `walks`), so its author's
 * movement actions are read once, not on every check. Namings found here are
 * added to it.
 */
export async function keyStatusOn(ask: AskRelay, author: string, keys: string[], verify: (e: NostrEvent) => boolean, named?: Map<string, number>, more: KeyStatusMore = {}): Promise<Map<string, KeyStatus>> {
  const out = new Map<string, KeyStatus>()
  // The author's own actions that name or retire a key, each signature checked, and kept slim. Only these: a page of
  // the owner's actions is 500 events of about 8 KB, and 25 of his 39,195 carry such a tag. Every one of them used to
  // be checked, by the pool as it landed and here again, thousands a minute while flying over his chunks, a Schnorr
  // check or a hash of 8 KB each, on the main thread (owner's diag, 2026-12-03). The cheap test first, then the
  // signature.
  const own = (es: NostrEvent[]): NostrEvent[] => {
    const kept: NostrEvent[] = []
    for (const e of es) if (e.pubkey === author && e.kind === ACTION && namesOrRetires(e) && verify(e)) kept.push(slim(e))
    return kept
  }
  const hex = keys.filter((k) => /^[0-9a-f]{64}$/.test(k))
  // Asked of the relay on every check, the own chain's too (KeyStatusMore `ownChain`): a retirement on a branch set aside
  // after it was sent, or on the other side of a fork, is on the relay and in no chain this device keeps.
  const retirements: NostrEvent[] = []
  for (const values of [hex, ['all']]) {
    if (values.length === 0) continue
    const r = await ask({ kinds: [ACTION], authors: [author], '#R': values })
    if (r.trouble) return out
    retirements.push(...own(r.events))
  }
  // Retired with the R tag: void at once, on every check, whatever is kept.
  const rVoid = (k: string): boolean => retirements.some((e) => e.tags.some((t) => t[0] === 'builder-retire' && t[1] === k))
  /** Keep the newest naming a key was found valid on (KeyStatusMore `found`). */
  const noteFound = (k: string, namings: NostrEvent[]): void => {
    if (!more.found || namings.length === 0) return
    const e = namings.reduce((a, b) => (b.created_at > a.created_at ? b : a))
    more.found.set(k, { id: e.id, at: e.created_at })
  }
  // The namings this viewer found before (KeyStatusMore `remembered`): asked for by id, all in one request.
  const rem = more.remembered ? hex.filter((k) => more.remembered!.has(k) && !rVoid(k)) : []
  if (rem.length) {
    const ids = [...new Set(rem.map((k) => more.remembered!.get(k)!.id))]
    const got = await ask({ ids, kinds: [ACTION], authors: [author], limit: ids.length })
    // No answer: unknown, asked again later, never a walk of the author's moves in its place.
    if (got.trouble) return out
    for (const k of rem) {
      const want = more.remembered!.get(k)!
      const e = got.events.find((x) => x.id === want.id)
      if (!e || e.pubkey !== author || e.kind !== ACTION || !e.tags.some((t) => t[0] === 'builder' && t[1] === k) || !verify(e)) { more.forget?.add(k); continue }
      // Valid on it and the retirements the R index gives. When an `all` came after it, a later naming may stand: let go,
      // and looked for as ever (once: KeyChecks keeps such a key to DEEP_UNKNOWN_MS if that finds nothing).
      if (!builderKeyValid(k, [...retirements, slim(e)])) { more.forget?.add(k); continue }
      out.set(k, 'valid')
      named?.set(`${author}|${k}`, Math.max(named.get(`${author}|${k}`) ?? 0, e.created_at))
      noteFound(k, [e])
    }
    // Every key decided (valid on its naming, or retired with the R tag): nothing of the author's moves is read.
    if (keys.every((k) => out.has(k) || rVoid(k))) {
      for (const k of keys) if (rVoid(k)) out.set(k, 'void')
      return out
    }
  }
  // The namings that carry the `b` index tag (§4.2, cyberspace #142): one filter finds every naming of the keys written
  // since, on every chain of the author, however far back (bug #67: the owner's phone key lay 37,000 moves back, and the
  // pages gave up first). Asked for the keys not settled above, and not settled by a naming kept from an earlier check
  // (`named`, judged below as ever). Only a `builder` tag names, so a `b` alone counts for nothing. A key named after
  // every `all` is valid on it and the retirements the R index gives, as on a naming remembered (above). In the game it
  // is judged on the pages kept for the author too, but only when a walk is kept from an earlier check of this visit:
  // a retirement written without its R tag (against §4.3) counts only if it lies in those pages. With no walk kept (the
  // first check of a visit, or every check while keys are settled here, which reads no pages) it is judged on the R
  // index alone, as a remembered naming is. Anything else (nothing found, an `all` after the newest found, no answer)
  // settles nothing: a naming written before the tag has no `b` (and a later one by an older client may lack it), so
  // the key is looked for below exactly as before.
  //
  // Bounded (NAMING_INDEX_PER_KEY a key, NAMING_PAGE at most): the relay answers newest first, and only the newest
  // naming of a key decides (§4.4 rule 3; an older one after every `all` means the newest is too). A key crowded out of
  // a full answer by another key's namings is asked alone, newest first, for as few; one still not found settles
  // nothing and is looked for below, so a limit can only leave a key to the old paths, never decide it wrongly.
  const keptWalk = more.walks?.get(author)
  const keptTagged = more.nearFirstUse === 'before' ? [] : (keptWalk?.tagged ?? [])
  // A naming kept is trusted below only when no catch-up is due, or one can be made from a walk kept (`trustNamed`): a
  // key found here last time, with no walk kept (this returns before reading one), is asked here again, not paged for.
  const namedTrusted = !more.refresh || (!!keptWalk && keptWalk.newest !== null)
  const keptValid = (k: string): boolean => {
    const at = namedTrusted ? named?.get(`${author}|${k}`) : undefined
    return at !== undefined && builderKeyValid(k, [...retirements, ...keptTagged, { created_at: at, tags: [['builder', k]] }])
  }
  const byIndex = hex.filter((k) => !out.has(k) && !rVoid(k) && !keptValid(k))
  if (byIndex.length) {
    const limit = Math.min(NAMING_PAGE, NAMING_INDEX_PER_KEY * byIndex.length)
    const got = await ask({ kinds: [ACTION], authors: [author], '#b': byIndex, limit })
    if (!got.trouble) {
      const indexed = own(got.events)
      const namesOf = (k: string): boolean => indexed.some((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))
      // A full answer may have left a key's namings out: each such key asked alone (NEAR_KEYS_MAX of them at most).
      if (byIndex.length > 1 && got.events.length >= limit) {
        for (const k of byIndex.filter((k2) => !namesOf(k2)).slice(0, NEAR_KEYS_MAX)) {
          const one = await ask({ kinds: [ACTION], authors: [author], '#b': [k], limit: NAMING_INDEX_PER_KEY })
          if (!one.trouble) indexed.push(...own(one.events))
        }
      }
      for (const k of byIndex) {
        const namings = indexed.filter((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))
        if (namings.length === 0 || !builderKeyValid(k, [...retirements, ...keptTagged, ...namings])) continue
        out.set(k, 'valid')
        named?.set(`${author}|${k}`, Math.max(named.get(`${author}|${k}`) ?? 0, ...namings.map((e) => e.created_at)))
        noteFound(k, namings)
      }
      // Every key decided (valid on an indexed or remembered naming, or retired with the R tag): nothing of the author's
      // moves is read.
      if (keys.every((k) => out.has(k) || rVoid(k))) {
        for (const k of keys) if (rVoid(k)) out.set(k, 'void')
        return out
      }
    }
  }
  // The pages from the newest kept from an earlier check of this author (`walks`). One with no newest second is never
  // taken: it could not be brought up to date, and one that reached the start (an author with no actions yet) would
  // read a key they name later void. Read afresh (review of #1080).
  const keptAny = more.walks?.get(author)
  const kept = keptAny && keptAny.newest !== null ? keptAny : undefined
  // Only actions dated up to a little past now move the newest second read (FUTURE_ALLOWANCE_S).
  const horizon = (more.nowS ?? Math.floor(Date.now() / 1000)) + FUTURE_ALLOWANCE_S
  const timesUpToNow = (es: NostrEvent[]): number[] => es.map((e) => e.created_at).filter((t) => t <= horizon)
  // The voids and the looks for late namings outlast a walk read afresh: they are the author's for the visit.
  const freshWalk = (was?: AuthorWalk): AuthorWalk => ({ tagged: [], newest: null, floor: null, floorIds: [], pages: 0, start: false, voids: was?.voids ?? {}, relook: was?.relook ?? { at: 0, n: 0 } })
  let walk: AuthorWalk = kept ? { ...kept, tagged: [...kept.tagged], floorIds: [...kept.floorIds], voids: kept.voids ?? {}, relook: kept.relook ?? { at: 0, n: 0 } } : freshWalk()
  // The author's own chain, whole on this device back to its spawn (KeyStatusMore `ownChain`): it stands for the pages
  // from the newest read to the start, and only what is newer than its head is asked of the relay (the catch-up below).
  let fromLocal = false
  if (!kept && more.ownChain) {
    const chain = await more.ownChain().catch(() => null)
    let usable = !!chain && chain.confirmedLength > 0 && chain.confirmedAt <= horizon
      && chain.tagged.every(({ event: e, checked }) => e.pubkey === author && e.kind === ACTION && (checked || verify(e)))
    // Once per spawn: nothing of the author's older than it on the relay. A chain before a respawn may hold namings
    // the relay still gives, which this chain does not: then the pages are read, as ever. Any action but the spawn
    // counts: the asker may hand back an action that names no key as its id and time alone (AskRelay), and one forged
    // only sends this check to the pages.
    if (chain && usable && !chain.spawnKnownFirst) {
      const older = await ask({ kinds: [ACTION], authors: [author], until: chain.spawnAt, limit: 2 })
      usable = !older.trouble && !older.events.some((e) => e.id !== chain.spawnId)
      if (usable) more.noteFirstSpawn?.(chain.spawnId)
    }
    if (chain && usable) {
      // Newest first, as a relay's pages come.
      const events = chain.tagged.map((t) => t.event).filter(namesOrRetires).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      // As a read to the start leaves it: its floor the spawn, and its pages counted with the last, which found nothing new.
      walk = { tagged: events.map(slim), newest: chain.confirmedAt, floor: chain.spawnAt, floorIds: [chain.spawnId], pages: Math.min(NAMING_PAGES, Math.ceil(chain.confirmedLength / NAMING_PAGE) + 1), start: true, checkedTo: chain.confirmedAt, voids: walk.voids, relook: walk.relook }
      fromLocal = true
    }
  }
  const nowSec = more.nowS ?? Math.floor(Date.now() / 1000)
  /** Keys looked for a late naming in this check (a walk kept to the first action): void when not found near first use. */
  const relooking: string[] = []
  const voids = (): Record<string, number> => (walk.voids ??= {})
  /** Void on a read to the first action less than RELOOK_S ago, and named nowhere in the walk since. */
  const stillVoid = (k: string): boolean => { const v = walk.voids?.[k]; return v !== undefined && nowSec - v < RELOOK_S }
  /** One look for a late naming, within the author's RELOOK_KEYS a RELOOK_WINDOW_S: true when there is room (and it is counted). */
  const relookRoom = (): boolean => {
    const r = (walk.relook ??= { at: 0, n: 0 })
    if (nowSec - r.at >= RELOOK_WINDOW_S) { r.at = nowSec; r.n = 0 }
    if (r.n >= RELOOK_KEYS) return false
    r.n++
    return true
  }
  /**
   * The walk was read from nothing in this check (none kept, or the one kept let go): reaching the start, it holds every
   * action on the relay now. Not the own chain: what this device holds is not all the relay holds (a naming from another
   * device that reached the relay late), so a key it names nowhere is looked for near first use once, as on a kept walk.
   */
  let readAfresh = !kept && !fromLocal
  const keep = (events: NostrEvent[]): void => {
    const have = new Set(walk.tagged.map((e) => e.id))
    for (const e of own(events.filter((e2) => !have.has(e2.id)))) { walk.tagged.push(e); have.add(e.id) }
  }
  let caughtUp = false
  /** The walk was brought up to now in this check (more.upToDate, once it is kept). */
  let current = false
  /**
   * What the author did since the walk's newest second, newest first, into the walk; when due, since CATCH_UP_OVERLAP_S
   * before the newest second of the last due catch-up. When there was more since than the pages hold, what was kept no
   * longer joins up with now: the walk starts afresh. The first page holds the newest action read, at least: when it
   * is empty the relay is asked for the author's newest action once, and one dated up to the walk's newest second
   * means nothing is new (that action is gone from the relay); none at all is taken as trouble. False when the relay
   * could not answer.
   */
  const catchUp = async (due: boolean): Promise<boolean> => {
    caughtUp = true
    const since = due ? (walk.checkedTo ?? walk.newest!) - CATCH_UP_OVERLAP_S : walk.newest!
    let until: number | undefined
    let caught = false
    let newest = walk.newest!
    const ids = new Set<string>()
    for (let page = 0; page < NAMING_PAGES; page++) {
      const got = await ask({ kinds: [ACTION], authors: [author], limit: NAMING_PAGE, since, ...(until !== undefined ? { until } : {}) })
      if (got.trouble) return false
      const fresh = got.events.filter((e) => !ids.has(e.id))
      for (const e of fresh) ids.add(e.id)
      keep(fresh)
      // The own chain is held to its confirmed action, which the relay has: nothing since it is nothing new, without
      // asking for the newest action. Read on until a page brings nothing new, as ever: a relay that fills pages short of
      // the limit must not cut what is read.
      if (fromLocal && fresh.length === 0 && page === 0) { caught = true; break }
      if (fresh.length === 0 && page === 0) {
        const last = await ask({ kinds: [ACTION], authors: [author], limit: 1 })
        if (last.trouble || !last.events.some((e) => e.created_at <= walk.newest!)) return false
        caught = true
        break
      }
      if (fresh.length === 0) { caught = true; break }
      newest = Math.max(newest, ...timesUpToNow(got.events))
      until = Math.min(...got.events.map((e) => e.created_at))
    }
    if (!caught) { walk = freshWalk(walk); readAfresh = true }
    else {
      walk.newest = newest
      if (due) walk.checkedTo = newest
      current = true
    }
    return true
  }
  // The own chain brought up to now: more since its head than the pages hold reads as the relay path does, afresh.
  if (fromLocal) {
    if (!await catchUp(true)) return out
    if (!current) fromLocal = false
  }
  for (const k of keys) if (rVoid(k)) out.set(k, 'void')
  // Due (more.refresh): the walk is brought up to now first, and the namings kept are judged with what it then holds.
  // The walk is kept for the whole visit, so only what is new is read: a retirement without its R tag dated before
  // the newest second kept is missed (ONOSENDAI writes R on every retirement since #927).
  // The own chain is a walk read afresh in this check: the namings kept are trusted as on one (below).
  let trustNamed = !(fromLocal && more.refresh)
  if (more.refresh && !fromLocal) {
    if (walk.newest !== null && !await catchUp(true)) return out
    // A short history (SHORT_REREAD_PAGES or fewer, read or to be read to the author's first action), with a key asked
    // for that it holds no naming of and none is kept for: read afresh this once. A naming that reached the relay long
    // after its date (a move held offline, then sent) lies inside what the walk read already, older than any catch-up
    // reads, and the key would read void at the start; so it is found within ten minutes, as when the pages were let go.
    const short = !walk.capped && walk.pages <= SHORT_REREAD_PAGES && (walk.start || walk.pages < NAMING_PAGES)
    // A key found void by a read to the start less than RELOOK_S ago is not one: it is void for the visit. A read afresh
    // is a look for a late naming, within the author's RELOOK_KEYS a window.
    if (short && keys.some((k) => !rVoid(k) && !stillVoid(k) && !named?.has(`${author}|${k}`) && !walk.tagged.some((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))) && relookRoom()) { walk = freshWalk(walk); readAfresh = true }
    trustNamed = walk.newest !== null
  }
  // TV ('before') takes a naming on the retirements the R index gives; the game judges it with the walk kept too, so
  // a retirement by name, or an `all` after it, read there without its R tag still counts.
  const judgedWith = more.nearFirstUse === 'before' ? retirements : [...retirements, ...walk.tagged]
  /** Keys with a naming kept that does not make them valid on what is in hand (an `all` after it, or a retirement by name in the pages): decided below. */
  const namedBeforeAll = new Map<string, number>()
  let left = keys.filter((k) => {
    if (rVoid(k) || out.has(k)) return false
    const at = trustNamed ? named?.get(`${author}|${k}`) : undefined
    if (at !== undefined && builderKeyValid(k, [...judgedWith, { created_at: at, tags: [['builder', k]] }])) { out.set(k, 'valid'); return false }
    if (at !== undefined) namedBeforeAll.set(k, at)
    return true
  })
  // Where each key was in use: the author's actions just before it, read
  // back a few pages, first from the key's oldest layer on the relay (found
  // by its own pubkey, one small question), then from the caller's hint.
  // `from` is what is in hand already (judged with what is read here);
  // `decide` says what a naming found there makes of the key: true when
  // decided (out and `named` set), false to read on, 'stop' to leave it
  // unknown and read no further for it (older actions cannot change it).
  // False when the relay could not answer. `done` is filled with the keys
  // whose read ran to its end (or was stopped): asking again soon reads the
  // same. A key left out by NEAR_KEYS_MAX or by the budget is not in it.
  const lookNear = async (from: NostrEvent[], decide: (k: string, near: NostrEvent[]) => boolean | 'stop', done: Set<string>): Promise<boolean> => {
    const near: NostrEvent[] = [...from]
    const nearIds = new Set(near.map((e) => e.id))
    const points = new Map<string, Array<{ at: number; pages: number; newest: boolean }>>()
    const stopped = new Set<string>()
    const reading = (k: string): boolean => left.includes(k) && !stopped.has(k)
    // TV looks near first use for every key, as it did before the game did (#1054); the game for NEAR_KEYS_MAX.
    const looked = more.nearFirstUse === 'after' ? left.slice(0, NEAR_KEYS_MAX) : [...left]
    const lookedSet = new Set(looked)
    /**
     * Where a key was in use, with the pages read back from each: its oldest layer on the relay and its hint (KeyHints:
     * worked out now, for this key alone; one that cannot be is no hint), the earlier first (in the game, NEAR_FAR_PAGES
     * from the earliest); and first of all its newest layer, NEWEST_PAGES back, when that lies past what those reads cover.
     */
    const pointsOf = async (k: string, withHint = true): Promise<Array<{ at: number; pages: number; newest: boolean }> | 'trouble'> => {
      // A key that is not 64-hex signs no layer, and the relay may refuse it as an author.
      const span = hex.includes(k) ? await layerSpanOf(ask, k) : null
      if (span === 'trouble') return 'trouble'
      // No hint worked out for a key only its newest layer can still be read for (the far budget spent): it may open a big layer.
      const hint = !withHint ? undefined : typeof more.hints === 'function' ? (await more.hints([k]).catch(() => new Map<string, number>())).get(k) : more.hints?.get(k)
      // The earlier first: it is the nearer the naming.
      const early = [...new Set([span?.oldest, hint].filter((t): t is number => typeof t === 'number'))].sort((a, b) => a - b)
      const out = early.map((at, i) => ({ at, pages: more.nearFirstUse === 'after' && i === 0 ? NEAR_FAR_PAGES : HINT_PAGES, newest: false }))
      // The newest layer first: a writer names its key again as it builds, so the naming is nearest there, and a few pages
      // find it before the twenty from the oldest are read (NEWEST_PAGES, a budget of its own).
      if (span && early.every((at) => span.newest > at + HINT_AFTER_S)) out.unshift({ at: span.newest, pages: NEWEST_PAGES, newest: true })
      return out
    }
    // TV: every key's points first, as before.
    if (more.nearFirstUse !== 'after') {
      for (const k of looked) {
        const p = await pointsOf(k)
        if (p === 'trouble') return false
        points.set(k, p)
      }
    }
    // In the game the earliest point is read further back (NEAR_FAR_PAGES), and every page counts against one budget.
    let spent = 0
    let spentNewest = 0
    const budget = (): boolean => more.nearFirstUse !== 'after' || spent < NEAR_PAGES_MAX
    const newestBudget = (): boolean => more.nearFirstUse !== 'after' || spentNewest < NEWEST_PAGES_MAX
    for (const k of looked) {
      // Decided already by what was read for another key.
      if (!reading(k)) { done.add(k); continue }
      // In the game a key's oldest layer and hint are asked only once the budget has room to read for it: a key it
      // never reaches costs nothing (its hint may open a layer of up to LAYER_MAX_BYTES). The newest layers' reads have a
      // budget of their own, so the far reads of the keys before never starve them: past the far budget a key costs one
      // question for its layers (never its hint), and its newest layer is read if it has one past its oldest.
      if (!budget() && !newestBudget()) break
      if (!points.has(k)) {
        const p = await pointsOf(k, budget())
        if (p === 'trouble') return false
        points.set(k, p)
      }
      let cut = false
      for (const { at: point, pages, newest } of points.get(k)!) {
        if (!reading(k)) break
        let until = point + HINT_AFTER_S
        for (let page = 0; page < pages && reading(k); page++) {
          if (newest ? !newestBudget() : !budget()) { cut = true; break }
          if (newest) spentNewest++
          else spent++
          const got = await ask({ kinds: [ACTION], authors: [author], limit: HINT_PAGE, until })
          if (got.trouble) return false
          const fresh = got.events.filter((e) => !nearIds.has(e.id))
          for (const e of fresh) nearIds.add(e.id)
          near.push(...own(fresh))
          left = left.filter((k2) => {
            if (!lookedSet.has(k2) || stopped.has(k2) || !near.some((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k2))) return true
            const d = decide(k2, near)
            if (d === 'stop') stopped.add(k2)
            return d !== true
          })
          // Nothing new. In the game, a full page of actions read already for another key is read past, not taken
          // for the start of the author's history (#1054's rule, kept for TV): only a short page ends the read.
          if (fresh.length === 0 && (more.nearFirstUse !== 'after' || got.events.length < HINT_PAGE)) break
          until = Math.min(...got.events.map((e) => e.created_at))
        }
        if (cut) break
      }
      // Cut by a budget: not read to its end (asked again soon, `skipped`); the next key may still have its newest layer read.
      if (cut) continue
      done.add(k)
    }
    return true
  }
  /** A key named in `events` after every `all` there: valid, and its newest naming kept. */
  const validOn = (k: string, events: NostrEvent[]): boolean => {
    if (!builderKeyValid(k, events)) return false
    const namings = events.filter((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))
    const at = Math.max(...namings.map((e) => e.created_at))
    named?.set(`${author}|${k}`, Math.max(named.get(`${author}|${k}`) ?? 0, at))
    out.set(k, 'valid')
    noteFound(k, namings)
    return true
  }
  // TV: a naming found near first use makes the key valid when it is later
  // than every `all` retirement (all of which are in hand, by the R index);
  // one found before an `all` says nothing about a later naming, so that key
  // is left to the pages from the newest below. Two lists, so an old naming
  // found here never stands in for the newest one there.
  if (more.nearFirstUse === 'before' && left.length) {
    if (!await lookNear(retirements, validOn, new Set())) return out
  }
  // The pages from the newest. A walk kept from an earlier check of this
  // author (`walks`) is brought up to date first, from its newest action
  // forward (catchUp), and then read on from where it stopped: a second key of
  // the same author costs a small page, not the whole walk again (each page of
  // the owner's actions is about 4 MB; 2026-12-02).
  /** Decide the keys a naming or a retirement by name in hand decides: newest naming first, as read. */
  const decide = (): void => {
    const inHand = [...retirements, ...walk.tagged]
    left = left.filter((k) => {
      // A key retired by name (here without its R tag) is void whenever it was named.
      if (walk.tagged.some((e) => e.tags.some((t) => t[0] === 'builder-retire' && t[1] === k))) { out.set(k, 'void'); return false }
      const namings = walk.tagged.filter((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))
      if (namings.length === 0) return true
      named?.set(`${author}|${k}`, Math.max(...namings.map((e) => e.created_at)))
      const valid = builderKeyValid(k, inHand)
      out.set(k, valid ? 'valid' : 'void')
      if (valid) noteFound(k, namings)
      return false
    })
  }
  if (!caughtUp && walk.newest !== null && left.length && !await catchUp(false)) return out
  decide()
  // In the game, a key named (as kept) before an `all` that lies inside the pages, and not named again in them: a
  // naming after that `all` would be in the pages too, so it is void without reading further back. Every key of an
  // author who retired them all with R once had its pages near first use read again on every check, a minute apart.
  if (more.nearFirstUse === 'after' && namedBeforeAll.size && walk.floor !== null) {
    let lastAllRead: number | null = null
    for (const e of [...retirements, ...walk.tagged]) if (e.tags.some((t) => t[0] === 'builder-retire' && t[1] === 'all')) lastAllRead = Math.max(lastAllRead ?? 0, e.created_at)
    const floor = walk.floor
    left = left.filter((k) => {
      const at = namedBeforeAll.get(k)
      if (at === undefined || lastAllRead === null || lastAllRead < floor || lastAllRead < at) return true
      out.set(k, 'void')
      return false
    })
  }
  while (left.length && !walk.start && !walk.capped && walk.pages < NAMING_PAGES) {
    const fromNow = walk.floor === null
    const got = await ask({ kinds: [ACTION], authors: [author], limit: NAMING_PAGE, ...(walk.floor !== null ? { until: walk.floor } : {}) })
    if (got.trouble) return out
    if (fromNow) { current = true; walk.checkedTo = undefined }
    // A page may end inside a second: the next asks from that second again, and what was seen there is skipped.
    const atFloor = new Set(walk.floorIds)
    const fresh = got.events.filter((e) => !atFloor.has(e.id))
    keep(fresh)
    walk.pages++
    // Nothing new: there are no more actions, so a key not named by now never was.
    if (fresh.length === 0) { walk.start = true; break }
    const times = timesUpToNow(got.events)
    if (times.length) walk.newest = Math.max(walk.newest ?? -Infinity, ...times)
    const floor = Math.min(...got.events.map((e) => e.created_at))
    walk.floorIds = [...(floor === walk.floor ? walk.floorIds : []), ...got.events.filter((e) => e.created_at === floor).map((e) => e.id)]
    walk.floor = floor
    decide()
  }
  // Kept small for later checks (capWalk); this check goes on with everything it read. Not kept without a newest
  // second (no actions, or none dated up to the horizon): it could never catch up, and a key named later would read
  // void on a walk that reached the start.
  // Deleted first either way, so a walk set again goes to the end and the ones let go at the cap (KeyChecks) are those
  // checked longest ago.
  more.walks?.delete(author)
  if (walk.newest !== null) {
    // Read from now in this check: due again from its newest second.
    walk.checkedTo ??= walk.newest
    more.walks?.set(author, capWalk(walk))
    if (current) more.upToDate?.add(author)
  }
  // Read to the start in this check: a key it holds no naming of was never named, and is void for the visit (`voids`):
  // later checks start from the walk kept, and read nothing again for it until RELOOK_S on. A naming of it in a catch-up
  // makes it valid first (decide). A walk kept from an earlier check that reached the start holds every action up to its
  // catch-ups, but not one that reached the relay late, dated before what a catch-up reads (a move held offline, then
  // sent): in the game a key not found void lately is looked for near first use once, within the author's RELOOK_KEYS a
  // window, and void when not found there; one over that room is void now and looked for in a later window. Never left
  // unknown: an unknown key of an author holds that author's publishes in the chunk (store/terrainShare.ts), and a
  // throwaway key claiming an author would hold them (reviews of #1094).
  if (walk.start) {
    if (readAfresh || more.nearFirstUse !== 'after') {
      for (const k of left) { out.set(k, 'void'); voids()[k] = nowSec }
      return out
    }
    // Keys never looked for first, then those looked for over RELOOK_S ago: a flood of throwaway keys due again each
    // hour never takes the room from a key not looked for yet. One over the room is void now, and still first in a
    // later window (nothing is noted of it).
    const order = [...left].sort((a, b) => Number(walk.voids?.[a] !== undefined) - Number(walk.voids?.[b] !== undefined))
    for (const k of order) {
      if (stillVoid(k)) { out.set(k, 'void'); continue }
      if (relookRoom()) { relooking.push(k); continue }
      out.set(k, 'void')
    }
    left = relooking
    if (!left.length) return out
  }
  const seen: NostrEvent[] = [...retirements, ...walk.tagged]
  /** The oldest second the pages from the newest reached (they hold every action after it). */
  const floor = walk.floor
  // In-game: the keys the pages could not reach, looked for near first use
  // and judged with everything the pages held. Their newest naming is older
  // than the pages (none was in them), so a naming found there is valid when
  // it is later than every `all` read. When an `all` came after it inside
  // the pages, the key is void: a naming after that `all` would be in the
  // pages too. When the `all` lies older than the pages, a later naming may
  // be in the stretch between the two reads, so the key stays unknown.
  if (more.nearFirstUse === 'after' && left.length && floor !== null) {
    const pagesFloor = floor
    const nearDone = new Set<string>()
    const decided = await lookNear(seen, (k, near) => {
      if (validOn(k, near)) return true
      if (near.some((e) => e.tags.some((t) => t[0] === 'builder-retire' && t[1] === k))) { out.set(k, 'void'); return true }
      let lastAll: number | null = null
      for (const e of near) if (e.tags.some((t) => t[0] === 'builder-retire' && t[1] === 'all')) lastAll = Math.max(lastAll ?? 0, e.created_at)
      if (lastAll !== null && lastAll > pagesFloor) { out.set(k, 'void'); return true }
      // Named before an `all`, which lies older than the pages: older actions cannot make it valid. Unknown; read no further.
      return lastAll !== null ? 'stop' : false
    }, nearDone)
    if (!decided) return out
    // Looked for a late naming and not found near first use: void for the visit, as on a read to the start.
    if (relooking.length) {
      for (const k of relooking) {
        if (!out.has(k)) { out.set(k, 'void'); voids()[k] = nowSec } else if (out.get(k) === 'valid') delete voids()[k]
      }
      return out
    }
    // Keys near first use did not read to the end (NEAR_KEYS_MAX, the budget) are free to be asked again at once.
    for (const k of left) if (!nearDone.has(k)) more.skipped?.add(k)
    left = left.filter((k) => nearDone.has(k))
  }
  // Past the pages (and near first use) with keys still not found: unknown, and a read again now would read the same pages.
  for (const k of left) more.exhausted?.add(k)
  return out
}

/** No date a layer gives is taken as a hint before v2 began (lib/tv/tape.ts V2_EPOCH; repeated here, as tape.ts imports this module's neighbours). */
const V2_EPOCH_S = 1787455607

/**
 * The earliest time a layer says its builder key was in use, a hint for
 * keyStatusOn (KeyStatusMore `hints`): its own `created_at`, or a plane's
 * first survey (`surveyed`) when that is earlier. A layer keeps only its
 * newest version, so its `created_at` can be days after the key was named,
 * thousands of the author's actions later; a survey's date stays where the
 * build began. Opens the layer with its chunk's region key (`regionKey`);
 * one that does not open gives its `created_at`. Only where to look: the key
 * counts only on a naming the author signed.
 */
export async function layerFirstUse(ev: NostrEvent, regionKey: Uint8Array): Promise<number> {
  let at = ev.created_at
  const enc = layerShape(ev)?.encrypted
  const text = enc ? await decryptForRegion(regionKey, enc).catch(() => null) : null
  const plain = text ? parsePlaintext(text) : null
  for (const pl of plain?.planes ?? []) {
    const s1 = (pl as { surveyed?: unknown }).surveyed
    if ((pl as { survey?: unknown }).survey === true && Number.isInteger(s1) && (s1 as number) >= V2_EPOCH_S && (s1 as number) < at) at = s1 as number
  }
  return at
}

/** How long a key left unknown past the pages is not read for again (ms): its pages are megabytes, and reading them again soon finds the same. */
export const DEEP_UNKNOWN_MS = 10 * 60_000

/** How the in-game viewer checks keys (store/terrainShareLive.ts): near first use after the pages, and each author's pages brought up to date every ten minutes. */
export const IN_GAME_KEY_CHECKS = { nearFirstUse: 'after', catchUpMs: 10 * 60_000 } as const

/**
 * keyStatusOn with what one viewer remembers between checks: each key's
 * newest naming found (`named`), each author's pages from the newest
 * (`walks`, so another key of the same author is checked from what was read
 * plus what is new), and the keys whose naming lay past every
 * page read, not read for again for DEEP_UNKNOWN_MS (reported unknown
 * meanwhile). `catchUpMs`: bring an author's pages up to date this often
 * before the namings kept for them are trusted (KeyStatusMore `refresh`), so
 * a naming or a retirement written since without its R tag counts (the
 * in-game viewer); never when left out (TV). Until 2026-12-03 the game let
 * the namings and pages go every ten minutes instead, and read the newest
 * 10,000 of a long-chain author's moves again (about 100 MB of the owner's)
 * only to find such a retirement.
 */
/**
 * Where a viewer keeps the namings it found between visits (lib/terrain/namingMemory.ts: IndexedDB, per npub). `get`
 * answers the ones it holds for some of an author's keys (and nothing, never throwing, when it cannot); `put` keeps one
 * found or confirmed; `forget` lets one go (missing, not right, or the key void).
 */
export interface NamingMemory {
  get(author: string, keys: string[]): Promise<Map<string, RememberedNaming>>
  put(author: string, key: string, naming: RememberedNaming): void
  forget(author: string, key: string): void
}

export class KeyChecks {
  private named = new Map<string, number>()
  private deepUnknown = new Map<string, number>()
  private walks = new Map<string, AuthorWalk>()
  /** When each author's pages were last brought up to now (ms, `now`). */
  private caughtUpAt = new Map<string, number>()
  /** Spawns found to begin their author's history in this visit (KeyStatusMore `noteFirstSpawn`), for when the store's note is not read back yet. */
  private spawnsSeen = new Set<string>()
  /** Keys whose remembered naming last failed to settle them, and when (ms): kept to DEEP_UNKNOWN_MS like any other then. */
  private rememberedFailed = new Map<string, number>()

  /**
   * `nowS`: the clock the actions' dates are held to (KeyStatusMore `nowS`), when not this device's. `ownChain`: the
   * author's own chain when it is the signed-in player's and kept whole on this device (KeyStatusMore `ownChain`), and
   * `noteFirstSpawn` where a spawn found to begin its author's history is kept (remembered for the visit here too).
   */
  constructor(private o: { verify: (e: NostrEvent) => boolean; nearFirstUse: 'before' | 'after'; catchUpMs?: number; now?: () => number; nowS?: () => number; ownChain?: (author: string) => Promise<OwnChain | null>; noteFirstSpawn?: (author: string, spawnId: string) => void; memory?: NamingMemory }) {}

  private now(): number {
    return this.o.now ? this.o.now() : Date.now()
  }

  /** Some of an author's keys' status, asked through `ask`, with where each was in use (`hints`, unix s); `skipped` as KeyStatusMore says. */
  async status(ask: AskRelay, author: string, keys: string[], hints?: KeyHints, skipped?: Set<string>): Promise<Map<string, KeyStatus>> {
    const now = this.now()
    const caught = this.caughtUpAt.get(author)
    const refresh = this.o.catchUpMs !== undefined && (caught === undefined || now - caught > this.o.catchUpMs)
    const out = new Map<string, KeyStatus>()
    // The namings found on an earlier visit (NamingMemory): each checked again by id, beside the retirements (KeyStatusMore `remembered`).
    const memory = this.o.memory
    const remembered = memory ? await memory.get(author, keys).catch(() => new Map<string, RememberedNaming>()) : new Map<string, RememberedNaming>()
    const ask1 = keys.filter((k) => {
      const at = this.deepUnknown.get(`${author}|${k}`)
      // A key with a naming remembered is asked for (one request settles it), unless that failed lately: then the deep
      // walk it fell back to is not run again before DEEP_UNKNOWN_MS either.
      const failed = this.rememberedFailed.get(`${author}|${k}`)
      const tryRemembered = remembered.has(k) && !(failed !== undefined && now - failed < DEEP_UNKNOWN_MS)
      if (at !== undefined && now - at < DEEP_UNKNOWN_MS && !tryRemembered) { out.set(k, 'unknown'); return false }
      return true
    })
    if (ask1.length === 0) return out
    const found = new Map<string, RememberedNaming>()
    const forget = new Set<string>()
    const exhausted = new Set<string>()
    const upToDate = new Set<string>()
    const ownChain = this.o.ownChain
    const seen = this.spawnsSeen
    const own = ownChain && {
      ownChain: async (): Promise<OwnChain | null> => { const c = await ownChain(author); return c && !c.spawnKnownFirst && seen.has(c.spawnId) ? { ...c, spawnKnownFirst: true } : c },
      noteFirstSpawn: (id: string): void => { seen.add(id); this.o.noteFirstSpawn?.(author, id) },
    }
    const mem = memory ? { remembered, found, forget } : {}
    for (const [k, st] of await keyStatusOn(ask, author, ask1, this.o.verify, this.named, { hints, exhausted, skipped, nearFirstUse: this.o.nearFirstUse, walks: this.walks, refresh, upToDate, ...(this.o.nowS ? { nowS: this.o.nowS() } : {}), ...(own || {}), ...mem })) out.set(k, st)
    if (memory) {
      for (const [k, n] of found) { memory.put(author, k, n); this.deepUnknown.delete(`${author}|${k}`); this.rememberedFailed.delete(`${author}|${k}`) }
      for (const k of ask1) {
        if (!remembered.has(k) || found.has(k)) continue
        // It could not settle the key (a relay that did not answer is no failure: tried again, by id, next time).
        if (forget.has(k)) this.rememberedFailed.set(`${author}|${k}`, now)
        if (forget.has(k) || out.get(k) === 'void') memory.forget(author, k)
      }
    }
    for (const k of exhausted) this.deepUnknown.set(`${author}|${k}`, now)
    if (upToDate.has(author)) { this.caughtUpAt.delete(author); this.caughtUpAt.set(author, now) }
    while (this.named.size > 2000) this.named.delete(this.named.keys().next().value as string)
    while (this.walks.size > 200) this.walks.delete(this.walks.keys().next().value as string)
    while (this.deepUnknown.size > 2000) this.deepUnknown.delete(this.deepUnknown.keys().next().value as string)
    while (this.rememberedFailed.size > 2000) this.rememberedFailed.delete(this.rememberedFailed.keys().next().value as string)
    while (this.caughtUpAt.size > 2000) this.caughtUpAt.delete(this.caughtUpAt.keys().next().value as string)
    return out
  }
}
