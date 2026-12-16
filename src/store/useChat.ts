/**
 * useChat.ts — talk to whoever is standing where you are.
 *
 * A chat line is a kind 23333 event, signed by you, that never travels bare:
 * it is sealed inside a kind 23330 ephemeral envelope keyed to the region you
 * said it in, the cube of side 2^SCAN_MAX_HEIGHT around you. The relay keeps
 * nothing and hands the envelope to whoever is subscribed at that moment;
 * whoever is standing in that cube has its key from their own passive scan
 * and reads the words. Everyone else sees ciphertext, and only while it is
 * in flight.
 *
 * What is kept on this device is the words, who said them, when, and which
 * region they were said in: enough to read the room again after a reload.
 * The signed events are not kept; they are said and gone, as the kind says.
 */

import { composedIn, failWords, heldShowing, mayGoHere, noteWritten, onSpeakeasySwitch, type WrittenIn } from '../lib/speakeasyRoute'
import { activeSpeakeasy } from './speakeasyMode'
import { buzzGate } from '../lib/buzz'
import { create } from 'zustand'
import { chatInnerTemplate, chatInners, chatRumor, bagTemplate, CHAT_BAG_KIND, MAX_CHAT_LENGTH } from '../lib/hidden'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { publishMany, relaySet } from '../lib/relay'
import { chime } from '../lib/chime'
import { useCyberspace } from './useCyberspace'
import { useSecrets } from './useSecrets'
import { SCAN_MAX_HEIGHT } from './useShards'
import { encodeMentions, freshMentions, prependMention, pTagged, type Mention } from '../lib/mentions'
import { mentionNotification } from '../lib/notifications'
import { useNotifications } from './useNotifications'
import { useMutes } from './useMutes'
import { hidesThing } from '../lib/muteList'
import { placeOf } from '../lib/chests'
import { readCached, takeLocal, writeCachedSoon } from '../lib/deviceCache'

export interface ChatLine {
  /** The inner event's id: the line's identity, what stops a repeat. */
  id: string
  from: string
  text: string
  /** Seconds since the epoch, as the sender signed it. */
  at: number
  /** The region it was said in: the envelope's `d`. */
  region: string
  /** The cube's height; how far the words carried. */
  height: number
  mine: boolean
  /**
   * Who the line's p tags name: the people it is addressed to (arkinox,
   * 2026-10-11). Absent on lines kept before mentions existed.
   */
  mentions?: string[]
  /** The plane its C names (DECK-0005 §3.2, The plane). Absent: it names none, or was kept before this field existed; shown in both. */
  plane?: 0 | 1
}

/** The lines of the plane chat listens in (listeningPlane): one said in the other plane, kept before a change of plane, is not this room's talk here. */
export function linesInPlane(lines: readonly ChatLine[], plane: 0 | 1): ChatLine[] {
  return lines.filter((l) => l.plane === undefined || l.plane === plane)
}

/** Where older builds kept the lines: moved to the device cache once (lib/deviceCache.ts takeLocal). */
const STORAGE_KEY = 'onosendai:chat'
/** The device cache's record for the lines. */
export const CHAT_CACHE_KEY = 'chat'
const MUTE_KEY = 'onosendai:chat:muted'
/** Lines kept on this device, oldest dropped first. */
export const CHAT_MAX = 500

function keptLines(list: unknown): ChatLine[] {
  return Array.isArray(list) ? (list as ChatLine[]).filter((l) => l && typeof l.id === 'string' && typeof l.text === 'string' && typeof l.at === 'number') : []
}

/** What an older build left in localStorage, moved to the device cache once: read now, so the first frame has the lines. */
function loadLines(): ChatLine[] {
  return keptLines(takeLocal(STORAGE_KEY, CHAT_CACHE_KEY))
}

/** Set by CLEAR: the kept lines read in a moment later must not bring back what was cleared. */
let clearedAt: number | null = null

/** Kept on the device in IndexedDB, never localStorage (arkinox, 2026-11-17). */
function saveLines(lines: ChatLine[]): void {
  // Never a speakeasy's lines: the kept history is normal cyberspace's (SPEAKEASY MODE).
  if (activeSpeakeasy()) return
  writeCachedSoon(CHAT_CACHE_KEY, lines.slice(-CHAT_MAX))
}

function loadMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

export type SendStatus = 'idle' | 'signing' | 'sending' | 'error'

interface ChatState {
  lines: ChatLine[]
  /** Whether the dock is unfolded. Folded by default; a message unfolds it. */
  open: boolean
  /** Lines that arrived while the dock was folded; the chip's dot while above 0. */
  unread: number
  /**
   * Of those, the lines that tagged you (arkinox, 2026-10-13): while above 0
   * the chip carries an @ badge with the count instead of the plain dot.
   */
  mentionsUnread: number
  /** A line to bring into view when the dock is next drawn open (a tag's notification). */
  revealId: string | null
  /** Where the caret goes when the dock next takes focus: after a tag CHAT put at the start. */
  caretOnOpen: number | null
  muted: boolean
  draft: string
  /** People picked from the @ list for this draft; resolved to NIP-27 on send. */
  picked: Mention[]
  /** Set by the `/` key: unfold and put the caret in the line. */
  focusOnOpen: boolean
  sendStatus: SendStatus
  sendError: string | null
  setOpen: (open: boolean) => void
  toggleMuted: () => void
  setDraft: (draft: string) => void
  /** Remember someone picked from the @ list, so send can turn their @Name into nostr:npub. */
  pick: (mention: Mention) => void
  /** CHAT on someone's avatar card: unfold, `@them ` at the start of the draft, the caret after it. */
  startTo: (mention: Mention) => void
  /** Unfold and bring one line into view: a tag's notification, tapped. */
  reveal: (lineId: string) => void
  /** Say the draft into the region you are standing in. */
  send: () => Promise<void>
  /** An ephemeral envelope from the relay: open it with what you have. */
  receive: (outer: NostrEvent) => Promise<void>
  /** Forget every line on this device. The relay never had them. */
  clear: () => void
}

/**
 * The key a line is sealed with: the widest cube the passive scan reaches,
 * so that anyone whose scan reaches it (which is everyone standing in it)
 * can open it. A smaller cube would carry less far for no gain.
 */
export function sendKey(): { lookupId: string; keyHex: string; height: number } | null {
  const current = useSecrets.getState().current
  let best: { lookupId: string; keyHex: string; height: number } | null = null
  for (const [lookupId, k] of Object.entries(current)) {
    if (k.height > SCAN_MAX_HEIGHT) continue
    if (!best || k.height > best.height) best = { lookupId, keyHex: k.keyHex, height: k.height }
  }
  return best
}

/** Newest last, no repeats: one line per inner event id. */
/**
 * The plane chat listens in (DECK-0005 §3.2, The plane): at the head, the
 * plane you stand in, which a toggle lined up for the next hop does not
 * change until it is committed; spectating, in free view or in your history,
 * the plane the view is in, as the room keys follow the view.
 */
/** A heard line's plane from its C, as a field to spread: none when it names none. */
function linePlane(e: Parameters<typeof placeOf>[0]): { plane?: 0 | 1 } {
  const p = placeOf(e)?.plane
  return p === undefined ? {} : { plane: p }
}

export function listeningPlane(s: Pick<ReturnType<typeof useCyberspace.getState>, 'atHead' | 'headPlane' | 'anchorPlane'>): 0 | 1 {
  return s.atHead() ? s.headPlane : s.anchorPlane
}

export function mergeLines(have: ChatLine[], add: ChatLine[]): ChatLine[] {
  const seen = new Set(have.map((l) => l.id))
  const fresh = add.filter((l) => !seen.has(l.id))
  if (fresh.length === 0) return have
  return [...have, ...fresh].sort((a, b) => a.at - b.at).slice(-CHAT_MAX)
}

/**
 * True while an arriving line must not unfold the dock: on a phone with the
 * controls out, unfolding would put them away (arkinox, 2026-10-07). Set by
 * linkChatAndPad in usePad.ts, which owns the controls; false otherwise.
 */
let holdFolded: () => boolean = () => false
export function setHoldFolded(hold: () => boolean): void { holdFolded = hold }

/**
 * No HUD on (App, hud/noHud.ts): someone speaking never unfolds the dock by
 * itself, which would bring the HUD back in any chatty room (review of #1220).
 * The line still lands, counts as unread and chimes, as a folded dock's does.
 */
let quietUnfold: () => boolean = () => false
export function setQuietUnfold(quiet: () => boolean): void { quietUnfold = quiet }

/** Whether lines just arrived unfold the dock: someone else spoke, and it is open already or free to unfold. */
export function chatUnfolds(fromOthers: boolean, open: boolean): boolean {
  return fromOthers && (open || (!holdFolded() && !quietUnfold()))
}

/** The least time between two buzzes for tags from the same person. */
export const MENTION_BUZZ_MS = 5_000

/** One short vibration for tags from these senders, each at most once per MENTION_BUZZ_MS, only while the tab is on screen (lib/buzz.ts). */
export function buzzFor(senders: readonly string[], now = Date.now()): boolean {
  return buzzGate(senders, now, MENTION_BUZZ_MS, 60)
}

/** Said when the identity changed while a line was sealed or signed: nothing was sent. */
const CHAT_SWITCHED = 'You switched identity while this line was on its way, so it was not sent. Send it again to say it as the identity signed in now.'

export const useChat = create<ChatState>((set, get) => ({
  lines: loadLines(),
  open: false,
  unread: 0,
  mentionsUnread: 0,
  revealId: null,
  caretOnOpen: null,
  muted: loadMuted(),
  draft: '',
  picked: [],
  focusOnOpen: false,
  sendStatus: 'idle',
  sendError: null,

  setOpen: (open) => set(open ? { open, unread: 0, mentionsUnread: 0 } : { open }),

  toggleMuted: () => {
    const muted = !get().muted
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* private mode */ }
    set({ muted })
  },

  // An emptied draft forgets its picks, so a later "@Al" typed by hand is not taken for one.
  setDraft: (draft) => {
    noteDraftRoom(draft)
    set({ draft: draft.slice(0, MAX_CHAT_LENGTH), picked: draft.trim() === '' ? [] : get().picked })
  },

  pick: (mention) => set({ picked: [...get().picked.filter((m) => m.pubkey !== mention.pubkey), mention] }),

  startTo: (mention) => {
    const next = prependMention(get().draft, get().picked, mention, MAX_CHAT_LENGTH)
    noteDraftRoom(next.draft)
    set({ draft: next.draft, picked: next.picked, open: true, unread: 0, mentionsUnread: 0, focusOnOpen: true, caretOnOpen: next.caret })
  },

  reveal: (lineId) => set({ open: true, unread: 0, mentionsUnread: 0, revealId: lineId }),

  send: async () => {
    const text = get().draft.trim()
    if (!text || get().sendStatus === 'signing' || get().sendStatus === 'sending') return
    const key = sendKey()
    if (!key) {
      set({ sendStatus: 'error', sendError: 'No region key yet: the scan of where you stand has not finished.' })
      return
    }
    // Each @Name picked from the list goes out as nostr:npub (NIP-27), and the
    // people it names as p tags (arkinox, 2026-10-11).
    const wire = encodeMentions(text, get().picked)
    if (wire.text.length > MAX_CHAT_LENGTH) {
      set({ sendStatus: 'error', sendError: 'Too long once the mentions are written out. Shorten the line.' })
      return
    }
    // SPEAKEASY MODE: written in one place, never sent from another (writtenHere); nothing while a hold is showing.
    if (heldShowing() || !writtenHere()) return
    const cyber = useCyberspace.getState()
    const now = Math.floor(Date.now() / 1000)
    try {
      set({ sendStatus: 'signing', sendError: null })
      // The line is a rumor, never signed: only the envelope is (chatRumor).
      // Its C is where you stand: the head's position in the head's plane,
      // never the plane lined up for the next hop. The room is shared by both
      // planes, and the C is what tells listeners which one you spoke in
      // (DECK-0005 §3.2, The plane).
      const inner = chatRumor(chatInnerTemplate(wire.text, cyber.position, cyber.headPlane, now, key.lookupId, wire.pubkeys), cyber.identity.pubkey)
      set({ sendStatus: 'sending' })
      const sealed = await bagTemplate([inner], hexToBytes(key.keyHex), key.lookupId, key.height, now, CHAT_BAG_KIND)
      // The line names its author, and the envelope is signed by whoever is
      // signed in when the seal is done. A switch while it was sealed had the
      // new identity sign an envelope holding the old one's line: both keys in
      // one event anyone in the room can open, a public link between them.
      // Looked at before the signer is asked, so the new identity is never
      // asked to sign it, and again once the signature is back: a remote
      // signer can answer for the old identity after the switch, and sent
      // then, the old line went out over relays signed in as the new one, as
      // relay.ts never lets an AUTH do (StaleIdentity). The line stays in the
      // box to send again (identity-switch audit, 2026-11-19).
      if (useCyberspace.getState().identity.pubkey !== inner.pubkey) {
        set({ sendStatus: 'error', sendError: CHAT_SWITCHED })
        return
      }
      // Looked at again before the signer is asked: a speakeasy entered, left or switched while it was sealed.
      if (!writtenHere()) { set({ sendStatus: 'idle', sendError: null }); return }
      // Where it goes: the speakeasy signing begins in (the store's signEvent binds it there), or normal cyberspace.
      const sentIn = composedIn()
      const outer = await cyber.signEvent(sealed)
      if (outer.pubkey !== inner.pubkey || useCyberspace.getState().identity.pubkey !== inner.pubkey) {
        set({ sendStatus: 'error', sendError: CHAT_SWITCHED })
        return
      }
      const result = await publishMany(relaySet(), outer)
      if (!result.ok) {
        // A speakeasy's reasons, and a relay's refusal there, in plain words (failWords); otherwise as ever.
        set({ sendStatus: 'error', sendError: failWords('Not sent', result.reason, sentIn) })
        return
      }
      // Your own line goes straight in: an ephemeral event is not echoed back
      // by every relay, and a line you said should not depend on that.
      const line: ChatLine = { id: inner.id, from: inner.pubkey, text: inner.content, at: inner.created_at, region: key.lookupId, height: key.height, mine: true, mentions: pTagged(inner.tags), plane: cyber.headPlane }
      const lines = mergeLines(get().lines, [line])
      saveLines(lines)
      draftRoom = undefined
      set({ lines, draft: '', picked: [], sendStatus: 'idle', sendError: null })
    } catch (err) {
      set({ sendStatus: 'error', sendError: err instanceof Error ? err.message : String(err) })
    }
  },

  receive: async (outer) => {
    const region = outer.tags.find((t) => t[0] === 'd')?.[1]
    if (!region) return
    // Your own cube, or one of the 26 around it: a line said across the wall.
    const secrets = useSecrets.getState()
    const key = secrets.current[region] ?? secrets.neighbors[region]
    if (!key) return
    // A room's key and d are shared by both planes (spec §7.6 Planes), so a
    // line said at these X, Y and Z in the other plane opens here too. Only
    // lines whose C is in the plane you listen from are heard; a line with no
    // C names no plane and is heard in both (DECK-0005 §3.2, The plane).
    const plane = listeningPlane(useCyberspace.getState())
    const inners = (await chatInners(outer, hexToBytes(key.keyHex))).filter((e) => {
      const said = placeOf(e)
      return said === null || said.plane === plane
    })
    if (inners.length === 0) return
    const me = useCyberspace.getState().identity.pubkey
    // A line by someone blocked, or one muted by its id, never lands: no
    // unfold, no unread, no chime, no mention (store/useMutes). Ephemeral, so
    // an UNBLOCK shows only what is said after it.
    const muted = useMutes.getState().muted
    const add = inners.filter((e) => !hidesThing(muted, { authors: [e.pubkey], ids: [e.id] }, me)).map((e) => ({ id: e.id, from: e.pubkey, text: e.content.slice(0, MAX_CHAT_LENGTH), at: e.created_at, region, height: key.height, mine: e.pubkey === me, mentions: pTagged(e.tags), ...linePlane(e) }))
    if (add.length === 0) return
    const before = get().lines
    const lines = mergeLines(before, add)
    if (lines === before) return
    saveLines(lines)
    const theirs = lines.length - before.length
    const fromOthers = add.some((l) => !l.mine)
    // Lines that tag you and have just arrived (not a replayed room).
    const tagged = freshMentions(add, new Set(before.map((l) => l.id)), me, Math.floor(Date.now() / 1000))
    // Someone spoke: the dock unfolds and, unless it is muted, chimes. Not
    // over the controls on a phone (holdFolded), nor under No HUD
    // (quietUnfold): there it stays folded, the line counts as unread, and the
    // chip carries the dot until it is opened.
    const unfold = chatUnfolds(fromOthers, get().open)
    const seen = get().open || unfold
    set({
      lines,
      open: unfold ? true : get().open,
      unread: seen ? 0 : get().unread + theirs,
      mentionsUnread: seen ? 0 : get().mentionsUnread + tagged.length,
    })
    if (fromOthers && !get().muted) chime()
    // A tag is more than a line (arkinox, 2026-10-13): it goes into
    // NOTIFICATIONS, which raises the toast, and the phone buzzes once per
    // sender every few seconds. It never unfolds the dock on its own.
    for (const l of tagged) useNotifications.getState().addMention(me, mentionNotification(l))
    buzzFor(tagged.map((l) => l.from))
  },

  clear: () => {
    clearedAt = Date.now()
    saveLines([])
    set({ lines: [], unread: 0, mentionsUnread: 0, revealId: null })
  },
}))

/**
 * SPEAKEASY MODE: where the line in the box was written, taken when typing
 * starts (undefined: the box is empty; lib/speakeasyRoute.ts noteWritten).
 * ONE WAY (mayGoHere): a line written inside a speakeasy goes only there,
 * however often Enter is pressed after a switch, an EXIT or a quiet return;
 * it stays in the box with a short toast, and only emptying the box lets
 * what is typed next go anywhere else. A line written outside is held once
 * and may go in on a later Enter; it stays written outside (LetIn), so after
 * EXIT it goes as ever. While the toast is up, Enter sends nothing
 * (heldShowing), so a double tap or a held key never sends it.
 */
let draftRoom: WrittenIn

function noteDraftRoom(draft: string): void {
  draftRoom = noteWritten(draftRoom, draft)
}

/** Whether the line in the box may go out where you are now (mayGoHere). */
function writtenHere(): boolean {
  const may = mayGoHere(draftRoom)
  if (may.go) return true
  draftRoom = may.written
  return false
}

/** For tests: the box's beginning forgotten. */
export function forgetDraftRoomForTest(): void {
  draftRoom = undefined
}

/**
 * SPEAKEASY MODE: entering one, switching or EXIT empties the dock, and the
 * feed asks the new source again (lib/relay.ts restarts every live feed).
 * Back in normal cyberspace, its kept history comes back; a speakeasy's lines
 * are never kept on the device (saveLines).
 */
onSpeakeasySwitch((room) => {
  useChat.setState({ lines: [], unread: 0, mentionsUnread: 0, revealId: null })
  if (room) return
  void readCached(CHAT_CACHE_KEY).then((data) => {
    if (activeSpeakeasy()) return
    const cur = useChat.getState().lines
    const lines = mergeLines(keptLines(data), cur)
    if (lines !== cur) useChat.setState({ lines })
  }, () => undefined)
})

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __chat: typeof useChat }).__chat = useChat
}

/**
 * The lines kept on the device, merged in once at start (by id, in time
 * order, CHAT_MAX at most), a moment after the first frame. They are history,
 * never news: no unread, no chime, no unfold. Nothing comes back after a CLEAR.
 */
export const chatHydrated: Promise<void> = readCached(CHAT_CACHE_KEY).then((data) => {
  if (clearedAt !== null) return
  const kept = keptLines(data)
  const cur = useChat.getState().lines
  const lines = kept.length > 0 ? mergeLines(kept, cur) : cur
  if (lines !== cur) useChat.setState({ lines })
  // The merged list, in place of any write made before the kept one was read
  // (nothing kept, or a read that failed: nothing to put back, so no write).
  if (data !== undefined) saveLines(lines)
}, () => undefined)
