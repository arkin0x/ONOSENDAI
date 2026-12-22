/**
 * placeRoom.ts: how much of what bags hold is kept in one place.
 *
 * lib/hidden.ts unbag opens each entry once and shares it, with a limit on
 * the total. This file keeps the count. One place is a cube of 2^12 gibsons
 * in one plane: every cube a scan asks about where you stand lies in one.
 *
 * - What you wrote yourself in your own bags is never counted and never left
 *   out.
 * - Your bags and those of people you follow have an allowance of their own
 *   (PLACE_CHARS), apart from everyone else's. What people you follow took of
 *   it never leaves out what your own bags place.
 * - Everyone else shares a second one, and cubes above 2^SMALL_HEIGHT take no
 *   more than WIDE_CHARS of it, so there is room for what is close by.
 * - Bags are read in turn (openInTurn): yours, those of people you follow,
 *   then the smallest cube first, each author held to a share while several
 *   have bags there, and what nobody used given back at the end. Within a
 *   bag, what stands nearest you comes first.
 * - Whatever is already open is there for every entry that names it, and a bag
 *   read again keeps what it had before anything new is taken in.
 *
 * Counted in characters as the relays send them. An object opened takes 6 to
 * 19 bytes of heap for each (measured 2026-12-22, the plainest pieces the
 * most), so 12 million are 70 to 230 MB, which a phone has. The largest build
 * on the relays that day, a city of 347 objects, is about 5 million, inline
 * pieces included. What is left out is not drawn, and
 * ?diag=1 says how many (placeRoomStats).
 *
 * Counts and names only: nothing here holds an object. Imports no store; who
 * you are, whom you trust and where you stand come from setRoomHost.
 */

import type { NostrEvent } from './events'
import type { Position } from './space'

/** The most kept in one place from everyone else's bags, and apart from it from yours and those of people you follow, in characters. */
export const PLACE_CHARS = 12_000_000
/** The most of everyone else's that cubes above 2^SMALL_HEIGHT may take. */
export const WIDE_CHARS = 9_000_000
export const SMALL_HEIGHT = 8
/** The most shares an allowance is divided into while several authors have bags to read. */
export const AUTHOR_SHARES = 4
/** What one placement counts, beside the object it places. */
export const ENTRY_CHARS = 300
/** How many objects a bag asks for first, and the most at once after. */
export const FIRST_ASKED = 100
export const MOST_ASKED = 400
/** The height of the cube that is one place. */
const PLACE_HEIGHT = 12
/** Places remembered, the one longest unused first out. */
const PLACES_KEPT = 128

export interface RoomHost {
  /** Your public key, or null when signed out. */
  me: () => string | null
  /** Whether you follow this author. */
  trusts: (author: string) => boolean
  /** Where you stand, or null. */
  at: () => { position: Position; plane: number } | null
}

const nobody: RoomHost = { me: () => null, trusts: () => false, at: () => null }
let host: RoomHost = nobody
export function setRoomHost(h: RoomHost | null): void { host = h ?? nobody }
/** Where you stand now, for reading what is nearest first. */
export function standingAt(): { position: Position; plane: number } | null { return host.at() }

interface Pool { chars: number; byAuthor: Map<string, number> }
interface Held { size: number; bags: number; author: string; pool: Pool | null }
interface Place { trusted: Pool; others: Pool; held: Map<string, Held>; bags: Map<string, BagRoom> }

const newPool = (): Pool => ({ chars: 0, byAuthor: new Map() })
const places = new Map<string, Place>()
let leftOut = 0
let seen = 0
let seenChars = 0

/** An event's size, near enough, without writing it out. */
export function sizeOf(ev: Pick<NostrEvent, 'content' | 'tags'>): number {
  let n = 300 + (typeof ev.content === 'string' ? ev.content.length : 0)
  if (Array.isArray(ev.tags)) for (const t of ev.tags) for (const v of t) n += v.length + 3
  return n
}

/** How a bag is read when others are read with it (openInTurn). */
export interface Turn {
  /** How many authors the allowance is divided between: 1 is all of it. */
  share: number
  /** Read as those you trust are: a tutorial guide's own bag. */
  trusted?: boolean
  /** Read again with what nobody used: never answered from an earlier opening. */
  again?: boolean
  /** Set by the reading: something was left out that would have fitted without the share. */
  heldBack?: boolean
}

/** What one opening of one bag has taken in. */
export class BagRoom {
  private readonly names = new Set<string>()
  private asked = 0
  /** Placements left out. */
  left = 0

  constructor(private readonly place: Place, private readonly address: string, private readonly author: string, private readonly height: number, private readonly turn: Turn) {}

  private get own(): boolean { return this.author === host.me() }
  private get pool(): Pool { return this.own || this.turn.trusted || host.trusts(this.author) ? this.place.trusted : this.place.others }

  /** How much more this bag may take in, with its share or without. */
  room(share: number = this.turn.share): number {
    const pool = this.pool
    const most = pool === this.place.others && this.height > SMALL_HEIGHT ? WIDE_CHARS : PLACE_CHARS
    // Yours is held to what is yours alone: what others took never leaves it out.
    const left = most - (this.own ? pool.byAuthor.get(this.author) ?? 0 : pool.chars)
    return Math.max(0, share > 1 ? Math.min(left, PLACE_CHARS / share - (pool.byAuthor.get(this.author) ?? 0)) : left)
  }

  /** Whether `name` is open in this place already. */
  has(name: string): boolean { return this.place.held.has(name) }

  /** Take `name` in, or say it does not fit. `by`: who wrote it. */
  take(name: string, size: number, by: string, always = false): boolean {
    if (this.names.has(name)) return true
    const was = this.place.held.get(name)
    const more = size - (was?.size ?? 0)
    // Yours, in your own bag: not counted.
    const pool = this.own && by === this.author ? null : was ? was.pool : this.pool
    if (pool && !always && more > 0 && more > this.room()) {
      if (this.turn.share > 1 && more <= this.room(1)) this.turn.heldBack = true
      return false
    }
    const h = was ?? { size: 0, bags: 0, author: this.author, pool }
    this.place.held.set(name, h)
    h.bags++
    h.size = size
    if (pool) {
      pool.chars += more
      pool.byAuthor.set(h.author, (pool.byAuthor.get(h.author) ?? 0) + more)
    }
    this.names.add(name)
    return true
  }

  /** Take in the bag itself, what stands inline in it included. */
  takeBag(size: number): boolean { return this.take(`bag ${this.address}`, size, this.author) }

  /** Count `n` placements of an object taken in: with it, whatever the room. */
  takePlaced(name: string, n: number): void { this.take(`placed ${this.address} ${name}`, n * ENTRY_CHARS, this.author, true) }

  /** What the bag names now: what only its last reading named makes room for the rest. */
  naming(names: ReadonlySet<string>): void {
    const before = this.place.bags.get(this.address)
    if (before && before !== this) before.release((name) => !name.startsWith('bag ') && !names.has(name))
  }

  /** How many objects to ask for next: a few, then what should fit, at most twice as many as the last time. */
  step(): number {
    const most = this.asked ? Math.min(MOST_ASKED, this.asked * 2) : FIRST_ASKED
    this.asked = seen === 0 ? most : Math.max(1, Math.min(most, Math.ceil(this.room() / (seenChars / seen))))
    return this.asked
  }

  /** The bag opened: this reading stands, and what only the one before it named is let go. */
  keep(): void {
    const before = this.place.bags.get(this.address)
    this.place.bags.set(this.address, this)
    if (before && before !== this) before.release()
    leftOut += this.left
  }

  /** The bag did not open, or a newer reading stands: what only it named no longer counts. */
  release(which: (name: string) => boolean = () => true): void {
    for (const name of [...this.names]) {
      if (!which(name)) continue
      this.names.delete(name)
      const h = this.place.held.get(name)
      if (!h || --h.bags > 0) continue
      this.place.held.delete(name)
      if (!h.pool) continue
      h.pool.chars -= h.size
      const left = (h.pool.byAuthor.get(h.author) ?? 0) - h.size
      if (left > 0) h.pool.byAuthor.set(h.author, left)
      else h.pool.byAuthor.delete(h.author)
    }
  }
}

/** Note an object's size as it came, for how many to ask for next. */
export function noteSize(size: number): void { seen++; seenChars += size }

/** Where a bag's reading is counted: the place its region lies in, or, when that is not known, the one it was read in before. */
export function roomFor(outer: Pick<NostrEvent, 'pubkey' | 'tags'>, origin: { at: Position; plane: number } | undefined, height: number | undefined, turn: Turn = { share: 1 }): BagRoom {
  const d = outer.tags.find((t) => t[0] === 'd')?.[1] ?? ''
  const address = `${outer.pubkey}:${d}`
  let key = `d:${d}`
  if (origin) {
    const h = BigInt(Math.max(PLACE_HEIGHT, height ?? 0))
    key = `${origin.plane}:${h}:${origin.at.x >> h}:${origin.at.y >> h}:${origin.at.z >> h}`
  } else {
    for (const [k, p] of places) if (p.bags.has(address)) { key = k; break }
  }
  const place = places.get(key) ?? { trusted: newPool(), others: newPool(), held: new Map(), bags: new Map() }
  places.delete(key)
  places.set(key, place)
  if (places.size > PLACES_KEPT) places.delete(places.keys().next().value!)
  return new BagRoom(place, address, outer.pubkey, height ?? 0, turn)
}

/**
 * Open these bags in turn (see the top), and answer what each came to in the
 * order they were given, so what is drawn does not depend on the turns. A bag
 * held to its author's share is opened again at the end, with what is left.
 */
export async function openInTurn<T, R>(list: readonly T[], of: (t: T) => { author: string; height: number; trusted?: boolean }, open: (t: T, turn: Turn) => Promise<R>): Promise<R[]> {
  const me = host.me()
  const bags = list.map((t, i) => {
    const { author, height, trusted } = of(t)
    return { t, i, author, height, trusted, rank: author === me || trusted ? 0 : host.trusts(author) ? 1 : 2 }
  })
  const authors = [0, 1, 2].map((r) => new Set(bags.filter((b) => b.rank === r).map((b) => b.author)).size)
  bags.sort((a, b) => a.rank - b.rank || a.height - b.height || a.i - b.i)
  const out = new Array<R>(list.length)
  const again: typeof bags = []
  for (const b of bags) {
    const turn: Turn = { share: b.rank === 0 ? 1 : Math.min(AUTHOR_SHARES, authors[b.rank]), ...(b.trusted ? { trusted: true } : {}) }
    out[b.i] = await open(b.t, turn)
    if (turn.heldBack) again.push(b)
  }
  for (const b of again) out[b.i] = await open(b.t, { share: 1, again: true })
  return out
}

/** Forget every place: on a change of identity, and in tests. */
export function forgetPlaceRoom(): void { places.clear(); leftOut = 0; seen = 0; seenChars = 0 }

/** For ?diag=1: the places counted, the fullest one's two allowances, and the placements left out so far. */
export function placeRoomStats(): { places: number; most: { others: number; trusted: number }; leftOut: number } {
  let others = 0
  let trusted = 0
  for (const p of places.values()) { others = Math.max(others, p.others.chars); trusted = Math.max(trusted, p.trusted.chars) }
  return { places: places.size, most: { others, trusted }, leftOut }
}
