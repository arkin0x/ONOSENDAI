/**
 * useOpenedChests.ts: the chests this identity opened by hand, on this
 * device.
 *
 * Nothing opens by itself (arkinox, 2026-10-26: "everything must be opened
 * or taken manually. that's the whole Zelda experience."): a chest opens
 * when OPEN is tapped, and only then. What OPEN opened stays opened: its
 * contents, by `${identity}/${chest id}`, for the session (a chest opened
 * in one list stays open in the next, and a list leaves out the rows its
 * open chests already list), and the chest's id, kept in localStorage per
 * identity, so after a reload the scan opens that chest again, as it was,
 * with the item still held (useShards addDiscovered). A chest never opened
 * by hand is never opened by a reload, a scan or a TAKE.
 *
 * Per identity, so another identity on this device never sees what this
 * one's keys or signer opened.
 *
 * Per lock: what was opened stays opened under the lock it was opened with,
 * and a new lock closes it again for everyone who opened it before (chest
 * and door design, R10: "a new lock rotates the room key: earlier openers
 * lose the room from then on"). Today the lock is signed into the chest's
 * own event, so a new lock is a new id anyway; this holds once a door's
 * identity outlives its lock (its room, spec #82).
 *
 * CLOSE (arkinox, 2026-11-01): a door this identity opened can be closed again,
 * on this device only (store/closedDoors.ts keeps it, per identity and per lock),
 * so a reload, a scan or a relay update never opens it again: only OPEN does. A
 * door closed is not opened by hand (openedByHand), whatever was kept of its
 * opening, so every reader of that (the look, WALK, the reload's reopening) sees it
 * shut. Its secret stays kept (store/doorSecrets), so OPEN needs no key again.
 */

import { create } from 'zustand'
import type { ChestEntry } from '../lib/chests'
import { closedByMe, closedRecord, writeClosed } from './closedDoors'
import { onHiddenChange, storageMode } from './hiddenStorage'
import { doorSecret } from './doorSecrets'

const OPENED_KEY = 'onosendai:chests-opened'
/** Enough for years of play; the oldest opened fall off past it, and show OPEN again. */
const OPENED_MAX = 2000

export const openedKey = (me: string, chestId: string): string => `${me}/${chestId}`

interface OpenedChestsState {
  /** What each chest opened this session held, by openedKey. */
  opened: Record<string, ChestEntry[]>
}

export const useOpenedChests = create<OpenedChestsState>(() => ({ opened: {} }))

/**
 * The chests opened by hand, by identity, as kept: `${chest id}:${lock}`, or
 * a bare id kept before the lock was (its id names its lock: see above).
 */
let kept: Record<string, string[]> | null = null

const keptAs = (chestId: string, lock: string): string => `${chestId}:${lock}`
const keptFor = (entry: string, chestId: string): boolean => entry === chestId || entry.startsWith(`${chestId}:`)

/** What localStorage holds now, another tab's writes included. */
function readStored(): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  try {
    const raw = JSON.parse(localStorage.getItem(OPENED_KEY) ?? '{}') as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [owner, ids] of Object.entries(raw as Record<string, unknown>)) {
        if (Array.isArray(ids)) out[owner] = ids.filter((x): x is string => typeof x === 'string')
      }
    }
  } catch { /* unreadable: none */ }
  return out
}

function keptIds(): Record<string, string[]> {
  kept ??= readStored()
  return kept
}

/** Bumped whenever what openedByHand answers may have changed here (a save, a close in this session, a reset, the store changing). */
let rev = 0
export function openedVersion(): number { return rev }

/** A write this session could not keep (quota, private mode): its openings stay in memory, and join every later write. */
let unsaved = false

/**
 * Change this identity's list, read afresh first, so another tab's OPEN since this
 * one last read is kept, never written over by a stale whole list (review of #1335).
 */
function change(me: string, edit: (ids: string[]) => string[]): void {
  const all = readStored()
  const here = keptIds()[me] ?? []
  // What only this session holds, a write before having failed, joins what is stored.
  const base = unsaved ? [...(all[me] ?? []), ...here.filter((e) => !(all[me] ?? []).includes(e))] : (all[me] ?? [])
  all[me] = edit(base).slice(-OPENED_MAX)
  if (unsaved) for (const [owner, ids] of Object.entries(kept ?? {})) if (!(owner in all)) all[owner] = ids
  kept = all
  rev++
  try { localStorage.setItem(OPENED_KEY, JSON.stringify(all)); unsaved = false } catch { unsaved = true /* quota or private mode: it stays open this session */ }
}

/** Another tab opened or carried something: this tab's list is read again, and everything drawn from it redrawn. */
function heardOpened(): void {
  if (unsaved) return
  kept = null
  rev++
  useOpenedChests.setState((s) => ({ opened: { ...s.opened } }))
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key === OPENED_KEY || e.key === null) heardOpened() })
}

/**
 * CLOSE closed these doors (store/rooms closeDoor): what this session read of each
 * is forgotten, and a fresh record handed out, so every card and the world redraw
 * them shut. Their openings stay kept, and their secrets: OPEN opens them again
 * with no key. The closes themselves are kept in store/closedDoors.ts.
 */
export function shutInSession(me: string, doorIds: Iterable<string>): void {
  rev++
  useOpenedChests.setState((s) => {
    const opened = { ...s.opened }
    for (const id of doorIds) delete opened[openedKey(me, id)]
    return { opened }
  })
}

/** A door closed or opened in another tab, or the store decided: a fresh record, so everything drawn from it is drawn again. */
onHiddenChange(() => { rev++; useOpenedChests.setState((s) => ({ opened: { ...s.opened } })) })

/**
 * Whether this identity opened this chest by hand on this device, under the
 * lock it has now (`lock`, its lock pubkey). A bare id kept before locks were
 * is kept from now on with the lock it is first asked with, which its id
 * named, so it does not outlive a new lock either.
 */
export function openedByHand(me: string, chestId: string, lock: string): boolean {
  // Closed with CLOSE: shut, until OPEN.
  if (closedByMe(me, chestId, lock)) return false
  const all = keptIds()
  const ids = all[me]
  if (!ids) return false
  if (ids.includes(keptAs(chestId, lock))) return true
  if (!ids.includes(chestId)) return false
  change(me, (now) => now.map((e) => (e === chestId ? keptAs(chestId, lock) : e)))
  return true
}

/**
 * The word a list gives a chest or a door: what the world draws (scene/
 * ChestLooks), so it is OPEN for a door open only because another of its room
 * was (the secret only said, store/rooms.ts), and LOCKED for one holding
 * another secret, which that door's opening left shut. Not whether this
 * session has read the contents: a reload forgets those, and it stays open.
 *
 * CLOSED for a door this identity closed with CLOSE whose OPEN needs no key,
 * its secret kept (arkinox, 2026-11-09), as its card says (hud/ItemRows), the
 * hidden store still loading included. LOCKED stays for a door never opened,
 * and for one closed whose secret is gone, since only its key opens it then.
 */
export function lockWord(me: string, chestId: string, lock: string): 'OPEN' | 'LOCKED' | 'CLOSED' {
  if (openedByHand(me, chestId, lock)) return 'OPEN'
  const reopens = closedByMe(me, chestId, lock) && (!!doorSecret(me, chestId) || storageMode() === 'pending')
  return reopens ? 'CLOSED' : 'LOCKED'
}

/**
 * What this identity opened of this chest this session, while its lock is
 * the one it was opened under, or null: what a card lists and the world
 * floats out of it.
 */
export function openedContents(opened: Record<string, ChestEntry[]>, me: string, chestId: string, lock: string): ChestEntry[] | null {
  return openedByHand(me, chestId, lock) ? opened[openedKey(me, chestId)] ?? null : null
}

/**
 * What opens it was found (a melody played right), and it opens in a moment: kept now, so a page closed before then
 * finds it open. On the disk only: here it is still shut, and its first opening still to be seen (rememberOpened).
 */
export function keepOpened(me: string, chestId: string, lock: string): void {
  keptIds()
  const all = readStored()
  if ((all[me] ?? []).includes(keptAs(chestId, lock))) return
  all[me] = [...(all[me] ?? []).filter((e) => !keptFor(e, chestId)), keptAs(chestId, lock)].slice(-OPENED_MAX)
  try { localStorage.setItem(OPENED_KEY, JSON.stringify(all)) } catch { /* no room: its melody is asked for again */ }
}

/** Shut to this identity again, as if it was never opened here: the preview's test chest and test door, at each visit (store/melodyStart.ts). */
export function forgetOpened(me: string, chestId: string, lock: string): void {
  change(me, (ids) => ids.filter((e) => !keptFor(e, chestId)))
  shutInSession(me, [chestId])
  if (closedByMe(me, chestId, lock)) { const { shut: _shut, ...open } = closedRecord(me, chestId)!; void writeClosed([open]) }
}

/** OPEN opened it: what was inside, for the session, and its id with its lock, kept, so a reload opens it again. A close before is undone. */
export function rememberOpened(me: string, chestId: string, lock: string, contents: ChestEntry[]): void {
  // Closed with CLOSE before: open now. What is still to close below it stays so (store/closedDoors).
  const was = closedRecord(me, chestId)
  if (was?.shut) {
    const { shut: _shut, ...open } = was
    void writeClosed([open])
  }
  useOpenedChests.setState((s) => ({ opened: { ...s.opened, [openedKey(me, chestId)]: contents } }))
  if ((keptIds()[me] ?? []).includes(keptAs(chestId, lock))) return
  // Opened again under a new lock: that lock replaces the one before.
  change(me, (ids) => [...ids.filter((e) => !keptFor(e, chestId)), keptAs(chestId, lock)])
}

/**
 * Reads again (hud/ItemRows readAgain) that failed this session, a signer
 * refusing, by identity, chest and lock: not asked again each time the card
 * is shown, only when OPEN is tapped.
 */
const refused = new Set<string>()
const refusalKey = (me: string, chestId: string, lock: string): string => `${openedKey(me, chestId)}:${lock}`

/** Whether reading this chest again failed this session for this identity, under this lock. */
export function readRefused(me: string, chestId: string, lock: string): boolean {
  return refused.has(refusalKey(me, chestId, lock))
}

/** Reading it again failed: remembered for the session. */
export function refuseRead(me: string, chestId: string, lock: string): void {
  refused.add(refusalKey(me, chestId, lock))
}

/** OPEN was tapped: a refusal before is forgotten. */
export function forgetRefusal(me: string, chestId: string, lock: string): void {
  refused.delete(refusalKey(me, chestId, lock))
}

/**
 * A door signed again under a new id (a new name or label, a MOVE, a new look or
 * lock, the room's other door when one of several goes): what this identity opened
 * of it follows it to the new id, under the lock it has now, so a door open before
 * stays open, here and after a reload (owner, 2026-12-18). The old id's record goes:
 * one record per door. Its CLOSE follows too (store/closedDoors carryClosed).
 */
export function carryOpened(me: string, from: string, to: string, lock: string): void {
  const ids = keptIds()[me]
  if (!ids || from === to || !ids.some((e) => keptFor(e, from))) return
  // One record per door: the old id's goes as the new one's is kept.
  change(me, (now) => [...now.filter((e) => !keptFor(e, to) && !keptFor(e, from)), keptAs(to, lock)])
  const was = useOpenedChests.getState().opened[openedKey(me, from)]
  if (was) useOpenedChests.setState((s) => {
    const { [openedKey(me, from)]: _old, ...rest } = s.opened
    return { opened: { ...rest, [openedKey(me, to)]: was } }
  })
}

/** A chest opened again by a reload's scan: what was inside, for the session. Its id is kept already. */
export function restoreOpened(me: string, chestId: string, contents: ChestEntry[]): void {
  useOpenedChests.setState((s) => ({ opened: { ...s.opened, [openedKey(me, chestId)]: contents } }))
}

/** For tests: forget what is kept, so the next read is from localStorage, and every refusal. */
export function resetOpenedChests(): void {
  kept = null
  unsaved = false
  rev++
  refused.clear()
  useOpenedChests.setState({ opened: {} })
}
