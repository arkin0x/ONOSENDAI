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
  writeCachedSoon(CHAT_CACHE_KEY, lines.slice(-CHAT_MAX))
}

function loadMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

export type SendStatus = 'idle' | 'signing' | 'sending' | 'error'

/**
 * The open dock's tabs (owner ruling 2026-12-03, unified-inventory PROPOSAL-v2.1: "CHAT becomes a tabbed overlay: tab 1
 * (default) region chat; tab 2 Agent chat, supporting several agents; tab 3 notifications"). CHAT is the region's talk,
 * AGENTS the private talk with your agents, NOTIFICATIONS the list that was its own modal before.
 */
export type ChatTab = 'chat' | 'agents' | 'notifications'

interface ChatState {
  lines: ChatLine[]
  /** Whether the dock is unfolded. Folded by default; a message unfolds it. */
  open: boolean
  /** The open dock's tab. Unfolding by the chip, `/`, a line arriving or a tag opens CHAT, the default. */
  tab: ChatTab
  /** The agent AGENTS shows, or null for the default (the one with the newest unread, else the first). */
  agent: string | null
  /** Lines that arrived while CHAT was not on show (folded, or another tab); the chip's dot while above 0. */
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
  /** Unfold on CHAT, or fold. */
  setOpen: (open: boolean) => void
  /** Unfold on a tab (the notifications toast: NOTIFICATIONS; an agent's message: AGENTS on that agent), or switch to it. */
  openTab: (tab: ChatTab, agent?: string | null) => void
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
  tab: 'chat',
  agent: null,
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

  setOpen: (open) => set(open ? { open, tab: 'chat', unread: 0, mentionsUnread: 0 } : { open }),

  // CHAT on show reads its lines; another tab leaves them counted, on CHAT's tab and the chip.
  openTab: (tab, agent) => set({
    open: true,
    tab,
    ...(agent !== undefined ? { agent } : {}),
    ...(tab === 'chat' ? { unread: 0, mentionsUnread: 0 } : {}),
  }),

  toggleMuted: () => {
    const muted = !get().muted
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* private mode */ }
    set({ muted })
  },

  // An emptied draft forgets its picks, so a later "@Al" typed by hand is not taken for one.
  setDraft: (draft) => set({ draft: draft.slice(0, MAX_CHAT_LENGTH), picked: draft.trim() === '' ? [] : get().picked }),

  pick: (mention) => set({ picked: [...get().picked.filter((m) => m.pubkey !== mention.pubkey), mention] }),

  startTo: (mention) => {
    const next = prependMention(get().draft, get().picked, mention, MAX_CHAT_LENGTH)
    set({ draft: next.draft, picked: next.picked, open: true, tab: 'chat', unread: 0, mentionsUnread: 0, focusOnOpen: true, caretOnOpen: next.caret })
  },

  reveal: (lineId) => set({ open: true, tab: 'chat', unread: 0, mentionsUnread: 0, revealId: lineId }),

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
      const outer = await cyber.signEvent(sealed)
      if (outer.pubkey !== inner.pubkey || useCyberspace.getState().identity.pubkey !== inner.pubkey) {
        set({ sendStatus: 'error', sendError: CHAT_SWITCHED })
        return
      }
      const result = await publishMany(relaySet(), outer)
      if (!result.ok) {
        set({ sendStatus: 'error', sendError: `Not sent: ${result.reason}` })
        return
      }
      // Your own line goes straight in: an ephemeral event is not echoed back
      // by every relay, and a line you said should not depend on that.
      const line: ChatLine = { id: inner.id, from: inner.pubkey, text: inner.content, at: inner.created_at, region: key.lookupId, height: key.height, mine: true, mentions: pTagged(inner.tags), plane: cyber.headPlane }
      const lines = mergeLines(get().lines, [line])
      saveLines(lines)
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
    // Unfolding by itself, it opens on CHAT; already open on AGENTS or NOTIFICATIONS, it stays there and the
    // lines are counted on CHAT's tab (the dock never switches tab under your finger).
    const wasOpen = get().open
    const unfold = chatUnfolds(fromOthers, wasOpen)
    const seen = wasOpen ? get().tab === 'chat' : unfold
    set({
      lines,
      open: unfold ? true : wasOpen,
      ...(!wasOpen && unfold ? { tab: 'chat' as const } : {}),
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
 * NOTIFICATIONS on show is the notifications list open (store/useNotifications.ts setOpen): its new rows keep their
 * dots while it is up, and leaving the tab or folding the dock reads them, as closing the old modal did. Kept in step
 * from here, whatever changed the dock (a tap, Escape, a line arriving, leaveModals).
 */
function notificationsOnShow(s: Pick<ChatState, 'open' | 'tab'>): boolean {
  return s.open && s.tab === 'notifications'
}
useChat.subscribe((s, was) => {
  const on = notificationsOnShow(s)
  if (on === notificationsOnShow(was)) return
  if (useNotifications.getState().open !== on) useNotifications.getState().setOpen(on)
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
