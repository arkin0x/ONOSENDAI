/**
 * useFlares.ts - beacon flares in play (owner's rulings of 2026-12-11; the
 * event and its rules: lib/flare/flareEvent.ts).
 *
 * Yours:
 * - LIT BY PLACING. PLACE with a flare in hand (store/useTerrain.ts place,
 *   through flareHooks) stands it in the cell PLACE names and starts the
 *   NIP-13 work on its event at once, in the app's own miner (lib/avatarWorker.ts,
 *   the seeds' miner). The work is its fuse (owner, 2026-12-11: "the 10
 *   second countdown doesnt make sense with the POW"): while it runs the flare
 *   fizzes, a lit fuse sputtering at its foot (scene/Flares.tsx) and a fizz
 *   heard (lib/flare/flareSound.ts), and its hotbar slot carries a thin
 *   spinning arc (terrain/Hotbar.tsx). No words and no progress bar: the work
 *   takes as long as it takes, some 8 s on a mid phone (FLARE_BITS).
 * - THE WORK DONE, it is signed and published (LIVE only), and it goes off
 *   at that moment, as everyone else receives it: the fizz stops, a big
 *   sizzle sounds and fades, and it burns, its plume in the world, for
 *   FLARE_LIFE_S from its created_at. A relay that
 *   refuses the kind changes nothing here: it burns on this screen all the
 *   same, quietly. In LOCAL nothing is signed or published; it burns here.
 * - Its work failing or cancelled, the fizz stops and it is back in the bag.
 * - PICKED UP early (PLACE aimed at it, in reach, with a flare or nothing in
 *   hand: useTerrain pickUpHand) it goes
 *   out, and an out marker replaces it on the relays (no work). After its ten
 *   minutes it goes out by itself. Either way it was never spent: the bag
 *   holds it again (lib/flare/flareItem.ts). One flare per ten minutes per
 *   identity, as every reader holds (FlareBook): a second lit sooner would be
 *   hidden from everyone, so it is refused here with when the next may be lit.
 * - Kept on this device per npub while it burns (localStorage), so a reload
 *   finds it burning; one still mining at a reload is simply not lit.
 *
 * Everyone's: one live subscription to every flare of the last ten minutes on
 * this app's relays (startFlares), read through a FlareBook (valid work, one
 * per pubkey, out markers). A flare newly lit by someone else, not muted, is
 * a notification (store/useNotifications.ts addLocal) and a HUD chip
 * (hud/FlareChip.tsx); its lighter shows in the HUD as a target does, with
 * the flare's mark after the name (hooks/useTargets.ts).
 */

import { bindingLost, composedIn, onSpeakeasySwitch, sameRoom } from '../lib/speakeasyRoute'
import type { ActiveSpeakeasy } from './speakeasyMode'
import { create } from 'zustand'
import { FLARE_BITS, FLARE_KIND, FLARE_LIFE_S, FlareBook, burning, flareTemplate, nextFlareAt, outTemplate, workHolds, type Flare } from '../lib/flare/flareEvent'
import { nonceTagged, type MineTemplate } from '../lib/avatarMine'
import { MineCancelled, mineInWorker, type AvatarMiner } from '../lib/avatarWorker'
import { attributed } from '../lib/client'
import { positionHex, type NostrEvent } from '../lib/events'
import { publishMany, relaySet, subscribe } from '../lib/relay'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'
import { useCyberspace } from './useCyberspace'
import { useMutes } from './useMutes'
import { fuseFizz, igniteSizzle } from '../lib/flare/flareSound'

/** Your own flare, mining or burning. */
export interface OwnFlare {
  owner: string
  block: number
  at: Position
  plane: Plane
  /** When its work began, the event's created_at (unix s). */
  createdAt: number
  phase: 'mining' | 'lit'
  /** The event, once its work is done: signed when LIVE, unsigned (sig '') in LOCAL. */
  event?: NostrEvent
  /** Whether the event went to the relays (a relay took it). */
  published?: boolean
  /**
   * SPEAKEASY MODE: the speakeasy active when its work began, or null (normal
   * cyberspace). It is signed and sent only there: a switch or EXIT while it
   * mines puts it out, and its out marker goes only there too.
   */
  room?: ActiveSpeakeasy | null
}

/** A flare drawn: someone else's from the relays, or your own. */
export interface ShownFlare {
  key: string
  pubkey: string
  at: Position
  plane: Plane
  block: number
  createdAt: number
  expiresAt: number
  mine: boolean
  /** Your own, still mining: only its fuse is drawn. */
  mining?: boolean
  /** The lighter asked TV not to show it. */
  noBroadcast?: boolean
}

interface FlaresState {
  /** Everyone else's flares burning now, newest first (muted ones included: readers filter). */
  live: Flare[]
  own: OwnFlare | null
  /** Bumped on every change, for the scene. */
  version: number
}

export const useFlares = create<FlaresState>(() => ({ live: [], own: null, version: 0 }))

/** The words when a flare is lit too soon after the last: every reader would hide it. */
export function tooSoonWords(nextAt: number, nowS: number): string {
  const min = Math.max(1, Math.ceil((nextAt - nowS) / 60))
  return `One flare every ten minutes. The next in ${min} min.`
}
/** The words when one is already lit or mining. */
export const ALREADY_LIT = 'Your flare is already lit.'
/** The words when its work or its signing failed: it is out, back in the bag. */
export const WENT_OUT = 'The flare went out.'

let sayHook: (words: string) => void = () => {}
/** Where a few words to the lighter go (store/useTerrain.ts sets its own line). */
export function setFlareSay(fn: ((words: string) => void) | null): void { sayHook = fn ?? (() => {}) }

let miner: AvatarMiner = mineInWorker
/** For tests: the miner (null for the real one). */
export function setFlareMiner(m: AvatarMiner | null): void { miner = m ?? mineInWorker }
let bits = FLARE_BITS
/** For tests: the work asked of a flare (null for FLARE_BITS). */
export function setFlareBitsForTest(b: number | null): void { bits = b ?? FLARE_BITS }
let clock = (): number => Math.floor(Date.now() / 1000)
/** For tests: the clock (unix s; null for the real one). */
export function setFlareClockForTest(c: (() => number) | null): void { clock = c ?? ((): number => Math.floor(Date.now() / 1000)) }

const book = new FlareBook()

/** The flare's own sounds (lib/flare/flareSound.ts): the fizz while its work runs, the sizzle as it goes off. */
export interface FlareSounds {
  /** Start the fuse's fizz; returns how to stop it. */
  fizz: () => () => void
  /** The sizzle as it goes off. */
  ignite: () => void
}
const APP_SOUNDS: FlareSounds = { fizz: fuseFizz, ignite: igniteSizzle }
let sounds: FlareSounds = APP_SOUNDS
/** For tests: the flare's sounds (null for the real ones). */
export function setFlareSoundsForTest(s: FlareSounds | null): void { sounds = s ?? APP_SOUNDS }
let stopFizz: (() => void) | null = null
/** The fuse's fizz stopped, if it is sounding. */
function fizzOut(): void {
  const stop = stopFizz
  stopFizz = null
  try { stop?.() } catch { /* silent */ }
}
let job: { cancel: () => void } | null = null
let expiry: ReturnType<typeof setTimeout> | null = null
/** How long a flare may mine before its created_at is too old to burn a useful while: started again with a new one. */
export const MINE_RESTART_S = 9 * 60

// ---- kept on this device ----

const OWN_KEY = (pubkey: string): string => `onosendai:flare:${pubkey}`
const LAST_KEY = (pubkey: string): string => `onosendai:flare-last:${pubkey}`

/** When `pubkey` last lit a flare here (its created_at), or null. */
export function lastLit(pubkey: string): number | null {
  try {
    const n = Number(localStorage.getItem(LAST_KEY(pubkey)))
    return Number.isInteger(n) && n > 0 ? n : null
  } catch { return null }
}

function keepLast(pubkey: string, at: number): void {
  try { localStorage.setItem(LAST_KEY(pubkey), String(at)) } catch { /* private mode: this session's own */ }
}

function keepOwn(f: OwnFlare | null, owner: string): void {
  try {
    if (!f || f.phase !== 'lit') { localStorage.removeItem(OWN_KEY(owner)); return }
    // SPEAKEASY MODE: the speakeasy it was lit in, kept with it (only then), so after a reload it is yours there and nowhere else.
    const room = f.room ? { room: f.room } : {}
    localStorage.setItem(OWN_KEY(owner), JSON.stringify({ block: f.block, x: f.at.x.toString(), y: f.at.y.toString(), z: f.at.z.toString(), plane: f.plane, createdAt: f.createdAt, event: f.event ?? null, published: !!f.published, ...room }))
  } catch { /* private mode: it burns this visit only */ }
}

/** Your flare kept from an earlier visit, still burning, or null. */
export function readOwn(owner: string, nowS: number): OwnFlare | null {
  try {
    const raw = JSON.parse(localStorage.getItem(OWN_KEY(owner)) ?? 'null') as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') return null
    const createdAt = Number(raw.createdAt)
    const block = Number(raw.block)
    if (!Number.isInteger(createdAt) || nowS >= createdAt + FLARE_LIFE_S || !Number.isInteger(block)) return null
    const at = { x: BigInt(String(raw.x)), y: BigInt(String(raw.y)), z: BigInt(String(raw.z)) }
    const event = raw.event && typeof raw.event === 'object' ? raw.event as NostrEvent : undefined
    const lit: OwnFlare = { owner, block, at, plane: (raw.plane === 1 ? 1 : 0) as Plane, createdAt, phase: 'lit', event, published: raw.published === true }
    if (raw.room === undefined) return lit
    const room = raw.room as Partial<ActiveSpeakeasy> | null
    // Lit in a speakeasy and its record unreadable: never taken for one lit outside.
    if (!room || typeof room !== 'object' || typeof room.relay !== 'string') return null
    return { ...lit, room: room as ActiveSpeakeasy }
  } catch { return null }
}

// ---- yours ----

function bump(patch: Partial<FlaresState>): void {
  useFlares.setState((s) => ({ ...patch, version: s.version + 1 }))
}

function stopTimers(): void {
  if (expiry !== null) clearTimeout(expiry)
  expiry = null
}

/** Burn your flare until its ten minutes are over, then it goes out by itself, back in the bag. */
function burnUntilOut(f: OwnFlare): void {
  stopTimers()
  const ms = Math.max(0, (f.createdAt + FLARE_LIFE_S - clock()) * 1000)
  expiry = setTimeout(() => {
    expiry = null
    const own = useFlares.getState().own
    if (own && own.owner === f.owner && own.createdAt === f.createdAt) {
      keepOwn(null, f.owner)
      bump({ own: null })
    }
  }, ms)
}

/** What lighting needs from the app: where, who, the chain head, LIVE or LOCAL, and how to sign. */
export interface LightDeps {
  owner: string
  live: boolean
  chainId: string
  sign: (t: { kind: number; tags: string[][]; content: string; created_at: number }) => Promise<NostrEvent>
  publish: (ev: NostrEvent) => Promise<boolean>
  /** A few words to the lighter, when the flare goes out before it burns. */
  say?: (words: string) => void
}

function appDeps(): LightDeps {
  const cs = useCyberspace.getState()
  return {
    owner: cs.identity.pubkey,
    live: cs.live,
    chainId: cs.prevEventId || cs.genesisId,
    sign: (t) => useCyberspace.getState().signEvent(t),
    publish: async (ev) => {
      const urls = relaySet()
      if (!urls.length) return false
      try { return (await publishMany(urls, ev)).ok } catch { return false }
    },
    say: (w) => sayHook(w),
  }
}

/**
 * Light a flare of `block` at `at` (cyberspace coordinates, in `plane`): null
 * when its work began, else why not, in a few words. The work, the signing
 * and the publishing run on; the flare burns here once the work is done.
 */
export function lightFlare(block: number, at: Position, plane: Plane, deps: LightDeps = appDeps()): string | null {
  const now = clock()
  const own = useFlares.getState().own
  if (own && own.owner === deps.owner) return ALREADY_LIT
  const next = nextFlareAt(lastLit(deps.owner))
  if (now < next) return tooSoonWords(next, now)
  const f: OwnFlare = { owner: deps.owner, block, at: { ...at }, plane, createdAt: now, phase: 'mining', room: composedIn() }
  bump({ own: f })
  fizzOut()
  try { stopFizz = sounds.fizz() } catch { stopFizz = null }
  void mine(f, deps)
  return null
}

async function mine(f: OwnFlare, deps: LightDeps): Promise<void> {
  const template = attributed(flareTemplate({ at: f.at, plane: f.plane, block: f.block, chainId: /^[0-9a-f]{64}$/.test(deps.chainId) ? deps.chainId : '0'.repeat(64), createdAt: f.createdAt }))
  const mineable: MineTemplate = { pubkey: deps.owner, created_at: template.created_at, kind: template.kind, tags: template.tags, content: template.content }
  const j = miner(mineable, bits, () => {})
  job = j
  // Too slow to burn a while once it lands: started again, with a new created_at.
  const restart = setTimeout(() => { if (job === j) j.cancel() }, MINE_RESTART_S * 1000)
  let found: { nonce: string; id: string }
  try {
    found = await j.done
  } catch (e) {
    clearTimeout(restart)
    if (job === j) job = null
    const own = useFlares.getState().own
    // Restarted for time: the same flare, a new created_at. Put out: nothing more.
    if (e instanceof MineCancelled && own === f && clock() - f.createdAt >= MINE_RESTART_S) {
      const again: OwnFlare = { ...f, createdAt: clock() }
      bump({ own: again })
      void mine(again, deps)
    } else if (own === f) {
      // The work failed (not put out by you): it goes out, back in the bag, and you are told in a few words.
      fizzOut()
      bump({ own: null })
      if (!(e instanceof MineCancelled)) deps.say?.(WENT_OUT)
    }
    return
  }
  clearTimeout(restart)
  if (job === j) job = null
  if (useFlares.getState().own !== f) return
  // Mined in one place, never signed in another (store signEvent binds it to where signing begins): out, back in the bag.
  if (!sameRoom(f.room ?? null)) { fizzOut(); bump({ own: null }); return }
  const mined = nonceTagged(template, found.nonce, bits)
  let event: NostrEvent = { ...mined, id: found.id, pubkey: deps.owner, sig: '' }
  let published = false
  if (deps.live) {
    let signed: NostrEvent | null = null
    try { signed = await deps.sign(mined) } catch { signed = null }
    // Not signed, or a signer that changed the event (which voids the work): it goes out, back in the bag, and the
    // lighter is told in a few words. A relay that refuses it is another thing: it burns here all the same.
    if (!signed || signed.id !== found.id || !workHolds(signed, bits)) {
      if (useFlares.getState().own === f) { fizzOut(); bump({ own: null }); deps.say?.(WENT_OUT) }
      return
    }
    event = signed
    try { published = await deps.publish(signed) } catch { published = false }
  }
  if (useFlares.getState().own !== f) {
    // Put out while it was being signed: the relays hear it is out, and every reader holds its ten minutes, so this
    // device does too.
    if (published) {
      keepLast(deps.owner, f.createdAt)
      void putOutOnRelays(f, deps)
    }
    return
  }
  const lit: OwnFlare = { ...f, phase: 'lit', event, published }
  // Its ten minutes before the next mirror every reader's one-per-pubkey hold on the relays: in LOCAL nothing was
  // published, so nothing holds the next back (review of #1250). Nor when lit in a speakeasy and its binding could not
  // be kept on the device: it was sent nowhere (lib/speakeasyRoute.ts bindingLost).
  if (deps.live && !bindingLost(event.id)) keepLast(deps.owner, f.createdAt)
  keepOwn(lit, deps.owner)
  // It goes off: the fizz gives way to the sizzle, as the plume comes up.
  fizzOut()
  try { sounds.ignite() } catch { /* silent */ }
  bump({ own: lit })
  burnUntilOut(lit)
}

async function putOutOnRelays(f: OwnFlare, deps: Pick<LightDeps, 'sign' | 'publish'>): Promise<void> {
  // Its out marker goes where it burns: from anywhere else, it burns out there by itself.
  if (!sameRoom(f.room ?? null)) return
  try {
    const out = await deps.sign(outTemplate(Math.max(clock(), f.createdAt + 1)))
    await deps.publish(out)
  } catch { /* the flare expires on the relays by itself */ }
}

/**
 * Put your flare out (picked up early): its work stops if it was mining; if it
 * was published, an out marker replaces it. True when there was one.
 */
export function putOutFlare(deps: Pick<LightDeps, 'sign' | 'publish' | 'owner'> = appDeps()): boolean {
  const f = useFlares.getState().own
  if (!f || f.owner !== deps.owner) return false
  if (job) { job.cancel(); job = null }
  stopTimers()
  fizzOut()
  keepOwn(null, f.owner)
  bump({ own: null })
  if (f.phase === 'lit' && f.published) void putOutOnRelays(f, deps)
  return true
}

/** Your flare where `at` is (the cell it stands in), or null. */
export function ownFlareAt(at: Position, plane: Plane, owner: string): OwnFlare | null {
  const f = useFlares.getState().own
  return f && f.owner === owner && f.plane === plane && f.at.x === at.x && f.at.y === at.y && f.at.z === at.z ? f : null
}

/** Whether `owner`'s flare of `block` is still at its work (its fuse): its hotbar slot's arc turns (hud/flare/FlareWork.tsx). */
export function flareWorking(own: OwnFlare | null, owner: string, block: number): boolean {
  return !!own && own.owner === owner && own.block === block && own.phase === 'mining'
}

/** The block of your flare burning or mining now, or null: its slot shows one fewer. */
export function burningBlock(owner: string): number | null {
  const f = useFlares.getState().own
  return f && f.owner === owner ? f.block : null
}

/** The identity on screen changed: its own flare kept from earlier comes back, another's leaves the screen (it burns on). */
export function restoreOwn(owner: string): void {
  const now = clock()
  const own = useFlares.getState().own
  if (own?.owner === owner) return
  if (job) { job.cancel(); job = null }
  stopTimers()
  fizzOut()
  const kept = owner ? keptHere(owner, now) : null
  bump({ own: kept })
  if (kept) burnUntilOut(kept)
}

/**
 * Your flare kept on this device, unless it was lit in a speakeasy you are not
 * in now: that one is yours only inside it. One lit outside burns on the main
 * relays, which every speakeasy's flares are read beside, so it is yours
 * everywhere.
 */
function keptHere(owner: string, now: number): OwnFlare | null {
  const kept = readOwn(owner, now)
  return kept && (!kept.room || sameRoom(kept.room)) ? kept : null
}

// ---- everyone's ----

type Sub = (filter: { kinds: number[]; since: number }, onEvent: (ev: NostrEvent) => void, onEose?: () => void) => () => void
let sub: Sub = (f, on, eose) => subscribe(f, on, eose)
/** For tests: the relay subscription (null for the real one). */
export function setFlareSubForTest(s: Sub | null): void { sub = s ?? ((f, on, eose) => subscribe(f, on, eose)) }

const listeners = new Set<(f: Flare) => void>()
/** Hear every flare newly lit by someone (TV; the notifications hear them together, onFlaresLit). Returns how to stop. */
export function onFlareLit(fn: (f: Flare) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Take one event from the relays in: a flare lit or put out. Returns what it did. */
export function takeFlareEvent(ev: NostrEvent): 'lit' | 'out' | null {
  const now = clock()
  const r = book.add(ev, now, bits)
  if (!r) return null
  if (r === 'lit') { const f = book.get(ev.pubkey); if (f && !heardBefore.has(f.id)) pending.push(f) }
  // At most one store update (and one round of listeners) each FLARE_BATCH_MS: the first at once, those that follow
  // within the window together at its end, so a flood redraws the HUD and the scene, and writes the notification
  // list, a few times a second at most (review of #1250).
  const t = performance.now()
  if (flushTimer === null) {
    if (t >= windowUntil) flushFlares()
    else flushTimer = setTimeout(flushFlares, windowUntil - t)
  }
  return r
}

/** How often, at most, flares heard from the relays reach the store and the listeners, ms. */
export const FLARE_BATCH_MS = 250
let pending: Flare[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
let windowUntil = 0

/** Everything heard since the last update, into the store and to the listeners at once (tests call it to skip the wait). */
export function flushFlares(): void {
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = null
  windowUntil = performance.now() + FLARE_BATCH_MS
  bump({ live: book.live(clock()) })
  const lit = pending
  pending = []
  if (!lit.length) return
  for (const fn of [...batchListeners]) { try { fn(lit) } catch (e) { console.error('[onosendai] flare listener:', e) } }
  for (const f of lit) for (const fn of [...listeners]) { try { fn(f) } catch (e) { console.error('[onosendai] flare listener:', e) } }
}

const batchListeners = new Set<(fs: Flare[]) => void>()
/** Hear the flares newly lit by someone, together as they reach the store (notifications: one write for them all). */
export function onFlaresLit(fn: (fs: Flare[]) => void): () => void {
  batchListeners.add(fn)
  return () => { batchListeners.delete(fn) }
}

let stop: (() => void) | null = null
let pruner: ReturnType<typeof setInterval> | null = null

/** Listen for flares (once): every flare of the last ten minutes, then each as it comes. */
export function startFlares(): void {
  if (stop) return
  stop = sub({ kinds: [FLARE_KIND], since: clock() - FLARE_LIFE_S }, (ev) => { takeFlareEvent(ev) })
  pruner = setInterval(() => {
    const now = clock()
    const before = useFlares.getState().live
    book.prune(now)
    const live = book.live(now)
    if (live.length !== before.length || live.some((f, i) => f !== before[i])) bump({ live })
  }, 5_000)
}

/**
 * Flares already told to the listeners before the source last changed: read
 * again from the new source, they come back to the book without being told
 * as lit again.
 */
const heardBefore = new Set<string>()

/**
 * SPEAKEASY MODE: entering one, switching or EXIT. Inside, the speakeasy's
 * flares and main's are both seen (decision 3); out of it, none of the
 * speakeasy's may stay. The book is emptied and the feed (restarted by
 * lib/relay.ts on the same switch) fills it again from the new source; what
 * was already told is not told again.
 */
onSpeakeasySwitch(() => {
  // Your flare still mining was begun somewhere else: its work stops, and it goes out, back in the bag (mine).
  const own = useFlares.getState().own
  if (own?.phase === 'mining' && !sameRoom(own.room ?? null) && job) job.cancel()
  // Your flare burning was lit in another speakeasy: it burns on there, kept on this device, and is not yours here (its
  // out marker goes only to where it burns, putOutOnRelays). Back where it was lit, it is yours again.
  if (own?.phase === 'lit' && own.room && !sameRoom(own.room)) { stopTimers(); bump({ own: null }) }
  else if (!own) {
    const me = useCyberspace.getState().identity.pubkey
    const kept = me ? keptHere(me, clock()) : null
    if (kept) { bump({ own: kept }); burnUntilOut(kept) }
  }
  for (const f of book.live(clock())) heardBefore.add(f.id)
  if (heardBefore.size > 2000) heardBefore.clear()
  book.clear()
  pending = []
  bump({ live: [] })
})

/** Stop listening (tests). */
export function stopFlares(): void {
  stop?.()
  stop = null
  if (pruner !== null) clearInterval(pruner)
  pruner = null
}

/** For tests: everything forgotten. */
export function resetFlaresForTest(): void {
  stopFlares()
  if (job) job.cancel()
  job = null
  stopTimers()
  fizzOut()
  book.clear()
  heardBefore.clear()
  listeners.clear()
  batchListeners.clear()
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = null
  pending = []
  windowUntil = 0
  useFlares.setState({ live: [], own: null, version: 0 })
}

/**
 * The flares to draw for `me`, at `nowS`: your own (its fuse while it mines,
 * then its plume), and everyone else's burning, muted ones left out. Your own
 * read back from the relays is drawn once, as your own.
 */
export function shownFlares(s: Pick<FlaresState, 'live' | 'own'>, me: string, muted: ReadonlySet<string>, nowS: number): ShownFlare[] {
  const out: ShownFlare[] = []
  const own = s.own && s.own.owner === me ? s.own : null
  if (own) out.push({ key: `own:${own.createdAt}`, pubkey: me, at: own.at, plane: own.plane, block: own.block, createdAt: own.createdAt, expiresAt: own.createdAt + FLARE_LIFE_S, mine: true, ...(own.phase === 'mining' ? { mining: true } : {}) })
  for (const f of s.live) {
    if (f.pubkey === me && own) continue
    if (muted.has(f.pubkey) || !burning(f, nowS)) continue
    out.push({ key: f.id, pubkey: f.pubkey, at: f.at, plane: f.plane, block: f.block, createdAt: f.createdAt, expiresAt: f.expiresAt, mine: f.pubkey === me, ...(f.noBroadcast ? { noBroadcast: true } : {}) })
  }
  return out
}

/** The flares to draw now for the identity on screen. */
export function shownNow(): ShownFlare[] {
  return shownFlares(useFlares.getState(), useCyberspace.getState().identity.pubkey, useMutes.getState().muted.pubkeys, clock())
}

/** A flare's coordinate, as the `C` tag writes it: for a notification's VIEW. */
export function flareCoord(f: Pick<Flare, 'at' | 'plane'>): string {
  return positionHex(f.at, f.plane)
}
