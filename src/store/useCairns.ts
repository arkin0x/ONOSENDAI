/**
 * useCairns.ts: a place's cairn, made and found (lib/cairn.ts; owner,
 * 2026-12-19: "cairns solve the problem. put a cyberspace coordinate into a
 * cairn, get its 6 glyphs, and assume a cairn kind when doing lookups").
 *
 * MAKING ONE (the View panel's CAIRN row, hud/CairnRow.tsx). A place's cairn
 * is kind 1738 with the place's /C/ link on the canonical site as its `r`,
 * signed by your signer. Its id is fixed the moment it is signed, so its 6
 * glyphs are too. One cairn per place and identity: a cairn of yours for the
 * same link, kept on this device or (LIVE) found on the relays, is shown
 * again instead of a new one.
 *   - LIVE: it goes to the relays, the canonical relay and the write relays
 *     your NIP-65 list names, and counts as made once the canonical relay
 *     took it, since that is where lookups find it. One of yours found on
 *     other relays but not on the canonical one is sent there, as it is.
 *   - LOCAL: no relay is asked or told: it is signed and kept on this device,
 *     as moves are, and goes to the relays from the same row once you are
 *     LIVE. Its glyphs are shown, marked LOCAL, and nobody can look them up
 *     until then.
 * Kept on this device per identity (localStorage), newest KEEP_MAX.
 *
 * LOOKING ONE UP (the View panel's GLYPHS, hud/GlyphLookup.tsx, and
 * onosendai.tech/G/<hex>): each relay read is asked for the glyphs' bytes as
 * an id prefix, and a relay where that finds nothing (strfry refuses
 * prefixes, khatru answers nothing) is read for all its cairns, the prefix matched here
 * (lib/cairnLookup.ts). Every match is checked here and listed; nothing opens
 * without a tap. A lookup ends after LOOKUP_MS at most, with what it found;
 * a new one, or clearing the glyphs, stops the one under way.
 */

import { create } from 'zustand'
import type { Filter } from 'nostr-tools'
import type { EventTemplate, NostrEvent } from '../lib/events'
import { CAIRN_KIND, cairnTemplate, parseGlyphRoute, validateCairn } from '../lib/cairn'
import { lookupCairns, verifyFresh, type LookupDeps, type LookupResult, type PrefixAnswer } from '../lib/cairnLookup'
import { CYBERSPACE_RELAY, publishMany, queryEachAt, queryEachUncheckedAt, readRelaySet, relaySet, subscribeOne, type PublishResult } from '../lib/relay'
import { GENERAL_RELAYS } from '../lib/contacts'
import { RELAY_LIST_KIND } from '../lib/inbox'
import { writeRelaysOf } from '../lib/muteList'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { usePanelLayout } from './usePanelLayout'
import { useCyberspace } from './useCyberspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'

/** A cairn of yours this device knows of, and whether a relay holds it. */
export interface KnownCairn { event: NostrEvent; published: boolean }

export type MakeStep = 'checking' | 'signing' | 'publishing'

export interface GlyphLookupState {
  /** The GLYPHS section is open. */
  open: boolean
  /** The prefix being entered, lowercase hex, 0 to 64 characters. */
  hex: string
  status: 'idle' | 'searching' | 'done'
  /** The prefix of the search under way or last done. */
  forHex: string | null
  result: LookupResult | null
}

interface CairnState {
  /** Whose cairns `known` holds. */
  owner: string
  /** By `r` URL. */
  known: Record<string, KnownCairn>
  busy: { url: string; step: MakeStep } | null
  /** What went wrong making the cairn for `url`, in a sentence. */
  note: { url: string; words: string } | null
  lookup: GlyphLookupState
}

const LOOKUP_IDLE: GlyphLookupState = { open: false, hex: '', status: 'idle', forHex: null, result: null }

export const useCairns = create<CairnState>(() => ({ owner: '', known: {}, busy: null, note: null, lookup: LOOKUP_IDLE }))

/** Cairns kept per identity. */
export const KEEP_MAX = 200
const KEY = (pubkey: string): string => `onosendai:cairns:${pubkey}`

export interface CairnDeps {
  self: () => string
  live: () => boolean
  sign: (template: EventTemplate) => Promise<NostrEvent>
  /** Your own cairns for `url` on the relays, and which of them the canonical relay sent. */
  findOwn: (pubkey: string, url: string) => Promise<{ events: NostrEvent[]; onCanonical: string[] }>
  /** Send it out: ok only once the canonical relay took it. */
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
  /** How long a lookup may take, in all. */
  lookupMs: number
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
  lookup: LookupDeps
}

// -- this device's list --------------------------------------------------------

function readKept(pubkey: string, D: CairnDeps): Record<string, KnownCairn> {
  const out: Record<string, KnownCairn> = {}
  let raw: string | null = null
  try { raw = D.storage?.getItem(KEY(pubkey)) ?? null } catch { /* unreadable: none */ }
  if (!raw) return out
  try {
    const parsed = JSON.parse(raw) as { v?: number; list?: unknown }
    if (parsed?.v !== 1 || !Array.isArray(parsed.list)) return out
    for (const k of parsed.list as KnownCairn[]) {
      const ev = k?.event
      if (!ev || typeof ev.id !== 'string' || ev.pubkey !== pubkey) continue
      const check = validateCairn(ev)
      if (check.ok && check.url !== null) out[check.url] = { event: ev, published: k.published === true }
    }
  } catch { /* not ours: none */ }
  return out
}

function writeKept(pubkey: string, known: Record<string, KnownCairn>, D: CairnDeps): void {
  const list = Object.values(known).sort((a, b) => b.event.created_at - a.event.created_at).slice(0, KEEP_MAX)
  try { D.storage?.setItem(KEY(pubkey), JSON.stringify({ v: 1, list })) } catch { /* full: kept this visit */ }
}

/** Load `pubkey`'s cairns into the store, unless they are what it holds. */
export function loadCairns(pubkey: string, D: CairnDeps = deps): void {
  if (useCairns.getState().owner === pubkey) return
  useCairns.setState({ owner: pubkey, known: pubkey ? readKept(pubkey, D) : {}, note: null })
}

/** Keep a cairn of `pubkey`'s: on this device, and on screen when they are the one shown. */
function remember(pubkey: string, k: KnownCairn, D: CairnDeps): void {
  const url = validateCairn(k.event).url
  if (url === null) return
  const known = { ...readKept(pubkey, D), [url]: k }
  writeKept(pubkey, known, D)
  if (useCairns.getState().owner === pubkey) useCairns.setState({ known: { ...useCairns.getState().known, [url]: k } })
}

/** The cairn of yours for `url` this device knows of. */
export function knownCairn(url: string): KnownCairn | undefined {
  return useCairns.getState().known[url]
}

// -- making one ------------------------------------------------------------------

const say = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Make the cairn for `url`, or bring back the one you have: kept here, else
 * (LIVE) found on the relays, else signed now. Sent to the relays while LIVE.
 * A cairn kept here but not yet on the canonical relay (made in LOCAL,
 * refused, or found only elsewhere) is sent again, never signed again, so its
 * glyphs never change.
 */
export async function makeCairn(url: string, D: CairnDeps = deps): Promise<KnownCairn | null> {
  const me = D.self()
  if (!me || useCairns.getState().busy) return null
  loadCairns(me, D)
  let have = useCairns.getState().known[url]
  if (have?.published || (have && !D.live())) return have
  const mine = (): boolean => D.self() === me
  const step = (s: MakeStep): void => useCairns.setState({ busy: { url, step: s }, note: null })
  const fail = (words: string): null => { useCairns.setState({ note: { url, words } }); return null }
  try {
    if (!have && D.live()) {
      step('checking')
      const own = await D.findOwn(me, url).catch(() => ({ events: [] as NostrEvent[], onCanonical: [] as string[] }))
      const found = own.events
        .filter((e) => e.kind === CAIRN_KIND && e.pubkey === me && validateCairn(e).url === url)
        .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
      if (!mine()) return null
      if (found.length > 0) {
        // The oldest, whose glyphs may already be out; sent on below unless the canonical relay holds it.
        have = { event: found[0], published: own.onCanonical.includes(found[0].id) }
        remember(me, have, D)
        if (have.published) return have
      }
    }
    if (!have) {
      step('signing')
      let ev: NostrEvent
      try { ev = await D.sign(cairnTemplate(url, Math.floor(D.now() / 1000))) } catch (err) { return fail(`Your signer did not sign the cairn: ${say(err)}`) }
      if (!mine() || ev.pubkey !== me || validateCairn(ev).url !== url) return fail('The cairn came back signed by another key.')
      have = { event: ev, published: false }
      remember(me, have, D)
    }
    if (!D.live()) return have
    step('publishing')
    const res = await D.publish(have.event)
    if (!res.ok) return fail(`The cairn was not published (${res.reason}).`)
    have = { event: have.event, published: true }
    remember(me, have, D)
    return have
  } finally {
    useCairns.setState({ busy: null })
  }
}

// -- looking one up --------------------------------------------------------------

function setLookup(patch: Partial<GlyphLookupState>): void {
  useCairns.setState({ lookup: { ...useCairns.getState().lookup, ...patch } })
}

/** The prefix in the GLYPHS entry, as typed or tapped (lowercase hex). */
export function setLookupHex(hex: string): void {
  setLookup({ hex })
}

export function setLookupOpen(open: boolean): void {
  setLookup({ open })
}

/** The lookup under way: stopped by a newer one, by stopGlyphLookup, or after LOOKUP_MS. */
let running: AbortController | null = null

/**
 * Look up `hex` (6 to 32 bytes, as lowercase hex): any lookup under way is stopped,
 * and this one ends after `lookupMs` with what it has.
 */
export async function findGlyphs(hex: string, D: CairnDeps = deps): Promise<LookupResult | null> {
  running?.abort()
  const ctrl = new AbortController()
  running = ctrl
  setLookup({ hex, status: 'searching', forHex: hex, result: null })
  const timer = setTimeout(() => ctrl.abort(), D.lookupMs)
  let result: LookupResult | null = null
  try { result = await lookupCairns(hex, D.lookup, { signal: ctrl.signal }) } catch { result = null } finally { clearTimeout(timer) }
  // Stopped by a newer lookup or by hand: its answer is not shown.
  if (running !== ctrl) return null
  running = null
  setLookup({ status: 'done', result: result ?? { prefix: hex, matches: [], byPrefix: [], scannedOn: [], scanned: 0, answered: [], silent: D.lookup.relays(), capped: false, cut: false } })
  return result
}

/** Stop the lookup under way, if any, and show nothing for it. */
export function stopGlyphLookup(): void {
  if (!running) return
  running.abort()
  running = null
  setLookup({ status: 'idle', forHex: null, result: null })
}

/** The GLYPHS section's element, for opening it from a link. */
export const GLYPH_LOOKUP_ID = 'glyph-lookup'
const FIND_MS = 1500

/**
 * Open the menu at the View panel's GLYPHS with `hex` in it, and look it up:
 * the menu opens, the View panel unfolds, and once drawn the section is
 * scrolled into view.
 */
export function openGlyphLookup(hex: string, D: CairnDeps = deps): void {
  setLookup({ open: true, hex })
  setMenuOpen(true)
  const layout = usePanelLayout.getState()
  if (layout.collapsed.viewat) layout.toggle('viewat')
  const start = Date.now()
  const find = (): void => {
    const el = typeof document !== 'undefined' ? document.getElementById(GLYPH_LOOKUP_ID) : null
    if (el) { el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); return }
    if (Date.now() - start < FIND_MS) setTimeout(find, 50)
  }
  setTimeout(find, 0)
  void findGlyphs(hex, D)
}

type RouteHistory = Pick<History, 'replaceState'>

/**
 * onosendai.tech/G/<hex>, read once as the app starts: the lookup opens on it
 * and the address goes back to the site's root, so a reload does not search
 * again. A /G/ with no prefix in it says so and goes home.
 */
export function startGlyphRoute(loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location, history: RouteHistory = window.history, D: CairnDeps = deps): boolean {
  const route = parseGlyphRoute(loc.pathname)
  if (!route) return false
  try { history.replaceState(null, '', `/${loc.search}${loc.hash}`) } catch { /* no history here */ }
  if (route.kind === 'invalid') {
    useToast.getState().show({ label: 'Not a cairn', meta: 'A /G/ link is 6 to 32 bytes, as 12 to 64 hex characters.', mark: 'place', ms: BRIEF_TOAST_MS })
    return true
  }
  openGlyphLookup(route.hex, D)
  return true
}

// -- the outside world -------------------------------------------------------------

/** A person may be reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000
/** How long a relay has to answer one page of cairns, or a question about your own. */
const READ_MS = 8_000
/** How long the prefix question waits on relays that honour it. */
const PREFIX_MS = 6_000
/** How long a whole lookup may take: the prefix question, then up to a few pages from each relay that did not answer it. */
export const LOOKUP_MS = 25_000

const norm = (url: string): string => url.trim().toLowerCase().replace(/\/+$/, '')

/**
 * The prefix in `ids`, asked of each relay on its own question. A relay that
 * honours it sends its matches, which nostr-tools hands to `oninvalidevent`
 * (it compares `ids` whole): they are taken from there, and from `onevent`
 * for a whole id, all unchecked (lib/cairnLookup.ts checks them).
 */
function askByPrefix(urls: string[], prefix: string, signal?: AbortSignal): Promise<PrefixAnswer[]> {
  const filter: Filter = { ids: [prefix], kinds: [CAIRN_KIND] }
  return Promise.all(urls.map((url) => new Promise<PrefixAnswer>((resolve) => {
    const got: unknown[] = []
    let done = false
    let sub: { close: () => void } | null = null
    const stop = (): void => end('silent')
    const end = (outcome: PrefixAnswer['outcome']): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      sub?.close()
      resolve({ url, outcome, events: got })
    }
    const timer = setTimeout(stop, PREFIX_MS)
    if (signal?.aborted) { stop(); return }
    signal?.addEventListener('abort', stop, { once: true })
    sub = subscribeOne(url, filter, { onevent: (e) => { got.push(e) }, oninvalidevent: (e) => { got.push(e) }, oneose: () => end('answered'), onclose: () => end('refused') })
    if (done) sub.close()
  })))
}

async function writeRelaysFor(pubkey: string): Promise<string[]> {
  const base = [...GENERAL_RELAYS, ...relaySet()]
  const answers = await queryEachAt(base, { kinds: [RELAY_LIST_KIND], authors: [pubkey] }, READ_MS).catch(() => [])
  const lists = answers.flatMap((a) => a.events).filter((e) => e.kind === RELAY_LIST_KIND && e.pubkey === pubkey)
  return writeRelaysOf(lists.sort((a, b) => b.created_at - a.created_at)[0])
}

function localStore(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** The app's: your signer, LIVE and the relays. */
const live: CairnDeps = {
  self: () => useCyberspace.getState().identity.pubkey,
  live: () => useCyberspace.getState().live,
  sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
  findOwn: async (pubkey, url) => {
    const answers = await queryEachAt([...new Set([...readRelaySet(), CYBERSPACE_RELAY])], { kinds: [CAIRN_KIND], authors: [pubkey], '#r': [url] }, READ_MS)
    const canon = answers.find((a) => norm(a.url) === norm(CYBERSPACE_RELAY))
    return { events: answers.flatMap((a) => a.events), onCanonical: (canon?.events ?? []).map((e) => e.id) }
  },
  publish: async (event) => {
    const to = [...relaySet()]
    for (const w of await writeRelaysFor(event.pubkey).catch(() => [] as string[])) if (!to.some((x) => norm(x) === norm(w))) to.push(w)
    const res = await publishMany(to, event)
    if (res.ok && res.accepted && !res.accepted.some((u) => norm(u) === norm(CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
    return res
  },
  now: () => Date.now(),
  lookupMs: LOOKUP_MS,
  storage: localStore(),
  lookup: {
    relays: () => readRelaySet(),
    page: async (url, filter) => {
      const [a] = await queryEachUncheckedAt([url], filter, READ_MS)
      return { answered: a?.outcome === 'answered', events: a?.events ?? [] }
    },
    byPrefix: askByPrefix,
    verify: verifyFresh,
    // Its grain build answers id prefixes (cyberspace-relay #56): an empty answer there is no match.
    honoursPrefix: (url) => norm(url) === norm(CYBERSPACE_RELAY),
  },
}

let deps: CairnDeps = live

/** Tests: swap the outside world. Returns the previous deps. */
export function setCairnDeps(next: Partial<CairnDeps> | null): CairnDeps {
  const prev = deps
  deps = next ? { ...live, ...next } : live
  return prev
}

/** Tests: forget everything on screen. */
export function resetCairns(): void {
  running?.abort()
  running = null
  useCairns.setState({ owner: '', known: {}, busy: null, note: null, lookup: LOOKUP_IDLE })
}
