/**
 * placeRoom.ts: how much of what bags hold is kept in one place.
 *
 * lib/hidden.ts unbag opens each entry once and shares it, with a limit on
 * the total. This file keeps the count. One place is a cube of 2^12 gibsons
 * in one plane: every cube a scan asks about where you stand lies in one.
 *
 * - What you wrote yourself in your own bags is never counted and never left
 *   out. What your bags place by others is held to an allowance that is yours
 *   alone.
 * - The bags of people you follow have an allowance (PLACE_CHARS), and
 *   everyone else shares a second one, of which cubes above 2^SMALL_HEIGHT
 *   take no more than WIDE_CHARS, so there is room for what is close by.
 * - Of each, KEPT_BACK is for authors who hold less than their share
 *   (1 / AUTHOR_SHARES), so there is room for a newcomer.
 * - Bags are read in turn (openInTurn): yours, those of people you follow,
 *   then the smallest cube first, each author held to a share while several
 *   have bags there, and what nobody used given back at the end. Within a
 *   bag, what stands nearest you comes first.
 * - The limit refuses what is new and never takes away what is shown: a
 *   bag read again keeps every piece it still names, a newer version there is
 *   no room for leaves the one before it standing, and of an object the
 *   newest version met here is the one drawn, whichever relay answers.
 * - Only once you have gone on by MOVED_FAR does what is held give way
 *   (makeRoom), and only what is then that far from you, by its nearest edge
 *   (lib/findReach.ts), and past all that is drawn from where you stand
 *   (RoomHost sight): within a bag read again, what is now far to what is now
 *   near; and bags whose cube you have left, to those you are nearer. The
 *   farthest first. What gave way leaves the screen (RoomHost letGo) and is
 *   read again when you come back (wantsAgain), and, without a step, once it
 *   is within what is drawn (backInSight, store/comeBack.ts).
 * - An object several entries or bags place counts once, for the first.
 *
 * Counted in characters as the relays send them. An object opened takes 6 to
 * 19 bytes of heap for each (measured 2026-12-22, the plainest pieces the
 * most), so 12 million are 70 to 230 MB, which a phone has. The largest build
 * on the relays that day, a city of 347 objects, is about 5 million, inline
 * pieces included. What is left out is not drawn: the list of what is here
 * says so (somethingLeftOut) and ?diag=1 how much (placeRoomStats).
 *
 * Counts, names and the events that are open here. Imports no store; who you
 * are, whom you trust and where you stand come from setRoomHost.
 */

import type { NostrEvent } from './events'
import type { Hidden } from './hidden'
import type { Position } from './space'

/** The most kept in one place from everyone else's bags, and apart from it from those of people you follow, in characters. */
export const PLACE_CHARS = 12_000_000
/** The most of everyone else's that cubes above 2^SMALL_HEIGHT may take. */
export const WIDE_CHARS = 10_000_000
export const SMALL_HEIGHT = 8
/** The most shares an allowance is divided into while several authors have bags to read. */
export const AUTHOR_SHARES = 4
/** The part of an allowance only an author holding less than its share may use. */
export const KEPT_BACK = 2_000_000
/** What one placement counts, beside the object it places. */
export const ENTRY_CHARS = 300
/** How far past the limit something already here may grow when its author edits it: a few of the largest events. */
export const EDIT_CHARS = 1_000_000
/** How far you go, in gibsons, before what a bag left out is weighed again by how near it stands, and how far from you anything is that gives way. */
export const MOVED_FAR = 256n
/** Room that must have come free before it is worth reading again for. */
const WORTH_CHARS = 50_000
/** The height of the cube that is one place. */
const PLACE_HEIGHT = 12
/** Places remembered, the one longest unused first out. */
const PLACES_KEPT = 128

/** Something that gave way: one bag's finds, all of them (`names` null) or those these names placed (lib/hidden.ts refName). */
export interface GaveWay { author: string; lookupId: string; names: ReadonlySet<string> | null }

export interface RoomHost {
  /** Your public key, or null when signed out. */
  me: () => string | null
  /** Whether you follow this author. */
  trusts: (author: string) => boolean
  /** Where you stand, or null. */
  at: () => { position: Position; plane: number } | null
  /** How far from there anything is drawn now, in gibsons: with the zoom, and with a view that reaches further. */
  sight?: () => number
  /** The bags that hold a door you opened and have not closed, by address (`author:lookup id`): the door stands in the bag itself, and its room on the door. */
  openDoors?: () => ReadonlySet<string>
  /** What a bag was opened from when it was last read, as this device keeps it, by entry (lib/hidden.ts entryKey). */
  saved?: (author: string, lookupId: string) => Readonly<Record<string, NostrEvent>> | undefined
  /** Take these off the screen, and let go of them. */
  letGo?: (gone: readonly GaveWay[]) => void
}

const nobody: RoomHost = { me: () => null, trusts: () => false, at: () => null }
let host: RoomHost = nobody
export function setRoomHost(h: RoomHost | null): void { host = h ?? nobody }
/** Where you stand now, for reading what is nearest first. */
export function standingAt(): { position: Position; plane: number } | null { return host.at() }

interface Pool { chars: number; byAuthor: Map<string, number> }
interface Held { size: number; bags: number; author: string; pool: Pool | null; /** Read as trusted, whoever wrote it (Turn trusted). */ given: boolean; /** The version of it that is open here. */ ev: NostrEvent | null }
/** The cube a bag is sealed to. */
interface Region { at: Position; height: number; plane: number }
/** What a bag left out: how many placements, where those stood that were on screen before (`rest`: there are others), and where you stood and what more it could have taken in then. */
interface Left { stood: readonly Standing[]; rest: boolean; id: string; createdAt: number; lookupId: string; author: string; region: Region | null; n: number; at: Position | null; could: number }
interface Place {
  /** One allowance for you alone, one for those you follow, one for everyone else. */
  own: Pool
  trusted: Pool
  others: Pool
  held: Map<string, Held>
  bags: Map<string, BagRoom>
  left: Map<string, Left>
}

const newPool = (): Pool => ({ chars: 0, byAuthor: new Map() })
/** `h` no longer counts in `pool`. */
function uncount(pool: Pool, h: Held): void {
  pool.chars -= h.size
  const left = (pool.byAuthor.get(h.author) ?? 0) - h.size
  if (left > 0) pool.byAuthor.set(h.author, left)
  else pool.byAuthor.delete(h.author)
}
const places = new Map<string, Place>()
let leftOut = 0
const listeners = new Set<() => void>()
function changed(): void { for (const l of listeners) l() }
/** Hear of a change to what is left out (somethingLeftOut); the return stops it. */
export function onRoomChange(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener) } }

/** An event's size, near enough, without writing it out. */
export function sizeOf(ev: Pick<NostrEvent, 'content' | 'tags'>): number {
  let n = 300 + (typeof ev.content === 'string' ? ev.content.length : 0)
  if (Array.isArray(ev.tags)) for (const t of ev.tags) for (const v of t) n += v.length + 3
  return n
}

/** How far `at` is outside a region, by the sum over its axes: 0 inside it. Null when either is not known, or they are in two planes. */
function outside(region: Region | null, here: { position: Position; plane: number } | null): bigint | null {
  if (!region || !here || region.plane !== here.plane) return null
  const side = 1n << BigInt(region.height)
  const off = (lo: bigint, v: bigint): bigint => (v < lo ? lo - v : v >= lo + side ? v - (lo + side - 1n) : 0n)
  return off(region.at.x, here.position.x) + off(region.at.y, here.position.y) + off(region.at.z, here.position.z)
}

const straight = (a: Position, b: Position): number => Math.hypot(Number(a.x - b.x), Number(a.y - b.y), Number(a.z - b.z))
/** Whether you have gone on by `step` since you stood at `was`. */
function wentOn(was: Position | null, step: bigint = MOVED_FAR): boolean {
  const here = host.at()
  return !!here && !!was && straight(here.position, was) >= Number(step)
}

/** What a bag put somewhere: the name of what it places (null: it stands in the bag itself), where, and how far it reaches (lib/findReach.ts). */
export interface Standing { name: string | null; at: Position; far: number; past: number }

/** How far the nearest edge of `s` is from `here`; nothing of it stands more than `past` outside its bag's cube. */
function edgeOf(s: Standing, region: Region | null, here: Position): number {
  const edge = straight(s.at, here) - s.far
  if (!region || edge === Infinity) return Math.max(0, edge)
  const side = 1n << BigInt(region.height)
  const off = (lo: bigint, v: bigint): number => Number(v < lo ? lo - v : v >= lo + side ? v - (lo + side - 1n) : 0n)
  return Math.max(0, edge, Math.hypot(off(region.at.x, here.x), off(region.at.y, here.y), off(region.at.z, here.z)) - s.past)
}

/** Nearer than this nothing gives way. */
function clearOf(): number { return Math.max(Number(MOVED_FAR), host.sight?.() ?? 0) }

/** How a bag is read when others are read with it (openInTurn). */
export interface Turn {
  /** How many authors the allowance is divided between: 1 is all of it. */
  share: number
  /** Read as those you trust are: a tutorial guide's own bag, a game's world. */
  trusted?: boolean
  /** Read again with what nobody used: never answered from an earlier opening. */
  again?: boolean
  /** Hears what stands in the bag itself before the objects it refers to have come (lib/hidden.ts openBag). */
  inline?: (items: Hidden[]) => void
  /** Set by the reading: something was left out that would have fitted without the share. */
  heldBack?: boolean
  /** Set by the reading: something was left out. */
  partly?: boolean
}

/** What one opening of one bag takes in. */
export class BagRoom {
  /** What this reading has taken in, by name. */
  private readonly names = new Set<string>()
  /** The names still to come, nearest first (naming), and how many of them are taken or passed. */
  private order: readonly string[] = []
  private passed = 0
  private gone: GaveWay[] = []
  /** Placements left out, and the names of what they place. */
  left = 0
  /** The most that landed for this bag at once (lib/arrivals.ts). */
  landed = 0
  private readonly leftNames = new Set<string>()

  constructor(
    private readonly place: Place,
    private readonly address: string,
    readonly bag: Pick<NostrEvent, 'id' | 'pubkey' | 'created_at' | 'tags'>,
    readonly region: Region | null,
    private readonly height: number,
    private readonly turn: Turn,
    /** A room behind a door: you opened it by hand, and no scan reads it again, so it never gives way. */
    private readonly stays: boolean,
  ) {}

  private get author(): string { return this.bag.pubkey }
  private get own(): boolean { return this.author === host.me() }
  private get pool(): Pool { return this.own ? this.place.own : this.turn.trusted || host.trusts(this.author) ? this.place.trusted : this.place.others }
  /** A newer version of this bag stands already: opened as asked, this one takes nothing from it and is not counted. */
  private get superseded(): boolean { return (this.place.bags.get(this.address)?.bag.created_at ?? 0) > this.bag.created_at }
  /** The reading before this one. */
  private get before(): BagRoom | undefined { const b = this.place.bags.get(this.address); return b === this || this.superseded ? undefined : b }

  get landedBefore(): number { return this.before?.landed ?? 0 }
  /** Where you stood when it was read, or, read again since without going on, the first time. */
  private at: Position | null = host.at()?.position ?? null
  private get goneOn(): boolean { return wentOn(this.at) }

  /** What it put where. */
  private stands: readonly Standing[] = []
  standing(list: readonly Standing[]): void { this.stands = list; this.near = null }
  /** How near each thing it placed is to you, by its nearest edge, and the nearest of all: worked out once for where you stand. */
  private near: { here: Position; of: Map<string, number>; all: number } | null = null
  private get edges(): { of: Map<string, number>; all: number } {
    const here = host.at()?.position
    if (!here) return { of: new Map(), all: 0 }
    if (this.near?.here === here) return this.near
    const of = new Map<string, number>()
    let all = Infinity
    for (const s of this.stands) {
      const edge = edgeOf(s, this.region, here)
      if (edge < all) all = edge
      if (s.name !== null && edge < (of.get(s.name) ?? Infinity)) of.set(s.name, edge)
    }
    this.near = { here, of, all }
    return this.near
  }

  /** How much more this bag may take in as things stand, with its share or without. */
  room(share: number = this.turn.share): number {
    const pool = this.pool
    const most = pool === this.place.others && this.height > SMALL_HEIGHT ? WIDE_CHARS : PLACE_CHARS
    const left = most - pool.chars
    if (this.own) return Math.max(0, left)
    const has = pool.byAuthor.get(this.author) ?? 0
    const any = Math.max(left - KEPT_BACK, Math.min(left, most / AUTHOR_SHARES - has))
    return Math.max(0, share > 1 ? Math.min(any, most / share - has) : any)
  }

  /** How much it could take in once all that may give way to it has. */
  could(): number {
    let n = this.room(1)
    for (const b of this.farther()) n += b.weight()
    return n
  }

  /** What only this bag holds. */
  private weight(): number {
    let n = 0
    for (const name of this.names) { const h = this.place.held.get(name); if (h && h.pool && h.bags === 1) n += h.size }
    return n
  }

  /** The bags that may give way to this one: of the same allowance, their cubes left behind since they were read, farther than this one's, and all of each out of sight. The farthest first. */
  private farther(): BagRoom[] {
    if (this.own) return []
    const here = host.at()
    const mine = outside(this.region, here)
    if (mine === null) return []
    const out: Array<{ b: BagRoom; edge: number }> = []
    const clear = clearOf()
    for (const b of this.place.bags.values()) {
      if (b === this || b.address === this.address || b.stays || b.own || b.pool !== this.pool) continue
      const d = outside(b.region, here)
      if (d !== null && d > mine && b.goneOn && b.edges.all >= clear) out.push({ b, edge: b.edges.all })
    }
    if (out.length === 0) return []
    // One that holds a door stays while the door's room is open.
    const doors = host.openDoors?.()
    return out.filter((x) => !doors?.has(x.b.address)).sort((a, b) => (a.edge === b.edge ? 0 : b.edge - a.edge)).map((x) => x.b)
  }

  /** Let what is far give way until `more` fits: whether it does. */
  private makeRoom(more: number): boolean {
    if (more <= this.room()) return true
    // You have gone on: what this bag had that is out of sight and farther than what is weighed now. Only what no other bag holds frees anything.
    const before = this.before
    if (before?.goneOn) {
      const { of } = before.edges
      const clear = clearOf()
      const edge = (name: string): number => of.get(name) ?? Infinity
      const far = this.order.slice(this.passed + 1).filter((name) => !this.names.has(name) && before.names.has(name) && edge(name) >= clear)
      for (const name of far.sort((a, b) => (edge(a) === edge(b) ? 0 : edge(b) - edge(a)))) {
        before.release((n) => n === name || n === placedName(this.address, name))
        if (more <= this.room()) return true
      }
    }
    // Its share is its author's own: only another bag of the same author makes more of it.
    const shareBound = (): boolean => this.turn.share > 1 && more <= this.room(1)
    for (const b of this.farther()) {
      if (shareBound() && b.author !== this.author) continue
      b.giveWay(this.gone)
      if (more <= this.room()) return true
    }
    return false
  }

  /** All of this bag gives way: its finds go, and it is read again when you come back to it. */
  private giveWay(gone: GaveWay[]): void {
    const n = [...this.names].filter((x) => !x.startsWith('bag ') && !x.startsWith('placed ')).length
    this.place.bags.delete(this.address)
    this.release()
    gone.push({ author: this.author, lookupId: this.lookupId, names: null })
    // Any room at all is worth coming back for.
    this.leave(Math.max(1, n), -WORTH_CHARS, this.stands, false)
  }

  private get lookupId(): string { return this.address.slice(this.address.indexOf(':') + 1) }
  /** `stood`: where what is left out now stood on screen, `rest`: whether there is more than that; as before, when not said. */
  private leave(n: number, could: number, stood?: readonly Standing[], rest = true): void {
    const was = this.place.left.get(this.address)
    this.place.left.set(this.address, { stood: stood ?? was?.stood ?? [], rest: stood ? rest : was?.rest ?? true, id: this.bag.id, createdAt: this.bag.created_at, lookupId: this.lookupId, author: this.author, region: this.region, n, at: host.at()?.position ?? null, could })
    changed()
  }

  /** Whether what this author wrote takes no room here: it is yours, and so is the bag. */
  isYours(author: string | null): boolean { return this.own && author === this.author }

  /** Whether `name` is open in this place already. */
  has(name: string): boolean { return this.place.held.has(name) }
  /** What `name` is counted at in this place, 0 when it is not open. */
  sizeHeld(name: string): number { return this.place.held.get(name)?.size ?? 0 }
  /** The version of `name` that is open here, or null. */
  known(name: string): NostrEvent | null { return this.place.held.get(name)?.ev ?? null }

  /** The version of it this device keeps with this bag: what gave way may be open nowhere, or in another bag at an older version, and is still never drawn older than it was. */
  saved(keys: readonly string[]): NostrEvent | null {
    const refs = host.saved?.(this.author, this.lookupId)
    for (const k of keys) if (refs?.[k]) return refs[k]
    return null
  }
  /** This is the version of `name` open here from now on. */
  opened(name: string, ev: NostrEvent): void { const h = this.place.held.get(name); if (h) h.ev = ev }
  /** Whether this reading holds `name`. */
  holds(name: string): boolean { return this.names.has(name) }
  /** Whether what it takes in counts with those you follow. */
  get trusted(): boolean { return this.pool === this.place.trusted }
  /** The author, for whom it counts. */
  get by(): string { return this.author }

  /** Take `name` in, or say it does not fit. `by`: who wrote it. */
  take(name: string, size: number, by: string, always = false): boolean {
    if (this.names.has(name)) return true
    // An older version's count changes nothing of the newer one's.
    if (this.superseded) size = Math.max(size, this.place.held.get(name)?.size ?? 0)
    // Yours, in your own bag: not counted.
    const yours = this.isYours(by)
    const grown = size - (this.place.held.get(name)?.size ?? 0)
    if (!yours && !always && grown > 0 && this.place.held.get(name)?.pool !== null && !this.makeRoom(grown)) {
      // Here already and edited larger: it may go a little past the limit rather than vanish.
      const edited = this.before?.names.has(name) && grown <= EDIT_CHARS + Math.min(0, PLACE_CHARS - this.pool.chars)
      if (!edited) {
        if (this.turn.share > 1 && grown <= this.room(1)) this.turn.heldBack = true
        return false
      }
    }
    // Read after makeRoom, which may have let go of a copy another bag held: then all of it is weighed.
    const was = this.place.held.get(name)
    if (!yours && !always && size - (was?.size ?? 0) > grown) return this.take(name, size, by)
    const pool = was ? was.pool : yours ? null : this.pool
    const h = was ?? { size: 0, bags: 0, author: this.author, pool, given: !!this.turn.trusted, ev: null }
    this.place.held.set(name, h)
    if (pool) {
      pool.chars += size - h.size
      pool.byAuthor.set(h.author, (pool.byAuthor.get(h.author) ?? 0) + size - h.size)
    }
    h.bags++
    h.size = size
    this.names.add(name)
    return true
  }

  /** Take in the bag itself, what stands inline in it included. */
  takeBag(size: number): boolean { this.bagSize = size; return this.take(`bag ${this.address}`, size, this.author) }
  private bagSize = 0

  /** Count `n` placements of an object taken in: with it, whatever the room. */
  takePlaced(name: string, n: number): void { this.take(placedName(this.address, name), n * ENTRY_CHARS, this.author, true) }

  /** What the bag names now, nearest first: what only its last reading named makes room for the rest. */
  naming(order: readonly string[]): void {
    this.order = order
    this.passed = 0
    const names = new Set(order)
    const before = this.before
    if (before) this.unnamed = { before, held: before.release((n) => !n.startsWith('bag ') && !names.has(n.startsWith('placed ') ? n.slice(placedName(this.address, '').length) : n)) }
  }

  /** What the reading before this one held and the bag names no more: counted again when this reading does not stand. */
  private unnamed: { before: BagRoom; held: Array<[string, Held]> } | null = null
  private restore(): void {
    const was = this.unnamed
    this.unnamed = null
    if (!was || this.place.bags.get(this.address) !== was.before) return
    for (const [name, h] of was.held) was.before.holdAgain(name, h)
    // The bag itself counts as the older version does again.
    const bag = this.place.held.get(`bag ${this.address}`)
    if (!bag) return
    const grown = was.before.bagSize - bag.size
    bag.size += grown
    if (!bag.pool) return
    bag.pool.chars += grown
    bag.pool.byAuthor.set(bag.author, (bag.pool.byAuthor.get(bag.author) ?? 0) + grown)
  }
  private holdAgain(name: string, was: Held): void {
    if (this.names.has(name)) return
    this.names.add(name)
    const h = this.place.held.get(name)
    if (h) { h.bags++; return }
    this.place.held.set(name, { ...was, bags: 1 })
    if (!was.pool) return
    was.pool.chars += was.size
    was.pool.byAuthor.set(was.author, (was.pool.byAuthor.get(was.author) ?? 0) + was.size)
  }

  /** The `n`th of what it names is weighed now: only what stands farther may give way to it. */
  passing(n: number): void { this.passed = n }

  /** `name`, which `n` entries place, is left out for want of room. */
  leaveOut(name: string, n: number): void { this.left += n; this.leftNames.add(name) }

  /** The bag opened: this reading stands, what only the one before it named is let go, and what gave way leaves the screen. */
  keep(): void {
    if (this.superseded) { this.release(); this.flush(); return }
    const before = this.before
    const left = this.leftNames
    // Where what is left out stood, as far as it was ever on screen.
    const stood = left.size === 0 ? [] : [...(before?.stands ?? []), ...(this.place.left.get(this.address)?.stood ?? [])].filter((s) => s.name !== null && left.has(s.name) && !this.names.has(s.name))
    const known = new Set(stood.map((s) => s.name))
    this.place.bags.set(this.address, this)
    if (before && !before.goneOn) this.at = before.at
    if (before) {
      // The finds of a new version replace the old one's by themselves (lib/bagVersions.ts staleFinds). A reading of the
      // same one only adds: what it left out goes, and what the relays did not send this time stays, and counts.
      if (before.bag.id === this.bag.id) {
        const names = new Set([...before.had].filter((n) => this.leftNames.has(n) && !this.names.has(n)))
        if (names.size > 0) this.gone.push({ author: this.author, lookupId: this.lookupId, names })
        for (const n of [...before.names]) {
          if (this.names.has(n) || this.leftNames.has(n.startsWith('placed ') ? n.slice(placedName(this.address, '').length) : n)) continue
          before.names.delete(n)
          this.names.add(n)
        }
        // They stand where they stood.
        const now = new Set(this.stands.map((s) => s.name))
        const kept = before.stands.filter((s) => s.name !== null && this.names.has(s.name) && !now.has(s.name))
        if (kept.length > 0) { this.stands = [...this.stands, ...kept]; this.near = null }
      }
      before.release()
    }
    for (const n of this.names) if (!n.startsWith('bag ') && !n.startsWith('placed ')) this.had.add(n)
    leftOut += this.left
    this.turn.partly = this.left > 0
    if (this.left > 0) this.leave(this.left, this.could(), stood, [...left].some((n) => !known.has(n) && !this.names.has(n)))
    else if (this.place.left.delete(this.address)) changed()
    this.flush()
  }

  /** The names this reading stood with when it was kept, whatever gave way since. */
  private readonly had = new Set<string>()

  /** The bag was left out whole, for want of room. An older version of it that is open stays. */
  refuse(): void {
    this.release()
    this.restore()
    leftOut++
    if (!this.superseded) this.leave(1, this.could())
    this.flush()
  }

  /** The bag did not open: what only this reading named no longer counts. What gave way to it is gone all the same. */
  fail(): void { this.release(); this.restore(); this.flush() }

  private flush(): void {
    const gone = this.gone
    this.gone = []
    if (gone.length > 0) host.letGo?.(gone)
  }

  /** What only this reading named no longer counts. What it let go of. */
  release(which: (name: string) => boolean = () => true): Array<[string, Held]> {
    const out: Array<[string, Held]> = []
    for (const name of [...this.names]) {
      if (!which(name)) continue
      this.names.delete(name)
      const h = this.place.held.get(name)
      if (h) out.push([name, h])
      if (!h || --h.bags > 0) continue
      this.place.held.delete(name)
      if (!h.pool) continue
      uncount(h.pool, h)
    }
    return out
  }
}

const placedName = (address: string, name: string): string => `placed ${address} ${name}`

type OuterBag = Pick<NostrEvent, 'id' | 'pubkey' | 'created_at' | 'tags'>
export interface Origin { at: Position; plane: number }

const addressOf = (outer: Pick<NostrEvent, 'pubkey' | 'tags'>): string => `${outer.pubkey}:${outer.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`

/** The place a bag's reading is counted in: the one its region lies in, or, when that is not known, the one it was read in before. */
function placeKey(outer: Pick<NostrEvent, 'pubkey' | 'tags'>, origin: Origin | undefined, height: number | undefined): string {
  if (origin) {
    const h = BigInt(Math.max(PLACE_HEIGHT, height ?? 0))
    return `${origin.plane}:${h}:${origin.at.x >> h}:${origin.at.y >> h}:${origin.at.z >> h}`
  }
  const address = addressOf(outer)
  for (const [k, p] of places) if (p.bags.has(address) || p.left.has(address)) return k
  return `d:${address.slice(address.indexOf(':') + 1)}`
}

/** The room for one reading of a bag. `stays`: it is a room behind a door. */
export function roomFor(outer: OuterBag, origin: Origin | undefined, height: number | undefined, turn: Turn = { share: 1 }, stays = false): BagRoom {
  const key = placeKey(outer, origin, height)
  const place = places.get(key) ?? { own: newPool(), trusted: newPool(), others: newPool(), held: new Map(), bags: new Map(), left: new Map() }
  places.delete(key)
  places.set(key, place)
  if (places.size > PLACES_KEPT) places.delete(places.keys().next().value!)
  const address = addressOf(outer)
  // Read by its key alone (a SCAN of one held key), it stays where it was read before.
  const region = origin && height !== undefined ? { at: origin.at, height, plane: origin.plane } : origin ? null : place.bags.get(address)?.region ?? place.left.get(address)?.region ?? null
  return new BagRoom(place, address, outer, region, height ?? region?.height ?? 0, turn, stays)
}

/** Whether this very bag is counted now, all it was opened to: what was opened from it before may stand in for reading it again. */
export function stillHeld(outer: OuterBag, origin: Origin | undefined, height: number | undefined): boolean {
  const place = places.get(placeKey(outer, origin, height))
  return place?.bags.get(addressOf(outer))?.bag.id === outer.id
}

/** The version of each object that is open now in the place this bag is counted in, by name (lib/hidden.ts refName). */
export function openHere(outer: OuterBag, origin: Origin | undefined, height: number | undefined): (name: string) => NostrEvent | null {
  const place = places.get(placeKey(outer, origin, height))
  return (name) => place?.held.get(name)?.ev ?? null
}

/** Whether what these left out is worth reading for again: you have moved, or more room could be made for it. */
function worthIt(place: Place, address: string, l: Left): boolean {
  // In a small cube, its own side is far.
  if (wentOn(l.at, l.region && 1n << BigInt(l.region.height) < MOVED_FAR ? 1n << BigInt(l.region.height) : MOVED_FAR)) return true
  return couldNow(place, address, l) > l.could + WORTH_CHARS
}
function couldNow(place: Place, address: string, l: Left): number {
  const [author, d] = [l.author, l.lookupId]
  const probe = new BagRoom(place, address, { id: '', pubkey: author, created_at: 0, tags: [['d', d]] }, l.region, l.region?.height ?? 0, { share: 1 }, false)
  return probe.could()
}

/** A bag that left something out, or gave way, and is within what is drawn from where you stand: how to read it again. */
export interface BackInSight { author: string; lookupId: string; at: Position; height: number; plane: number; /** How near its nearest missing thing is. */ edge: number }

/**
 * What is missing within all that is drawn now (RoomHost sight), and there is
 * room for, the nearest first: the view reaches further than when it gave
 * way, or you came nearer without entering its cube.
 */
export function backInSight(): BackInSight[] {
  const here = host.at()?.position
  if (!here) return []
  const clear = clearOf()
  const out: BackInSight[] = []
  for (const place of places.values()) for (const [address, l] of place.left) {
    if (!l.region) continue
    // Of what was never on screen only its cube is known.
    let edge = l.rest ? edgeOf({ name: null, at: l.region.at, far: Infinity, past: 0 }, l.region, here) : Infinity
    for (const s of l.stood) edge = Math.min(edge, edgeOf(s, l.region, here))
    if (edge < clear && couldNow(place, address, l) > l.could + WORTH_CHARS) out.push({ author: l.author, lookupId: l.lookupId, ...l.region, edge })
  }
  return out.sort((a, b) => a.edge - b.edge)
}

/** The relays answered, and there was nothing to read again: not asked for again until there is more room. */
export function triedAgain(author: string, lookupId: string): void {
  for (const place of places.values()) {
    const l = place.left.get(`${author}:${lookupId}`)
    if (l) l.could = Math.max(l.could, couldNow(place, `${author}:${lookupId}`, l))
  }
}

/** Whether this bag left something out that is worth reading it again for now. */
export function worthReading(outer: Pick<NostrEvent, 'pubkey' | 'tags'>, origin: Origin | undefined, height: number | undefined): boolean {
  const place = places.get(placeKey(outer, origin, height))
  const l = place?.left.get(addressOf(outer))
  return !!place && !!l && worthIt(place, addressOf(outer), l)
}

/** Whether a bag of this region left something out, or gave way, that is worth asking for again now, though the relays answered for it a moment ago. */
export function wantsAgain(lookupId: string): boolean {
  for (const place of places.values()) for (const [address, l] of place.left) if (l.lookupId === lookupId && worthIt(place, address, l)) return true
  return false
}

/** Whether something in the cubes you stand in was left out. */
export function somethingLeftOut(): boolean {
  const here = host.at()
  // In either plane: one bag holds a region and its twin (spec §7.6 Planes).
  for (const place of places.values()) for (const l of place.left.values()) if (l.region && here && outside({ ...l.region, plane: here.plane }, here) === 0n) return true
  return false
}

/** Bags their authors deleted, or that are gone from here: their room is given back at once. */
export function giveBack(gone: (bag: OuterBag) => boolean): void {
  let any = false
  for (const place of places.values()) {
    for (const [address, b] of place.bags) if (gone(b.bag)) { place.bags.delete(address); b.release(); if (place.left.delete(address)) any = true }
    // One left out whole, or given way: known by what is kept of it.
    for (const [address, l] of place.left) if (!place.bags.has(address) && gone({ id: l.id, pubkey: l.author, created_at: l.createdAt, tags: [['d', l.lookupId]] })) { place.left.delete(address); any = true }
  }
  if (any) changed()
}

/**
 * Whom you follow was heard, or changed: what is held is counted again with
 * theirs or with everyone else's, nothing read again. What two bags hold is
 * theirs while one of the two is; what theirs has no room for stays with
 * everyone else's. Whether anything moved.
 */
export function recount(): boolean {
  let moved = false
  for (const place of places.values()) {
    for (const [name, h] of place.held) {
      if (h.pool !== place.others && h.pool !== place.trusted) continue
      const by = h.given || host.trusts(h.author) ? h.author : [...place.bags.values()].find((b) => b.trusted && b.holds(name))?.by
      const pool = by === undefined ? place.others : place.trusted
      if (pool === h.pool && (by ?? h.author) === h.author) continue
      if (pool === place.trusted && pool !== h.pool && pool.chars + h.size > PLACE_CHARS) continue
      uncount(h.pool, h)
      h.pool = pool
      h.author = by ?? h.author
      pool.chars += h.size
      pool.byAuthor.set(h.author, (pool.byAuthor.get(h.author) ?? 0) + h.size)
      moved = true
    }
  }
  if (moved) changed()
  return moved
}

export interface InTurn { author: string; height: number; trusted?: boolean; origin?: Origin }

/** How each of these bags is read: yours whole, and the others by how many authors have bags in the same place. */
export function turnsFor(list: readonly InTurn[]): Array<{ rank: number; turn: Turn }> {
  const me = host.me()
  const bags = list.map((b) => {
    const h = BigInt(Math.max(PLACE_HEIGHT, b.height))
    const rank = b.author === me || b.trusted ? 0 : host.trusts(b.author) ? 1 : 2
    return { b, rank, group: `${rank}:${b.origin ? `${b.origin.plane}:${h}:${b.origin.at.x >> h}:${b.origin.at.y >> h}:${b.origin.at.z >> h}` : ''}` }
  })
  const authors = new Map<string, Set<string>>()
  for (const { b, group } of bags) authors.set(group, (authors.get(group) ?? new Set()).add(b.author))
  return bags.map(({ b, rank, group }) => ({ rank, turn: { share: rank === 0 ? 1 : Math.min(AUTHOR_SHARES, authors.get(group)!.size), ...(b.trusted ? { trusted: true } : {}) } }))
}

/**
 * Open these bags in turn (see the top), and answer what each came to in the
 * order they were given, so what is drawn does not depend on the turns. A bag
 * held to its author's share is opened again at the end, with what is left;
 * `open` answers null for one that did not open, and then what its first turn
 * came to stands.
 */
export async function openInTurn<T, R>(list: readonly T[], of: (t: T) => InTurn, open: (t: T, turn: Turn) => Promise<R | null>): Promise<Array<R | null>> {
  const read = list.map(of)
  const turns = turnsFor(read)
  const order = list.map((_, i) => i).sort((a, b) => turns[a].rank - turns[b].rank || read[a].height - read[b].height || a - b)
  const out = new Array<R | null>(list.length).fill(null)
  const again: number[] = []
  for (const i of order) {
    const { turn } = turns[i]
    out[i] = await open(list[i], turn)
    if (turn.heldBack) again.push(i)
  }
  for (const i of again) out[i] = await open(list[i], { ...turns[i].turn, share: 1, again: true, heldBack: false }) ?? out[i]
  return out
}

/** Forget every place: on a change of identity, and in tests. */
export function forgetPlaceRoom(): void { places.clear(); leftOut = 0; changed() }

/** For ?diag=1: the places counted, the fullest one's allowances, and the placements left out so far. */
export function placeRoomStats(): { places: number; most: { others: number; trusted: number; own: number }; leftOut: number } {
  const most = { others: 0, trusted: 0, own: 0 }
  for (const p of places.values()) for (const k of ['others', 'trusted', 'own'] as const) most[k] = Math.max(most[k], p[k].chars)
  return { places: places.size, most, leftOut }
}
