/**
 * useCairns.ts: a place's cairn, made and found (lib/cairn.ts; owner,
 * 2026-12-19: "cairns solve the problem. put a cyberspace coordinate into a
 * cairn, get its 6 glyphs, and assume a cairn kind when doing lookups").
 *
 * MAKING ONE (the View panel's COORD GLYPH row, hud/CairnRow.tsx). A place's
 * cairn is kind 1738 with the place's /C/ link on the canonical site as its
 * `r`, signed by a key made for that one cairn and forgotten once it has
 * signed, never your signer (owner, 2026-12-19: "it should always be under
 * an anon throwaway key"). Nothing in it, or in how it is found, names you.
 * Its id is fixed the moment it is signed, so its 6 glyphs are too.
 *
 * One cairn per place, for everyone: before one is made, any valid cairn for
 * the same link is looked for, kept on this device first, then (LIVE) on the
 * relays by `#r`. The oldest found (lowest id on a tie) is shown instead, so
 * the same place has the same glyphs whoever asks.
 *   - LIVE: it goes to the canonical relay and the relays you read and write
 *     (relaySet), and counts as made once the canonical relay took it, since
 *     that is where lookups find it. One found on other relays but not on
 *     the canonical one is sent there, as it is.
 *   - LOCAL: no relay is asked or told: it is signed and kept on this device,
 *     as moves are, and goes to the relays from the same row once you are
 *     LIVE. Its glyphs are shown, marked LOCAL, and nobody can look them up
 *     until then.
 * Kept on this device, signed events only (never a key), newest KEEP_MAX.
 *
 * LOOKING ONE UP (the View panel's FIND COORD BY GLYPH, hud/GlyphLookup.tsx,
 * and onosendai.tech/G/<hex>): each relay read is asked for the glyphs' bytes
 * as an id prefix, and a relay where that finds nothing (strfry refuses
 * prefixes, khatru answers nothing) is read for all its cairns, the prefix
 * matched here (lib/cairnLookup.ts). Every match is checked here and listed;
 * nothing opens without a tap. A lookup ends after LOOKUP_MS at most, with
 * what it found; a new one, or clearing the glyphs, stops the one under way.
 */

import { create } from 'zustand'
import { generateSecretKey } from 'nostr-tools'
import { signThrowaway } from '../lib/signers'
import type { NostrEvent } from '../lib/events'
import { CAIRN_KIND, cairnTemplate, parseGlyphRoute, validateCairn } from '../lib/cairn'
import { eventShaped, lookupCairns, verifyFresh, type LookupDeps, type LookupResult, type PrefixAnswer } from '../lib/cairnLookup'
import { anonAsk, anonAskEach, anonPublish } from '../lib/anonRelay'
import { CYBERSPACE_RELAY, readRelaySet, relaySet } from '../lib/relay'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { usePanelLayout } from './usePanelLayout'
import { useCyberspace } from './useCyberspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'

/** A cairn for a place this device knows of, and whether the canonical relay holds it. */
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
  /** By `r` URL. */
  known: Record<string, KnownCairn>
  /** This device's list has been read into `known`. */
  loaded: boolean
  busy: { url: string; step: MakeStep } | null
  /** What went wrong making the cairn for `url`, in a sentence. */
  note: { url: string; words: string } | null
  lookup: GlyphLookupState
}

const LOOKUP_IDLE: GlyphLookupState = { open: false, hex: '', status: 'idle', forHex: null, result: null }

export const useCairns = create<CairnState>(() => ({ known: {}, loaded: false, busy: null, note: null, lookup: LOOKUP_IDLE }))

/** Cairns kept on this device. */
export const KEEP_MAX = 200
/** One list for the device: a cairn belongs to its place, not to whoever is signed in. */
const KEY = 'onosendai:cairns'

export type CairnSent = { ok: true; accepted?: string[] } | { ok: false; reason: string }

/**
 * The outside world. Every relay is reached on connections of the cairn's
 * own that never sign in (lib/anonRelay.ts), never the app's shared ones,
 * which answer NIP-42 with your signer and would tie the cairn to you.
 */
export interface CairnDeps {
  live: () => boolean
  /** A new secret key, for one cairn. */
  newKey: () => Uint8Array
  /** Every cairn for `url` on the canonical relay and the read relays, unchecked, and which the canonical relay sent. */
  findAny: (url: string) => Promise<{ events: NostrEvent[]; onCanonical: string[] }>
  /** The event with this id on the canonical relay and the read relays, unchecked, and whether the canonical relay sent it. Read only. */
  findById: (id: string) => Promise<{ events: NostrEvent[]; onCanonical: boolean }>
  /** Send it out: ok only once the canonical relay took it. */
  publish: (event: NostrEvent) => Promise<CairnSent>
  /** Milliseconds. */
  now: () => number
  /** How long a lookup may take, in all. */
  lookupMs: number
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
  lookup: LookupDeps
}

// -- this device's list --------------------------------------------------------

function readKept(D: CairnDeps): Record<string, KnownCairn> {
  const out: Record<string, KnownCairn> = {}
  let raw: string | null = null
  try { raw = D.storage?.getItem(KEY) ?? null } catch { /* unreadable: none */ }
  if (!raw) return out
  try {
    const parsed = JSON.parse(raw) as { v?: number; list?: unknown }
    if (parsed?.v !== 1 || !Array.isArray(parsed.list)) return out
    for (const k of parsed.list as KnownCairn[]) {
      const ev = k?.event
      if (!ev || typeof ev.id !== 'string') continue
      const check = validateCairn(ev)
      if (check.ok && check.url !== null) out[check.url] = { event: ev, published: k.published === true }
    }
  } catch { /* not ours: none */ }
  return out
}

function writeKept(known: Record<string, KnownCairn>, D: CairnDeps): void {
  const list = Object.values(known).sort((a, b) => b.event.created_at - a.event.created_at).slice(0, KEEP_MAX)
  try { D.storage?.setItem(KEY, JSON.stringify({ v: 1, list })) } catch { /* full: kept this visit */ }
}

/** Read this device's cairns into the store, once. */
export function loadCairns(D: CairnDeps = deps): void {
  if (useCairns.getState().loaded) return
  useCairns.setState({ known: readKept(D), loaded: true })
}

/** Keep a cairn: on this device, and on screen. */
function remember(k: KnownCairn, D: CairnDeps): void {
  const url = validateCairn(k.event).url
  if (url === null) return
  writeKept({ ...readKept(D), [url]: k }, D)
  useCairns.setState({ known: { ...useCairns.getState().known, [url]: k } })
}

/** The cairn for `url` this device knows of. */
export function knownCairn(url: string): KnownCairn | undefined {
  return useCairns.getState().known[url]
}

// -- making one ------------------------------------------------------------------

/** The one everyone gets: the oldest, the lowest id on a tie. */
const firstCairn = (a: NostrEvent, b: NostrEvent): number => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Sign the cairn for `url` with a key made for it alone, forgotten once it has signed. */
function signAnon(url: string, D: CairnDeps): NostrEvent {
  const sk = D.newKey()
  try {
    return signThrowaway(cairnTemplate(url, Math.floor(D.now() / 1000)), sk)
  } finally {
    sk.fill(0)
  }
}

/**
 * Bring back the cairn for `url`, or make it: kept here, else (LIVE) any
 * valid one on the relays, else signed now with a throwaway key. Sent to the
 * relays while LIVE. A cairn kept here but not yet on the canonical relay
 * (made in LOCAL, refused, or found only elsewhere) is sent again as it is,
 * never signed again, so its glyphs never change. Your signer is never asked.
 */
export async function makeCairn(url: string, D: CairnDeps = deps): Promise<KnownCairn | null> {
  if (useCairns.getState().busy) return null
  loadCairns(D)
  let have = useCairns.getState().known[url]
  if (have?.published || (have && !D.live())) return have
  const step = (s: MakeStep): void => useCairns.setState({ busy: { url, step: s }, note: null })
  const fail = (words: string): null => { useCairns.setState({ note: { url, words } }); return null }
  try {
    if (!have && D.live()) {
      step('checking')
      const any = await D.findAny(url).catch(() => ({ events: [] as NostrEvent[], onCanonical: [] as string[] }))
      const found = any.events
        .filter((e) => e.kind === CAIRN_KIND && validateCairn(e).url === url && D.lookup.verify(e))
        .sort(firstCairn)
      if (found.length > 0) {
        have = { event: found[0], published: any.onCanonical.includes(found[0].id) }
        remember(have, D)
        if (have.published) return have
      }
    }
    if (!have) {
      step('signing')
      let ev: NostrEvent
      try { ev = signAnon(url, D) } catch (err) { return fail(`The cairn could not be signed: ${err instanceof Error ? err.message : String(err)}`) }
      if (validateCairn(ev).url !== url) return fail('The cairn could not be signed.')
      have = { event: ev, published: false }
      remember(have, D)
    }
    if (!D.live()) return have
    step('publishing')
    const res = await D.publish(have.event)
    if (!res.ok) return fail(`The cairn was not published (${res.reason}).`)
    have = { event: have.event, published: true }
    remember(have, D)
    return have
  } finally {
    useCairns.setState({ busy: null })
  }
}

/**
 * Bring back the cairn `id` for `url`, one a saved place already names
 * (lib/starred.ts `glyph`) that this device does not hold: asked of the
 * relays by its id (LIVE only), read only, on connections that never sign
 * in. Kept here when it is found, is that event, is a valid cairn for `url`
 * and its signature holds. Nothing is ever signed or sent: a cairn that
 * cannot be found is not replaced, so a place's glyphs never change.
 */
export async function recallCairn(url: string, id: string, D: CairnDeps = deps): Promise<KnownCairn | null> {
  if (useCairns.getState().busy) return null
  loadCairns(D)
  const have = useCairns.getState().known[url]
  if (have?.event.id === id) return have
  if (!D.live()) return null
  useCairns.setState({ busy: { url, step: 'checking' }, note: null })
  try {
    const any = await D.findById(id).catch(() => ({ events: [] as NostrEvent[], onCanonical: false }))
    const ev = any.events.find((e) => e.id === id && e.kind === CAIRN_KIND && validateCairn(e).url === url && D.lookup.verify(e))
    if (!ev) return null
    const k = { event: ev, published: any.onCanonical }
    remember(k, D)
    return k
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

/** How long a relay has to answer one page of cairns, or the question for a place's. */
const READ_MS = 8_000
/** How long the prefix question waits on relays that honour it. */
const PREFIX_MS = 6_000
/** How long a whole lookup may take: the prefix question, then up to a few pages from each relay that did not answer it. */
export const LOOKUP_MS = 25_000

const norm = (url: string): string => url.trim().toLowerCase().replace(/\/+$/, '')

/** How long a relay has to take a cairn. */
const PUBLISH_MS = 10_000

/**
 * The prefix in `ids`, asked of each relay on a connection of its own. A
 * relay that honours it sends its matches, which nostr-tools would hand to
 * `oninvalidevent` (it compares `ids` whole): anonAsk takes every event the
 * relay sends, unchecked (lib/cairnLookup.ts checks them).
 */
async function askByPrefix(urls: string[], prefix: string, signal?: AbortSignal): Promise<PrefixAnswer[]> {
  const answers = await anonAskEach(urls, { ids: [prefix], kinds: [CAIRN_KIND] }, PREFIX_MS, signal)
  return answers.map((a) => ({ url: a.url, outcome: a.outcome, events: a.events }))
}

const host = (url: string): string => url.replace(/^wss?:\/\//, '').replace(/\/+$/, '')

function localStore(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** The app's: LIVE and the relays. */
const live: CairnDeps = {
  live: () => useCyberspace.getState().live,
  newKey: () => generateSecretKey(),
  findAny: async (url) => {
    const answers = await anonAskEach([CYBERSPACE_RELAY, ...readRelaySet()], { kinds: [CAIRN_KIND], '#r': [url] }, READ_MS)
    const shaped = (a: { events: unknown[] }): NostrEvent[] => a.events.filter(eventShaped)
    const canon = answers.find((a) => norm(a.url) === norm(CYBERSPACE_RELAY))
    return { events: answers.flatMap(shaped), onCanonical: canon ? shaped(canon).map((e) => e.id) : [] }
  },
  findById: async (id) => {
    const answers = await anonAskEach([CYBERSPACE_RELAY, ...readRelaySet()], { kinds: [CAIRN_KIND], ids: [id] }, READ_MS)
    const mine = (a: { events: unknown[] }): NostrEvent[] => a.events.filter(eventShaped).filter((e) => e.id === id)
    const canon = answers.find((a) => norm(a.url) === norm(CYBERSPACE_RELAY))
    return { events: answers.flatMap(mine), onCanonical: canon ? mine(canon).length > 0 : false }
  },
  publish: async (event) => {
    const sent = await anonPublish([CYBERSPACE_RELAY, ...relaySet()], event, PUBLISH_MS)
    const canon = sent.find((r) => norm(r.url) === norm(CYBERSPACE_RELAY))
    if (canon?.ok) return { ok: true, accepted: sent.filter((r) => r.ok).map((r) => r.url) }
    // A relay that wants a login is refused: a cairn never signs in.
    if (canon?.reason && /^auth-required:/i.test(canon.reason)) return { ok: false, reason: `${host(CYBERSPACE_RELAY)} asked for a login, and a cairn never logs in` }
    return { ok: false, reason: `${host(CYBERSPACE_RELAY)} did not take it${canon?.reason ? `: ${canon.reason}` : ''}` }
  },
  now: () => Date.now(),
  lookupMs: LOOKUP_MS,
  storage: localStore(),
  lookup: {
    relays: () => readRelaySet(),
    page: async (url, filter) => {
      const a = await anonAsk(url, filter, READ_MS)
      return { answered: a.outcome === 'answered', events: a.events }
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
  useCairns.setState({ known: {}, loaded: false, busy: null, note: null, lookup: LOOKUP_IDLE })
}
