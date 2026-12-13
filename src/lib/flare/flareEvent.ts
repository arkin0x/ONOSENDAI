/**
 * flareEvent.ts - the beacon flare as an event (owner's rulings of 2026-12-11).
 *
 * A flare is public: a replaceable event (kind FLARE_KIND, 10000 to 19999, so
 * one live flare per pubkey) carrying where it burns, the player's latest
 * action on their chain and the block that colours it, unencrypted. It
 * expires (NIP-40) FLARE_LIFE_S after its created_at, so a late arrival still
 * sees it and the relay drops it after.
 *
 * Lit, it carries NIP-13 work on its id, FLARE_BITS leading zero bits, with
 * that target committed in its nonce tag: some 8 s of mining on a mid phone
 * ("it can be gamed but that's ok"), the flare's fuse. A reader ignores a lit flare short
 * of it. Mining starts with the template's created_at, and its expiration is
 * committed in the mined tags, so a flare is live for a little less than ten
 * minutes once it lands.
 *
 * Put out (picked up early), it is replaced by an `out` event: no work (it can
 * only end the signer's own flare) and an expiration OUT_LINGER_S after it.
 * A reader takes it as out at once; the linger only keeps the relay from
 * refusing an out marker that a slow clock would call expired on arrival,
 * which would leave the lit flare standing there until its own expiry.
 *
 * Readers keep one flare per pubkey (FlareBook): a pubkey's next flare is
 * hidden until FLARE_LIFE_S after the created_at of the one before, whether
 * or not that one was put out early.
 *
 * Tags of a lit flare, in this order (the nonce last, as the miner wants it):
 *   ["C", <coordinate, 64 hex>], ["X"], ["Y"], ["Z"], ["S"] (the sector
 *   tags every action carries), ["e", <latest action id>, "", "chain"],
 *   ["block", "<block id>"], ["expiration", "<created_at + 600>"],
 *   ["alt", ALT], ["client", ...], ["nonce", "<n>", "<target>"].
 *
 * Pure: no store, no relay.
 */

import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { hexToBytes, positionHex, sectorTags, type EventTemplate, type NostrEvent } from '../events'
import { leadingZeros } from '../avatarMine'
import type { Position } from '../space'

/**
 * The flare's kind: replaceable (owner's ruling of 2026-12-11: 13334). 13333, the first choice, is already used in the
 * wild by a geohash location app; 13334 had no events on eight public relays and is not in the NIP index.
 */
export const FLARE_KIND = 13334
/**
 * The work a lit flare carries, in leading zero bits of its id: 2^20 tries,
 * about a million, some 8 s on a mid phone with the app's miner (owner,
 * 2026-12-11: the flare fizzes for as long as its work runs, then goes off,
 * so the work is the fuse; it was 2^23, about a minute). Measured on
 * agent-hub under load: about 125,000 tries a second on one core, so 2^20
 * is about 8.4 s on one core, less with the app's workers (the PR states
 * it). Every reader holds to the same number.
 */
export const FLARE_BITS = 20
/** How long a flare burns, seconds: its expiration is created_at plus this. */
export const FLARE_LIFE_S = 600
/** An out marker's expiration, seconds after its created_at: "at once", with room for a slow clock. */
export const OUT_LINGER_S = 30
/** How far ahead of a reader's clock a flare's created_at may be, seconds. */
export const FUTURE_SLACK_S = 120
/** What a client that does not know the kind shows (NIP-31). */
export const FLARE_ALT = 'Cyberspace beacon flare'
/** The tag naming the action it was lit from. */
export const CHAIN_MARK = 'chain'

/** A flare as a reader holds it. */
export interface Flare {
  id: string
  pubkey: string
  at: Position
  plane: Plane
  /** The block that colours it. */
  block: number
  /** The latest action on its lighter's chain when it was lit. */
  chainId: string
  createdAt: number
  expiresAt: number
  /** Put out early: when its out marker was made (unix s). */
  outAt?: number
  /** The lighter asked TV not to show it (spec §8.13). */
  noBroadcast?: boolean
}

/** An out marker as read. */
export interface FlareOut {
  pubkey: string
  createdAt: number
}

const HEX64 = /^[0-9a-f]{64}$/

/** What a lit flare's template needs. */
export interface LightInput {
  at: Position
  plane: Plane
  block: number
  chainId: string
  createdAt: number
}

/** A lit flare's template, before its work: the nonce tag goes last, written by the miner (lib/avatarMine.ts nonceTagged). */
export function flareTemplate(i: LightInput): EventTemplate {
  return {
    kind: FLARE_KIND,
    created_at: i.createdAt,
    content: '',
    tags: [
      ['C', positionHex(i.at, i.plane)],
      ...sectorTags(i.at),
      ['e', i.chainId, '', CHAIN_MARK],
      ['block', String(i.block)],
      ['expiration', String(i.createdAt + FLARE_LIFE_S)],
      ['alt', FLARE_ALT],
    ],
  }
}

/** The out marker that replaces a lit flare: no work, gone almost at once. */
export function outTemplate(createdAt: number): EventTemplate {
  return {
    kind: FLARE_KIND,
    created_at: createdAt,
    content: '',
    tags: [['status', 'out'], ['expiration', String(createdAt + OUT_LINGER_S)], ['alt', FLARE_ALT]],
  }
}

const tagOf = (ev: Pick<NostrEvent, 'tags'>, name: string): string[] | undefined => ev.tags.find((t) => t[0] === name)

/** Whether an event carries `bits` of NIP-13 work: its id's leading zero bits, and the target its nonce tag commits to, both at least `bits`. */
export function workHolds(ev: Pick<NostrEvent, 'id' | 'tags'>, bits: number = FLARE_BITS): boolean {
  if (!HEX64.test(ev.id)) return false
  const nonce = tagOf(ev, 'nonce')
  const target = Number(nonce?.[2])
  if (!nonce || !Number.isInteger(target) || target < bits) return false
  return leadingZeros(hexToBytes(ev.id)) >= bits
}

/** Whether an event is an out marker. */
export function isOut(ev: Pick<NostrEvent, 'kind' | 'tags'>): boolean {
  return ev.kind === FLARE_KIND && tagOf(ev, 'status')?.[1] === 'out'
}

/** An out marker as read, or null when it is not one, or comes from the future. */
export function readOut(ev: NostrEvent, nowS: number): FlareOut | null {
  if (!isOut(ev) || !HEX64.test(ev.pubkey) || !Number.isInteger(ev.created_at)) return null
  if (ev.created_at > nowS + FUTURE_SLACK_S) return null
  return { pubkey: ev.pubkey, createdAt: ev.created_at }
}

/**
 * A lit flare as read, or null when it is not a valid one now: its kind, its
 * coordinate, its block, its chain action, its expiration exactly
 * FLARE_LIFE_S after its created_at and not yet passed, a created_at not from
 * the future, and its work (`bits`, FLARE_BITS but in tests).
 */
export function readFlare(ev: NostrEvent, nowS: number, bits: number = FLARE_BITS): Flare | null {
  if (ev.kind !== FLARE_KIND || isOut(ev) || !HEX64.test(ev.pubkey) || !Number.isInteger(ev.created_at)) return null
  if (ev.created_at > nowS + FUTURE_SLACK_S) return null
  const exp = Number(tagOf(ev, 'expiration')?.[1])
  if (!Number.isInteger(exp) || exp !== ev.created_at + FLARE_LIFE_S || exp <= nowS) return null
  const c = tagOf(ev, 'C')?.[1]
  if (!c || !HEX64.test(c)) return null
  const block = Number(tagOf(ev, 'block')?.[1])
  if (!Number.isInteger(block) || block < 1 || block > 255) return null
  const chain = ev.tags.find((t) => t[0] === 'e' && t[3] === CHAIN_MARK)?.[1]
  if (!chain || !HEX64.test(chain)) return null
  if (!workHolds(ev, bits)) return null
  let at: Position
  let plane: Plane
  try {
    const p = coordToXyz(hexToCoord(c))
    at = { x: p.x, y: p.y, z: p.z }
    plane = p.plane as Plane
  } catch { return null }
  const flare: Flare = { id: ev.id, pubkey: ev.pubkey, at, plane, block, chainId: chain, createdAt: ev.created_at, expiresAt: exp }
  if (ev.tags.some((t) => t[0] === 'no-broadcast')) flare.noBroadcast = true
  return flare
}

/** Whether a flare is burning at `nowS`: not out, not expired. */
export function burning(f: Pick<Flare, 'outAt' | 'expiresAt'>, nowS: number): boolean {
  return f.outAt === undefined && nowS < f.expiresAt
}

/** The most flares a reader holds at once: the newest kept (a flood of keys cannot grow it without end). */
export const FLARES_HELD = 64
/** The most out markers kept waiting for their flare (a flood of keys cannot grow it without end). */
export const OUTS_HELD = 64

/**
 * The flares a reader holds: one per pubkey, at most FLARES_HELD, the newest
 * kept. A pubkey's next flare is hidden until FLARE_LIFE_S after the
 * created_at of the one before (the first seen wins its ten minutes), and an
 * out marker ends the flare it follows. An out marker that comes before its
 * flare (relays answer in any order) is kept for FLARE_LIFE_S, the newest per
 * pubkey and at most OUTS_HELD, and ends the flare when it comes: dropped, the
 * flare looked lit for its whole ten minutes (review of #1250).
 */
export class FlareBook {
  private byKey = new Map<string, Flare>()
  /** Out markers that came before their flare: pubkey to the marker's created_at. */
  private outs = new Map<string, number>()

  /**
   * Take an event in. 'lit' for a flare newly shown, 'out' for one put out by
   * it, null for anything else (invalid, hidden by the one-per-pubkey rule,
   * already held, older than every one of FLARES_HELD held, or an out marker
   * with nothing to end).
   */
  add(ev: NostrEvent, nowS: number, bits: number = FLARE_BITS): 'lit' | 'out' | null {
    if (isOut(ev)) {
      const o = readOut(ev, nowS)
      if (!o) return null
      const f = this.byKey.get(o.pubkey)
      if (!f) { this.keepOut(o.pubkey, o.createdAt, nowS); return null }
      // Already out: a later marker may be for this pubkey's next flare, still to come.
      if (f.outAt !== undefined) { if (o.createdAt > f.outAt) this.keepOut(o.pubkey, o.createdAt, nowS); return null }
      if (o.createdAt < f.createdAt) return null
      this.byKey.set(o.pubkey, { ...f, outAt: o.createdAt })
      return 'out'
    }
    const f = readFlare(ev, nowS, bits)
    if (!f) return null
    const had = this.byKey.get(f.pubkey)
    if (had && (had.id === f.id || f.createdAt < had.createdAt + FLARE_LIFE_S)) return null
    // Its out marker came first: it is held already out, and never announced as lit.
    const out = this.outs.get(f.pubkey)
    const early = out !== undefined && out >= f.createdAt
    if (early) this.outs.delete(f.pubkey)
    this.byKey.set(f.pubkey, early ? { ...f, outAt: out } : f)
    if (this.byKey.size > FLARES_HELD) {
      let oldest: Flare | null = null
      for (const x of this.byKey.values()) if (!oldest || x.createdAt < oldest.createdAt) oldest = x
      if (oldest) this.byKey.delete(oldest.pubkey)
      if (oldest && oldest.pubkey === f.pubkey) return null
    }
    return early ? 'out' : 'lit'
  }

  /** Keep an out marker with no flare yet: the newest per pubkey, for FLARE_LIFE_S, at most OUTS_HELD (the oldest let go). */
  private keepOut(pubkey: string, createdAt: number, nowS: number): void {
    if (nowS >= createdAt + FLARE_LIFE_S) return
    const had = this.outs.get(pubkey)
    if (had !== undefined && had >= createdAt) return
    this.outs.delete(pubkey)
    this.outs.set(pubkey, createdAt)
    if (this.outs.size > OUTS_HELD) {
      let oldest: [string, number] | null = null
      for (const e of this.outs) if (!oldest || e[1] < oldest[1]) oldest = e
      if (oldest) this.outs.delete(oldest[0])
    }
  }

  /** How many early out markers are kept (tests). */
  get outsHeld(): number {
    return this.outs.size
  }

  /** A pubkey's flare, burning or not, while held. */
  get(pubkey: string): Flare | undefined {
    return this.byKey.get(pubkey)
  }

  /** How many flares are held. */
  get size(): number {
    return this.byKey.size
  }

  /** Every flare burning at `nowS`, newest first. */
  live(nowS: number): Flare[] {
    return [...this.byKey.values()].filter((f) => burning(f, nowS)).sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Forget flares whose ten minutes are over (their one-per-pubkey hold with them). */
  prune(nowS: number): void {
    for (const [k, f] of this.byKey) if (nowS >= f.createdAt + FLARE_LIFE_S) this.byKey.delete(k)
    for (const [k, at] of this.outs) if (nowS >= at + FLARE_LIFE_S) this.outs.delete(k)
  }

  /** Forget everything (tests). */
  clear(): void {
    this.byKey.clear()
    this.outs.clear()
  }
}

/** When `pubkey` may light its next flare, unix s, after one lit at `lastLit` (unix s, or null for none held). */
export function nextFlareAt(lastLit: number | null): number {
  return lastLit === null ? 0 : lastLit + FLARE_LIFE_S
}
