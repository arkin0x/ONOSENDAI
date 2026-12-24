/**
 * placeLock.ts: one tab at a time sends a move from one place on the chain.
 *
 * Two moves that name the same action before them fork a chain, and a fork ends it. The last look before a send reads
 * what other tabs noted in localStorage (lib/spareKey.ts handedRival), and such a note can reach another tab late. A Web
 * Lock cannot: the browser gives it to one tab, whatever any store does, and takes it back when that tab is gone. It is
 * written nowhere, so a full or silent store does not matter to it.
 *
 * | Lock | Kind | Held |
 * |---|---|---|
 * | `<place>` | exclusive | by the tab that sends from there, until it closes or has gone on KEPT_PLACES moves |
 * | `<place>:<move>` | shared | by every tab that sent this move from there, as long |
 *
 * A place is an identity and the id of the action moved from. The second lock says which move it was: another tab may
 * send that same one again, never another.
 *
 * | Another tab has the place | This tab |
 * |---|---|
 * | for this same move | sends it too: a relay takes it as a duplicate |
 * | for a move that was set aside | takes the place over |
 * | for another move | sends nothing (publisher.ts says what then) |
 *
 * It is asked for once a move is signed and about to go, so a signer that asks the player for minutes holds nothing.
 * Where there are no Web Locks, or they do not answer, every answer is 'ours', and the notes decide as they did.
 */

import { actionLink, type NostrEvent } from './events'

/** Places this tab keeps, the newest: another tab that is further behind has long had the notes about the older ones. */
export const KEPT_PLACES = 32
/** The browser answers these in about a millisecond. One that has not by then is not waited for. */
export const LOCKS_ANSWER_MS = 2_000

interface Place {
  /** Lets go of the place itself, when this tab has it. */
  free: (() => void) | null
  /** This tab's moves from here, each with what lets go of its lock. `sent`: handed to a relay, so it is kept. */
  moves: Map<string, { free: () => void; sent: boolean }>
}
const places = new Map<string, Place>()

const locks = (): LockManager | null => (typeof navigator !== 'undefined' && (navigator as Navigator & { locks?: LockManager }).locks) || null

function nameOf(event: NostrEvent): string | null {
  const from = actionLink(event)?.previousId
  return from === undefined ? null : `onosendai:place:${event.pubkey}:${from}`
}

/** Hold `name` until the answer is called. Null: another tab has it. `onTaken`: it was taken from this tab. */
function hold(at: LockManager, name: string, options: LockOptions, onTaken?: () => void): Promise<(() => void) | null> {
  return new Promise((resolve, reject) => {
    let got = false
    at.request(name, options, (lock) => {
      if (!lock) { resolve(null); return undefined }
      got = true
      return new Promise<void>((free) => { resolve(() => { free() }) })
    }).catch((err: unknown) => { if (got) onTaken?.(); else reject(err) })
  })
}

/** What `work` answers, or null when the browser does not. */
function inTime<T>(work: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(null) }, LOCKS_ANSWER_MS)
    work.then((x) => { clearTimeout(timer); resolve(x) }, () => { clearTimeout(timer); resolve(null) })
  })
}

/** The moves other tabs sent from `name`. This tab's own are not among them: its notes about those are never late. */
async function movesElsewhere(at: LockManager, name: string): Promise<string[]> {
  const mine = places.get(name)?.moves
  const count = new Map<string, number>()
  for (const l of (await at.query()).held ?? []) {
    if (!l.name?.startsWith(`${name}:`)) continue
    const id = l.name.slice(name.length + 1)
    count.set(id, (count.get(id) ?? 0) + 1)
  }
  return [...count].filter(([id, n]) => n > (mine?.has(id) ? 1 : 0)).map(([id]) => id)
}

/**
 * Whether this tab may send `event` from where it starts. 'ours' keeps the place for it, until letGo or this tab is
 * gone. 'taken': another tab sent another move from there, or is about to. `over(id)`: that move of another tab does not
 * count any more. `takeOver`: whatever another tab has there.
 */
export async function claimPlace(event: NostrEvent, over: (id: string) => boolean = () => false, takeOver = false): Promise<'ours' | 'taken'> {
  const at = locks()
  const name = nameOf(event)
  if (!at || name === null) return 'ours'
  return (await inTime(claim(at, name, event.id, over, takeOver))) ?? 'ours'
}

async function claim(at: LockManager, name: string, id: string, over: (id: string) => boolean, takeOver: boolean): Promise<'ours' | 'taken'> {
  const here = places.get(name) ?? { free: null, moves: new Map() }
  places.set(name, here)
  const lost = (): void => { here.free = null }
  here.free ??= await hold(at, name, { ifAvailable: true }, lost)
  if (here.free === null) {
    const theirs = await movesElsewhere(at, name)
    const same = theirs.length > 0 && theirs.every((x) => x === id)
    if (!same) {
      if (!takeOver && (theirs.length === 0 || !theirs.every((x) => x === id || over(x)))) return refused(name, id)
      here.free = await hold(at, name, { steal: true }, lost)
    }
  }
  if (!here.moves.has(id)) {
    const free = await hold(at, `${name}:${id}`, { mode: 'shared' })
    if (free) here.moves.set(id, { free, sent: false })
  }
  // Looked at once more with this move's own lock held: of two tabs that get this far, one at least sees the other.
  if (!takeOver && (await movesElsewhere(at, name)).some((x) => x !== id && !over(x))) return refused(name, id)
  return 'ours'
}

function refused(name: string, id: string): 'taken' {
  drop(name, id)
  return 'taken'
}

/** Let go of what `id` held here, unless it was sent, and of the place when nothing of this tab was sent from it. */
function drop(name: string, id: string): void {
  const here = places.get(name)
  if (!here) return
  const move = here.moves.get(id)
  if (move && !move.sent) { move.free(); here.moves.delete(id) }
  if (here.moves.size > 0) return
  here.free?.()
  places.delete(name)
}

/** It is not going after all: the place is free again, unless this tab sent it before. */
export function letGo(event: NostrEvent): void {
  const name = nameOf(event)
  if (name !== null) drop(name, event.id)
}

/** It is handed to a relay now: the place stays this tab's. */
export function sentFrom(event: NostrEvent): void {
  const name = nameOf(event)
  const here = name === null ? undefined : places.get(name)
  const move = here?.moves.get(event.id)
  if (name === null || !here || !move) return
  move.sent = true
  // The newest last, and the oldest let go.
  places.delete(name)
  places.set(name, here)
  for (const [old, p] of places) {
    if (places.size <= KEPT_PLACES) break
    if (old === name) continue
    for (const m of p.moves.values()) m.free()
    p.free?.()
    places.delete(old)
  }
}
