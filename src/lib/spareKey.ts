/**
 * spareKey.ts - the moves no store has yet, in localStorage, until one does: a full disk, a private window that
 * refuses IndexedDB, a page closed with a write on its way (lib/chainStore.ts says when).
 *
 * Every move is a record of its own, under a key nothing else uses:
 *
 *   onosendai:chain-unsaved:<pubkey>:<tab>.<n>   {"sent":0,"moves":[the move]}
 *
 * (a whole chain on its first save is one record: ONE_EACH). Its moves are never changed, and it is only removed once
 * every move in it is safe somewhere else, told by its id.
 * So no tab can take out a move another tab put there, however their writes and saves fall together: localStorage has
 * no way to read and write in one step across tabs, and here nothing needs one.
 *
 * Until 2026-12-22 all tabs of an identity shared one key, `onosendai:chain-unsaved:<pubkey>`. Each write replaced what
 * another tab had there, and any save that landed emptied it: a tab killed before its next try had then lost its move.
 * A tab still running such a build goes on doing that to that key, and knows nothing of these. Its key is read here
 * like any record, and goes like one; nothing is written to it.
 *
 * `sent` says whether a move of it was handed to a relay (0 no, 1 yes, 2 cannot be told: it came from a build that did
 * not say), written before the sending: two moves from one point are a fork once both are out, so it decides which of
 * two tabs' lines goes on (lib/spareLines.ts). 3 is set aside. Always one digit, so it can be written when nothing
 * else fits. Beside the records, by a move's id, where any tab finds them at once:
 *
 *   ...:sent.<id>    a move with no record was handed to a relay, and the move it follows: what another tab made from
 *                    that same move is not handed over then (handedRival). It stays a while after the rows say a relay
 *                    has it, since a tab the database refuses may not have read them
 *   ...:aside.<id>   a move was set aside: no tab sends it, or saves it as the chain (isAside). 1 once the database has
 *                    the branch; until then 0, or the move itself when no record holds it
 */

import { TAB_ID } from './eventDb/client'
import { actionLink, type NostrEvent } from './events'

const oldKey = (pubkey: string): string => `onosendai:chain-unsaved:${pubkey}`
const prefix = (pubkey: string): string => `${oldKey(pubkey)}:`
const sentKey = (pubkey: string, id: string): string => `${prefix(pubkey)}sent.${id}`
const asideKey = (pubkey: string, id: string): string => `${prefix(pubkey)}aside.${id}`

/** A record's `sent`. */
const UNSENT = 0, SENT = 1, UNKNOWN = 2, ASIDE = 3
type Sent = typeof UNSENT | typeof SENT | typeof UNKNOWN | typeof ASIDE
const HEAD = '{"sent":'
const textOf = (sent: Sent, moves: readonly NostrEvent[]): string => `${HEAD}${sent},"moves":${JSON.stringify(moves)}}`
/** The same record saying otherwise: as long as before. */
const saying = (text: string, sent: Sent): string => `${HEAD}${sent}${text.slice(HEAD.length + 1)}`
const sentOf = (text: string | null): Sent => (text?.startsWith(HEAD) ? Number(text[HEAD.length]) as Sent : UNKNOWN)

/** Up to this many moves in one write are a record each. More is a whole chain on its first save, and stays one record: a key apiece would be thousands. */
export const ONE_EACH = 50

/** The records this tab wrote and has not removed, with the ids in each. */
const written = new Map<string, Map<string, string[]>>()
let writes = 0

/**
 * The records other pages wrote, as this one last read them: a move in one is kept already, while it stands. Without
 * this every load on a full disk would keep every move once more, until localStorage was full too. The old key is
 * never one of them: a tab of an older build may empty it.
 */
const seen = new Map<string, Map<string, string[]>>()

/** Moves this page handed to a relay, and moves it read from the old key, whose build did not say. */
const handed = new Set<string>()
/** The notes of moves this page handed over and the rows say a relay has, oldest first: the last NOTES_KEPT stay. */
const oldNotes: string[] = []
const NOTES_KEPT = 50
const fromOld = new Set<string>()
/** What the relays answered on this page about moves nothing here could tell of. */
const heard = new Map<string, boolean>()

const isMove = (e: unknown): e is NostrEvent => typeof (e as NostrEvent | null)?.id === 'string'
function parse(raw: string | null): NostrEvent[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    const moves = Array.isArray(parsed) ? parsed : (parsed as { moves?: unknown } | null)?.moves
    return Array.isArray(moves) ? moves.filter(isMove) : []
  } catch { return [] }
}

interface SpareRecord { key: string; events: NostrEvent[]; sent: Sent }
/** Everything of `pubkey` in the spare key on this device, whichever tab wrote it. One pass over localStorage's keys: for a load, never for a move. */
function look(pubkey: string): { records: SpareRecord[]; sent: Map<string, string>; aside: Map<string, NostrEvent | null>; landed: Set<string> } {
  const out = { records: [] as SpareRecord[], sent: new Map<string, string>(), aside: new Map<string, NostrEvent | null>(), landed: new Set<string>() }
  try {
    const keys = [oldKey(pubkey)]
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix(pubkey))) keys.push(key)
    }
    const [sent, aside] = [sentKey(pubkey, ''), asideKey(pubkey, '')]
    for (const key of keys) {
      if (key.startsWith(sent)) { out.sent.set(key.slice(sent.length), localStorage.getItem(key) ?? ''); continue }
      const text = localStorage.getItem(key)
      const events = parse(text)
      if (key.startsWith(aside)) {
        const id = key.slice(aside.length)
        out.aside.set(id, events[0] ?? null)
        if (text === '1') out.landed.add(id)
      } else if (events.length > 0) out.records.push({ key, events, sent: sentOf(text) })
    }
  } catch { /* no storage */ }
  return out
}
const records = (pubkey: string): SpareRecord[] => look(pubkey).records

/** The moves in the spare key, each once, every one after the move it follows. None that was set aside. */
export function readSpare(pubkey: string): NostrEvent[] {
  const byId = new Map<string, NostrEvent>()
  const theirs = new Map<string, string[]>()
  const here = look(pubkey)
  for (const r of here.records) {
    if (r.sent !== ASIDE) for (const e of r.events) if (!here.aside.has(e.id)) byId.set(e.id, e)
    if (r.key === oldKey(pubkey)) for (const e of r.events) fromOld.add(e.id)
    if (r.key !== oldKey(pubkey) && !written.get(pubkey)?.has(r.key)) theirs.set(r.key, r.events.map((e) => e.id))
  }
  seen.set(pubkey, theirs)
  // A move with a record that was set aside, and another that does not say so.
  for (const r of here.records) if (r.sent === ASIDE) for (const e of r.events) byId.delete(e.id)
  if (byId.size < 2) return [...byId.values()]
  const after = new Map<string, NostrEvent[]>()
  const first: NostrEvent[] = []
  for (const e of [...byId.values()].sort(older)) {
    const prev = actionLink(e)?.previousId
    if (prev === undefined || !byId.has(prev)) first.push(e)
    else after.set(prev, [...(after.get(prev) ?? []), e])
  }
  const out: NostrEvent[] = []
  const next = first.reverse()
  while (next.length > 0) {
    const e = next.pop()!
    out.push(e)
    next.push(...(after.get(e.id) ?? []).reverse())
  }
  return out
}

/** Oldest first, and of two in one second the smaller id: the same order on every load. */
const older = (a: NostrEvent, b: NostrEvent): number => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)

/**
 * Of moves that do not all follow one another, the longest run that goes on from `head`, and what is left. Two tabs
 * whose moves were both refused signed them from one head: one line can go on, and the other is a branch. Of two as
 * long, the one whose first move is older.
 */
export function lineFrom(head: string, moves: readonly NostrEvent[]): { line: NostrEvent[]; rest: NostrEvent[] } {
  const after = new Map<string, NostrEvent[]>()
  for (const e of [...moves].sort(older)) {
    const prev = actionLink(e)?.previousId
    if (prev !== undefined) after.set(prev, [...(after.get(prev) ?? []), e])
  }
  // Every run from the head, one step at a time; the last ones standing are the longest, in the order of their first moves.
  let ends: Array<{ e: NostrEvent; from: unknown }> = (after.get(head) ?? []).map((e) => ({ e, from: null }))
  let longest = ends[0]
  for (let step = 0; ends.length > 0 && step < moves.length; step++) {
    longest = ends[0]
    ends = ends.flatMap((end) => (after.get(end.e.id) ?? []).map((e) => ({ e, from: end })))
  }
  const line: NostrEvent[] = []
  for (let at = longest as typeof longest | undefined; at; at = at.from as typeof longest | undefined) line.unshift(at.e)
  const taken = new Set(line.map((e) => e.id))
  return { line, rest: moves.filter((e) => !taken.has(e.id)) }
}

/**
 * Keep these moves: each that is in no record yet, of this tab or of one it has read, goes in one. `inHand` says what this tab's
 * chain still holds: when there is no room, its own records of moves that are not (a respawn, a move that lost) make
 * some. False when localStorage has no room even so; what was kept before stays.
 */
export function keepSpare(pubkey: string, moves: readonly NostrEvent[], inHand: (id: string) => boolean): boolean {
  const mine = written.get(pubkey) ?? new Map<string, string[]>()
  try {
    const kept = new Set<string>()
    for (const some of [mine, seen.get(pubkey)]) for (const [key, ids] of some ?? []) {
      // Removed by a load of another tab that has the moves safe, or cleared by the browser.
      if (localStorage.getItem(key) === null) some!.delete(key)
      else for (const id of ids) kept.add(id)
    }
    const add = moves.filter((e) => !kept.has(e.id))
    if (add.length === 0) return true
    const lists = add.length > ONE_EACH ? [add] : add.map((e) => [e])
    if (!put(pubkey, lists, mine)) {
      const out: Array<[key: string, ids: string[], text: string]> = []
      for (const [old, ids] of mine) if (!ids.some(inHand) && sentOf(localStorage.getItem(old)) !== ASIDE) { out.push([old, ids, localStorage.getItem(old) ?? '[]']); localStorage.removeItem(old); mine.delete(old) }
      if (out.length === 0) return false
      if (!put(pubkey, lists, mine)) {
        // Not enough: they go back where they were.
        for (const [old, ids, text] of out) { localStorage.setItem(old, text); mine.set(old, ids) }
        return false
      }
    }
    written.set(pubkey, mine)
    return true
  } catch { return false /* full, or no storage: the chain stays in this tab, and the toast has said so */ }
}

/** Write these records, all or none, and note them in `mine`. */
function put(pubkey: string, lists: NostrEvent[][], mine: Map<string, string[]>): boolean {
  const done: string[] = []
  try {
    for (const list of lists) {
      const key = `${prefix(pubkey)}${TAB_ID}.${++writes}`
      localStorage.setItem(key, textOf(list.some((e) => handed.has(e.id)) ? SENT : list.some((e) => fromOld.has(e.id)) ? UNKNOWN : UNSENT, list))
      done.push(key)
      mine.set(key, list.map((e) => e.id))
    }
    return true
  } catch {
    for (const key of done) { localStorage.removeItem(key); mine.delete(key) }
    return false
  }
}

/** The records this page knows that hold `id`. */
function recordsWith(pubkey: string, id: string): string[] {
  const out: string[] = []
  for (const some of [written.get(pubkey), seen.get(pubkey)]) for (const [key, ids] of some ?? []) if (ids.includes(id)) out.push(key)
  return out
}

/** Set aside, on any tab: never sent and never saved as the chain from here on. */
export function isAside(pubkey: string, id: string): boolean {
  try {
    return localStorage.getItem(asideKey(pubkey, id)) !== null || recordsWith(pubkey, id).some((key) => { const text = localStorage.getItem(key); return text !== null && sentOf(text) === ASIDE })
  } catch { return false }
}

/** Which of these were set aside. A few are looked up; for a whole chain the keys are gone through once. */
export function asideOf(pubkey: string, events: readonly NostrEvent[]): NostrEvent[] {
  if (events.length <= ONE_EACH) return events.filter((e) => isAside(pubkey, e.id))
  const here = look(pubkey)
  const ids = new Set(here.aside.keys())
  for (const r of here.records) if (r.sent === ASIDE) for (const e of r.events) ids.add(e.id)
  return ids.size === 0 ? [] : events.filter((e) => ids.has(e.id))
}

/**
 * `moves` are set aside: written before anything else is done about it, so that no tab that still has them in hand
 * sends them. In a move's record there is always room to say so. A move with no record (it was in the rows) is kept in
 * the note itself until the database has the branch (asideLanded).
 */
export function setAsideInSpare(pubkey: string, moves: readonly NostrEvent[]): void {
  const ids = new Set(moves.map((e) => e.id))
  const kept = new Set<string>()
  for (const r of records(pubkey)) {
    if (r.key === oldKey(pubkey)) continue
    if (!r.events.every((e) => ids.has(e.id))) continue
    try {
      const text = localStorage.getItem(r.key)
      if (text !== null) localStorage.setItem(r.key, saying(text, ASIDE))
      for (const e of r.events) kept.add(e.id)
    } catch { /* no storage */ }
  }
  for (const e of moves) {
    try { if (localStorage.getItem(asideKey(pubkey, e.id)) === null) localStorage.setItem(asideKey(pubkey, e.id), kept.has(e.id) ? '0' : JSON.stringify([e])) } catch { /* full: its record says so */ }
  }
}

/** The database has the branch: the moves themselves go from here, and the word that they are set aside stays. */
export function asideLanded(pubkey: string, ids: ReadonlySet<string>): void {
  const here = look(pubkey)
  for (const r of here.records) {
    if (r.sent !== ASIDE || !r.events.every((e) => ids.has(e.id))) continue
    try {
      localStorage.removeItem(r.key)
      for (const e of r.events) localStorage.setItem(asideKey(pubkey, e.id), '1')
    } catch { /* no storage */ }
    written.get(pubkey)?.delete(r.key)
  }
  for (const id of here.aside.keys()) if (ids.has(id)) try { localStorage.setItem(asideKey(pubkey, id), '1') } catch { /* shorter than it was */ }
}

/** Moves set aside that the database did not take yet, for a load to try again. */
export function asideWaiting(pubkey: string): NostrEvent[] {
  const here = look(pubkey)
  const out = new Map<string, NostrEvent>()
  for (const r of here.records) if (r.sent === ASIDE) for (const e of r.events) out.set(e.id, e)
  for (const [id, move] of here.aside) if (move) out.set(id, move)
  return [...out.values()].sort(older)
}

/** The relays brought these as part of the chain: they are not aside any more. */
export function noLongerAside(pubkey: string, events: readonly NostrEvent[]): void {
  for (const e of asideOf(pubkey, events)) {
    try {
      localStorage.removeItem(asideKey(pubkey, e.id))
      for (const key of recordsWith(pubkey, e.id)) { const text = localStorage.getItem(key); if (text !== null) localStorage.setItem(key, saying(text, SENT)) }
    } catch { /* no storage */ }
  }
}

const noteSent = (pubkey: string, e: NostrEvent): void => localStorage.setItem(sentKey(pubkey, e.id), actionLink(e)?.previousId ?? '')

/**
 * Another move from the point `event` was made from that was handed to a relay, by any tab: handing this one over too
 * would fork the chain. One that was set aside is not: it is not the chain's.
 */
export function handedRival(pubkey: string, event: NostrEvent): string | null {
  const from = actionLink(event)?.previousId
  if (from === undefined) return null
  const here = look(pubkey)
  for (const [id, prev] of here.sent) if (prev === from && id !== event.id && !here.aside.has(id)) return id
  for (const r of here.records) if (r.sent === SENT) for (const e of r.events) if (e.id !== event.id && !here.aside.has(e.id) && actionLink(e)?.previousId === from) return e.id
  return null
}

/**
 * This move is about to be handed to a relay: noted before it is, because it may arrive though no answer comes.
 * `inRows`: the rows hold it, so no record does.
 */
export function noteHanded(pubkey: string, event: NostrEvent, inRows: boolean): void {
  handed.add(event.id)
  try {
    let noted = false
    for (const key of recordsWith(pubkey, event.id)) {
      const text = localStorage.getItem(key)
      if (text === null) continue
      if (sentOf(text) !== SENT) localStorage.setItem(key, saying(text, SENT))
      noted = true
    }
    if (noted) return
    if (inRows) { noteSent(pubkey, event); return }
    const mine = written.get(pubkey) ?? new Map<string, string[]>()
    if (put(pubkey, [[event]], mine)) written.set(pubkey, mine)
  } catch { /* full: for a move in the rows a later load asks the relays */ }
}

/** The rows say a relay has these: their notes go in time. Only what this page noted is looked at. */
export function answered(pubkey: string, ids: Iterable<string>): void {
  if (handed.size === 0) return
  for (const id of ids) if (handed.delete(id)) oldNotes.push(sentKey(pubkey, id))
  for (const key of oldNotes.splice(0, Math.max(0, oldNotes.length - NOTES_KEPT))) try { localStorage.removeItem(key) } catch { /* no storage */ }
}

/** The relays answered for these moves of `pubkey`: noted for this page, and in their records. */
export function heardFromRelays(pubkey: string, ids: readonly string[], held: (id: string) => boolean): void {
  for (const id of ids) {
    heard.set(id, held(id))
    if (!held(id)) continue
    for (const key of recordsWith(pubkey, id)) try { const text = localStorage.getItem(key); if (text !== null && sentOf(text) === UNKNOWN) localStorage.setItem(key, saying(text, SENT)) } catch { /* no storage */ }
  }
}

/** What this device knows of the moves of `pubkey`, as it stands now. `inRows` is asked for a move only the rows hold: whether a relay is known to have it. */
export function moveStates(pubkey: string, ackedInRows: (id: string) => boolean): (id: string) => 'sent' | 'unsent' | 'unknown' | 'aside' {
  const here = look(pubkey)
  const said = new Map<string, Sent>()
  // Of two records of one move the one that says more: set aside, then sent, then cannot be told.
  const rank = (s: Sent): number => [0, 2, 1, 3][s]
  for (const r of here.records) for (const e of r.events) { const had = said.get(e.id); if (had === undefined || rank(r.sent) > rank(had)) said.set(e.id, r.sent) }
  return (id) => {
    const s = said.get(id)
    if (here.aside.has(id) || s === ASIDE) return 'aside'
    if (ackedInRows(id) || here.sent.has(id) || handed.has(id) || s === SENT) return 'sent'
    if (s === UNSENT) return 'unsent'
    const told = heard.get(id)
    return told === undefined ? 'unknown' : told ? 'sent' : 'unsent'
  }
}

/** At a load: the notes go of moves the rows say a relay has, and of moves that are nowhere here any more (a chain a respawn ended). */
export function clearNotes(pubkey: string, acked: (id: string) => boolean, inRows: (id: string) => boolean): void {
  const here = look(pubkey)
  const kept = new Set(here.records.flatMap((r) => r.events.map((e) => e.id)))
  for (const id of here.sent.keys()) if (acked(id) || (!inRows(id) && !kept.has(id))) try { localStorage.removeItem(sentKey(pubkey, id)) } catch { /* no storage */ }
}

/** A record of moves the rows have goes. A move that was handed to a relay is still noted: of a whole chain, one with no answer yet. */
function drop(pubkey: string, key: string, ids: readonly string[], unanswered: (id: string) => boolean): void {
  try {
    const text = localStorage.getItem(key)
    localStorage.removeItem(key)
    if (sentOf(text) !== SENT) return
    for (const e of parse(text)) if (ids.includes(e.id) && (ids.length === 1 || unanswered(e.id))) noteSent(pubkey, e)
  } catch { /* no storage */ }
}

/** A save landed: this tab's own records go whose every move is `safe`. No other tab's is looked at. */
export function clearWritten(pubkey: string, safe: (id: string) => boolean, unanswered: (id: string) => boolean = () => false): void {
  const mine = written.get(pubkey)
  if (!mine) return
  for (const [key, ids] of mine) {
    if (!ids.every(safe)) continue
    drop(pubkey, key, ids, unanswered)
    mine.delete(key)
  }
  if (mine.size === 0) written.delete(pubkey)
}

/**
 * Every record goes whose every move is `safe`, a tab's that is gone too, and the old key like them: after a load has
 * read the rows, or set a branch aside. Of the old key it is all or nothing, never a shorter list written back: a tab
 * of the old build may be writing it.
 */
export function clearSafe(pubkey: string, safe: (id: string) => boolean, unanswered: (id: string) => boolean = () => false): void {
  const here = look(pubkey)
  for (const r of here.records) {
    if (!r.events.every((e) => safe(e.id) || here.landed.has(e.id))) continue
    drop(pubkey, r.key, r.key === oldKey(pubkey) ? [] : r.events.map((e) => e.id), unanswered)
    written.get(pubkey)?.delete(r.key)
  }
}
