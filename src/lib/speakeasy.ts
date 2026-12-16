/**
 * speakeasy.ts - the speakeasies where a speakeasy's relay places your chain
 * (speakeasy step 7, relay-speakeasies design, 2026-11-04; SPEAKEASY MODE,
 * 2026-12-12).
 *
 * A speakeasy is a paid, location-gated relay on the canonical relay's host:
 * wss://relay.onosendai.tech/C/<region> (the owner, 2026-11-09: the same
 * /C/ path as www.onosendai.tech/C/<region>); a bought name also answers at
 * /<name>, but discovery never lists that as the url. Only an AUTHed pubkey whose
 * chain the relay places inside the region (the last point of the published
 * chain its verifier accepts: lib/relayPlacement.ts) may read or write there. The region
 * is exactly the /C/ prefix form (coordRoute.ts, ruling D7): every coordinate
 * whose 64 hex start with it, in both planes.
 *
 * The relay says which speakeasies hold a coordinate:
 * GET <https base>/.well-known/cyberspace-speakeasies?coord=<64 hex> answers
 * 200 with {"speakeasies":[{region, name, url, created_at}]}, longest prefix
 * first, and 400 for a bad coord.
 *
 * Asked when the placement settles in another cell of CACHE_PREFIX_HEX, never
 * per frame: a change of coordinate waits DEBOUNCE_MS to settle, and each
 * cell's answer is kept for a while. A placement settling on a new place
 * inside a cell already asked is asked about once more, at most once every
 * REASK_MS for that cell, so a speakeasy smaller than a cell is seen when you
 * hop into it. A failure shows nothing and says nothing.
 *
 * Only a coordinate already on the relays is ever sent: where the relay
 * places the published part of your chain (hooks/useRelayPlacement.ts), and
 * only while LIVE. A move kept on this device, held, or waiting to go out is
 * never told to anyone.
 */

import type { NostrEvent } from './events'
import { unsentOf } from './unsent'
import { DEFAULT_RELAY, normalizeRelay } from '../store/useRelays'
import { prefixRegion } from './coordRoute'
import { formatCellSize } from 'sno-core/scale'

/** One speakeasy as the relay lists it. */
export interface Speakeasy {
  /** The region, normalized: 1 to 64 lowercase hex, a prefix of the coordinate asked. */
  region: string
  /** The name bought for it (ruling D3's form), or null. */
  name: string | null
  /** The relay address: exactly wss://<relay host>/C/<region>. */
  url: string
  created_at: number
}

/**
 * How many leading hex characters name a cached cell: 33, a cube whose side
 * is 2^41 gibsons (256 m at 2^33 to the meter). A move into another cell asks
 * again. Every speakeasy of CACHE_PREFIX_HEX hex or fewer holds the whole
 * cell, so one answer lists it for anywhere in it; a smaller one is listed
 * only for a coordinate it holds, so a place settling on a new spot in the
 * cell is asked about again (REASK_MS), and what that answer adds is kept with
 * the cell's. One you walk out of is dropped at once (inRegion).
 */
export const CACHE_PREFIX_HEX = 33
/**
 * The least time between two asks for one cell when the place settles on a new
 * place inside it (for a speakeasy smaller than a cell). A place waiting for
 * its turn is asked when the time is up, if the place is still there; standing
 * still asks nothing.
 */
export const REASK_MS = 15_000
/** Places remembered as asked in one cell; past this the cell is asked about anew. */
const MAX_ASKED = 64
/** How long a place must stay in a new cell before it is asked about. */
export const DEBOUNCE_MS = 2000
/** How long a cell's answer is kept. */
export const ANSWER_TTL_MS = 10 * 60_000
/** How long a failed ask counts as "none here" before the cell is asked again. */
export const FAILURE_TTL_MS = 60_000
/** How long one ask may take before it counts as a failure, so a hung answer cannot hold a cell. */
export const FETCH_TIMEOUT_MS = 10_000
/** Cells kept at once; the oldest goes first. */
const MAX_CELLS = 64

const COORD = /^[0-9a-f]{64}$/
const REGION = /^[0-9a-f]{1,64}$/
/** A speakeasy name (ruling D3): lowercase letters, digits and dashes, 3 to 40. */
const NAME = /^[a-z0-9-]{3,40}$/

/** The last answer of ownPublishedLength, and what it was for. */
let lastOwn: { chain: ReadonlyArray<{ id: string }>; events: readonly NostrEvent[]; published: Readonly<Record<string, string>>; n: number } | null = null

/**
 * publishedLength for the store's own chain, read off its kept backlog
 * (lib/unsent.ts) rather than every action from the spawn: it runs in a
 * selector, at every change of the store, several times a WALK step. The
 * same answer: the first action not on a relay is the first of `chain` among
 * the unsent events, found from the newest end. An unsent event that is not
 * on the chain (a held branch of a fork) makes that walk the whole chain, so
 * the answer is kept for the same chain, events and published map, and a
 * change of anything else in the store reads nothing.
 */
export function ownPublishedLength(chain: ReadonlyArray<{ id: string }>, events: readonly NostrEvent[], published: Readonly<Record<string, string>>): number {
  if (lastOwn && lastOwn.chain === chain && lastOwn.events === events && lastOwn.published === published) return lastOwn.n
  const unsent = unsentOf(events, published)
  let n = chain.length
  if (unsent.length > 0) {
    const left = new Set(unsent.map((e) => e.id))
    for (let i = chain.length - 1; i >= 0 && left.size > 0; i--) if (left.delete(chain[i].id)) n = i
  }
  lastOwn = { chain, events, published, n }
  return n
}

/** How many actions from the spawn the relays took, every one of them: the published part of a chain. */
export function publishedLength(chain: ReadonlyArray<{ id: string }>, published: Readonly<Record<string, string>>): number {
  let n = 0
  while (n < chain.length && published[chain[n].id] === 'ok') n++
  return n
}

/** The relay's web address, from DEFAULT_RELAY: wss://host becomes https://host. */
export function speakeasyBase(relay: string = DEFAULT_RELAY): string {
  return relay.replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '')
}

/** The discovery URL for one coordinate. */
export function lookupUrl(coord: string, base: string = speakeasyBase()): string {
  return `${base}/.well-known/cyberspace-speakeasies?coord=${coord}`
}

/** What a speakeasy is called on screen: its name, or its region shortened. */
export function speakeasyLabel(s: Speakeasy): string {
  if (s.name) return s.name
  return s.region.length > 12 ? `${s.region.slice(0, 6)}…${s.region.slice(-4)}` : s.region
}

/**
 * How big the speakeasy's region is, on screen: the side of the box its /C/
 * prefix fixes (coordRoute prefixRegion, the shared prefix math), its longest
 * axis where the three differ by a bit. A full 64 hex region is one gibson.
 */
export function speakeasySize(s: Pick<Speakeasy, 'region'>): string {
  return formatCellSize(s.region.length >= 64 ? 0 : prefixRegion(s.region).maxHeight)
}

/** Whether the coordinate is inside the speakeasy's region. */
export function inRegion(s: Pick<Speakeasy, 'region'>, coord: string): boolean {
  return coord.startsWith(s.region)
}

/**
 * The relay's answer, read strictly: null when it is not the contract's shape
 * at all, else the entries that hold up, longest region first, one per url.
 * An entry is dropped when its region is not hex, is not a prefix of `coord`,
 * or its url is not exactly wss://<relay host>/C/<region>, with a capital C:
 * entering a speakeasy (store/speakeasyMode.ts) uses that url as its relay, and the relay always lists
 * public_url/C/<region> (the owner, 2026-11-09). A /<name> path, a bare
 * /<region>, a lowercase /c/ or the bare host (the default relay) is dropped.
 * A name not in ruling D3's form is shown as the short region.
 */
export function parseSpeakeasies(body: unknown, coord: string, base: string = speakeasyBase()): Speakeasy[] | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { speakeasies?: unknown }).speakeasies)) return null
  let origin: string
  try {
    const u = new URL(base)
    origin = `${u.protocol === 'http:' ? 'ws:' : 'wss:'}//${u.host}`
  } catch { return null }
  const out: Speakeasy[] = []
  const seen = new Set<string>()
  for (const raw of (body as { speakeasies: unknown[] }).speakeasies) {
    if (!raw || typeof raw !== 'object') continue
    const e = raw as Record<string, unknown>
    if (typeof e.region !== 'string' || !REGION.test(e.region) || !coord.startsWith(e.region)) continue
    if (e.name !== null && e.name !== undefined && typeof e.name !== 'string') continue
    if (typeof e.created_at !== 'number' || !Number.isFinite(e.created_at)) continue
    if (typeof e.url !== 'string') continue
    const url = normalizeRelay(e.url)
    if (url !== `${origin}/C/${e.region}` || seen.has(url)) continue
    seen.add(url)
    const name = typeof e.name === 'string' && NAME.test(e.name) ? e.name : null
    out.push({ region: e.region, name, url, created_at: e.created_at })
  }
  return out.sort((a, b) => b.region.length - a.region.length)
}

/**
 * Ask the relay about one coordinate. Null on any failure: no answer, a 400, a
 * bad payload, or no full answer within FETCH_TIMEOUT_MS. The time limit is
 * this module's own timer (not AbortSignal.timeout), so it aborts the request
 * and also gives up on a fetch that ignores the abort.
 */
export async function fetchSpeakeasies(coord: string, fetchFn: typeof fetch, base: string = speakeasyBase(), timeoutMs: number = FETCH_TIMEOUT_MS): Promise<Speakeasy[] | null> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => { abort.abort(); resolve(null) }, timeoutMs) })
  const asked = (async (): Promise<Speakeasy[] | null> => {
    const res = await fetchFn(lookupUrl(coord, base), { headers: { accept: 'application/json' }, signal: abort.signal })
    if (res.status !== 200) return null
    return parseSpeakeasies(await res.json(), coord, base)
  })().catch(() => null)
  try {
    return await Promise.race([asked, late])
  } finally {
    clearTimeout(timer)
  }
}

export interface SpeakeasyLookupOptions {
  fetchFn: typeof fetch
  base?: string
  now?: () => number
  debounceMs?: number
}

export interface SpeakeasyLookup {
  /** The place moved (or is gone: null). Cheap: call it on every change. */
  update: (coord: string | null) => void
  /** The speakeasies holding the place now, longest region first. */
  current: () => Speakeasy[]
  subscribe: (fn: () => void) => () => void
  /**
   * Someone is looking (the door chip's list is open): while any watch is held, a place
   * that stays put is asked about again when its cell's answer expires.
   * Returns the release.
   */
  watch: () => () => void
}

const NONE: Speakeasy[] = []

/**
 * The lookup: a cache per cell and a debounce. What it shows is always
 * filtered to the place as it stands, so leaving a region is seen at once.
 */
export function createSpeakeasyLookup(opts: SpeakeasyLookupOptions): SpeakeasyLookup {
  const now = opts.now ?? Date.now
  const debounceMs = opts.debounceMs ?? DEBOUNCE_MS
  const base = (): string => opts.base ?? speakeasyBase()
  /** Each cell's answer: what holds it (or places asked in it), until when, when last asked, and which places were. */
  const cells = new Map<string, { list: Speakeasy[]; until: number; at: number; asked: Set<string> }>()
  const asking = new Set<string>()
  const listeners = new Set<() => void>()
  let coord: string | null = null
  let shown: Speakeasy[] = NONE
  let timer: ReturnType<typeof setTimeout> | null = null
  let refresh: ReturnType<typeof setTimeout> | null = null
  let watchers = 0

  const show = (list: Speakeasy[]): void => {
    const next = coord ? list.filter((s) => inRegion(s, coord as string)) : NONE
    if (next.length === shown.length && next.every((s, i) => s.url === shown[i].url)) return
    shown = next.length ? next : NONE
    for (const fn of [...listeners]) fn()
  }

  const freshCell = (cell: string): { list: Speakeasy[]; until: number; at: number; asked: Set<string> } | null => {
    const hit = cells.get(cell)
    if (!hit) return null
    if (hit.until > now()) return hit
    cells.delete(cell)
    return null
  }

  /**
   * The answer for `at` kept for its cell. Over a cell still fresh it is
   * merged: the answer is the whole truth for regions that hold the cell, and
   * the smaller ones earlier answers listed stay (each is shown only where it
   * holds the place). A failure over a fresh cell keeps its last good list.
   * Either way the cell keeps its expiry: only an answer for a cell not held
   * starts one, so a re-ask never stretches a cell's life. Past MAX_ASKED
   * places the asked set starts again from `at`, the list kept.
   */
  const keep = (cell: string, at: string, list: Speakeasy[] | null): void => {
    const was = freshCell(cell)
    let next: Speakeasy[]
    let until: number
    let asked: Set<string>
    if (was) {
      asked = was.asked.size < MAX_ASKED ? new Set(was.asked).add(at) : new Set([at])
      until = was.until
      if (list) {
        const seen = new Set(list.map((s) => s.url))
        next = [...list, ...was.list.filter((s) => s.region.length > CACHE_PREFIX_HEX && !seen.has(s.url))].sort((a, b) => b.region.length - a.region.length)
      } else {
        next = was.list
      }
    } else {
      asked = new Set([at])
      next = list ?? NONE
      until = now() + (list ? ANSWER_TTL_MS : FAILURE_TTL_MS)
    }
    cells.delete(cell)
    cells.set(cell, { list: next.length ? next : NONE, until, at: now(), asked })
    while (cells.size > MAX_CELLS) cells.delete(cells.keys().next().value as string)
  }

  /** While watched, ask the place's cell again the moment its answer expires. */
  const plan = (): void => {
    if (refresh) { clearTimeout(refresh); refresh = null }
    if (!coord || watchers === 0) return
    const hit = cells.get(coord.slice(0, CACHE_PREFIX_HEX))
    if (!hit) return
    refresh = setTimeout(() => { refresh = null; if (coord && watchers > 0) ask(coord) }, Math.max(0, hit.until - now()))
  }

  /**
   * A place in a cell already answered, not itself asked: asked about once
   * it has settled and the cell's turn comes (REASK_MS), if it is still the
   * place then.
   */
  const askAgainLater = (c: string, hit: { at: number; asked: Set<string> }): void => {
    if (hit.asked.has(c)) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; if (coord === c) ask(c, true) }, Math.max(debounceMs, hit.at + REASK_MS - now()))
  }

  /** Ask about `at`; `again`: its cell is fresh, but not for this place. */
  const ask = (at: string, again = false): void => {
    const cell = at.slice(0, CACHE_PREFIX_HEX)
    // One ask per cell at a time: a place that settles meanwhile is asked once this answer lands (below).
    if (asking.has(cell)) return
    const hit = freshCell(cell)
    if (hit && (!again || hit.asked.has(at))) return
    asking.add(cell)
    void fetchSpeakeasies(at, opts.fetchFn, base()).then((list) => {
      asking.delete(cell)
      keep(cell, at, list)
      if (coord && coord.slice(0, CACHE_PREFIX_HEX) === cell) {
        const held = freshCell(cell)
        show(held?.list ?? NONE)
        plan()
        // Moved inside the cell while this was out: that place too, in its turn.
        if (held && coord !== at) askAgainLater(coord, held)
      }
    })
  }

  return {
    update: (next) => {
      const c = next && COORD.test(next) ? next : null
      if (c === coord) return
      coord = c
      if (timer) { clearTimeout(timer); timer = null }
      if (!c) { show(NONE); plan(); return }
      const hit = freshCell(c.slice(0, CACHE_PREFIX_HEX))
      if (hit) {
        show(hit.list)
        plan()
        // A new place in a cell already asked: asked about too once it settles there and the cell's turn comes.
        askAgainLater(c, hit)
        return
      }
      plan()
      // Not asked yet: what was shown stays while it still holds the place.
      show(shown)
      timer = setTimeout(() => { timer = null; if (coord) ask(coord, true) }, debounceMs)
    },
    current: () => shown,
    subscribe: (fn) => {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
    watch: () => {
      watchers++
      plan()
      let held = true
      return () => {
        if (!held) return
        held = false
        watchers--
        plan()
      }
    },
  }
}
