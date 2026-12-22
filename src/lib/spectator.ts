/**
 * spectator.ts — follows one avatar's chain off the relay and into the store.
 *
 * The store holds the spectated chain and decides what the scene does with
 * it; this is the socket side: fetch the chain, then keep a subscription open
 * for whatever that pubkey publishes next, so their hops arrive while you
 * watch. A module singleton, because there is one spectated avatar at a time
 * and a subscription has to outlive any component.
 */

import { ChainGapError, askNewestAction, fetchChainEvents, mergeEvents, watchAuthor } from './chains'
import { useCyberspace, type KnownStand } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { buildChain, newestSpawn, newestStretch, type NostrEvent } from './events'
import { useMutes } from '../store/useMutes'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { usePresence } from '../store/usePresence'
import { useRoster } from '../store/useRoster'
import { heldChain, standingOf } from './neighborChains'

/**
 * Where `pubkey` was last seen standing, before their chain is fetched: the
 * newest of what this client already holds about them, or null when it holds
 * nothing (owner, 2026-11-14: "i saw this avatar moving at block 101 yes
 * when i hit spectate it puts me all the way at his spawn and says fetching
 * chain"). Presence first, where they are drawn near you, their chain
 * already read and its stops applied (usePresence, lib/neighborChains.ts);
 * then a target already placed; then the AVATARS list's newest action,
 * placed by its cached verdict (standingOf). A tie goes to the earlier.
 */
export function knownStand(pubkey: string): KnownStand | null {
  const found: KnownStand[] = []
  const person = usePresence.getState().people[pubkey]
  if (person) found.push({ position: person.position, plane: person.plane, lastActive: person.lastActive })
  // Someone presence knows to be stopped stands where they stopped whatever
  // newer action the others hold, until a spawn starts a new chain, as
  // presence itself places them (usePresence standing). A target is placed
  // at its raw head, so it never outranks them then.
  const frozen = person?.frozen === true
  const target = useCyberspace.getState().targets[pubkey]
  if (!frozen && target && (target.status === 'live' || target.status === 'partial')) found.push({ position: target.position, plane: target.plane, lastActive: target.lastActive })
  const listed = useRoster.getState().list.find((a) => a.pubkey === pubkey)
  if (listed && !(frozen && listed.type !== 'spawn')) {
    const at = standingOf(listed)
    found.push({ position: at.position, plane: at.plane, lastActive: at.createdAt })
  }
  let best: KnownStand | null = null
  for (const k of found) if (best === null || (k.lastActive ?? -1) > (best.lastActive ?? -1)) best = k
  return best ? { ...best, position: { ...best.position } } : null
}

/**
 * Their chain as presence already read it (lib/neighborChains.ts), when it
 * reaches the action presence draws them at and is no older than where they
 * were last seen (`known`): shown at once, trail and all, while the relays
 * are asked again. Empty otherwise, since it would stand them somewhere
 * older and the fetch would then move them forward again.
 */
function chainInHand(pubkey: string, known: KnownStand | null): NostrEvent[] {
  const person = usePresence.getState().people[pubkey]
  if (!person) return []
  const held = heldChain(pubkey)
  const chain = buildChain(held, pubkey)
  const head = chain[chain.length - 1]
  if (!head || !chain.some((a) => a.id === person.actionId)) return []
  return known?.lastActive != null && head.createdAt < known.lastActive ? [] : held
}

/**
 * Where `pubkey` stands by their newest action alone, asked of the relays as
 * presence asks after someone quiet (lib/chains.ts askNewestAction: one REQ,
 * limit 1, closed on its answer), or null when no relay holds one or none
 * answered. Placed as the AVATARS list places an action (standingOf: a
 * verdict already cached on their chain, else the action's own coordinate).
 */
export async function newestStand(pubkey: string): Promise<KnownStand | null> {
  try {
    const action = await askNewestAction(pubkey)
    if (!action || action.pubkey !== pubkey) return null
    const at = standingOf(action)
    return { position: { ...at.position }, plane: at.plane, lastActive: action.createdAt }
  } catch {
    return null
  }
}

let current: { pubkey: string; close: () => void } | null = null

/** At least this long between two drawings of a chain still being read, */
const DRAW_EVERY_MS = 700
/** and this many times what the last one took: on a phone, a long chain's rows are not built over and over. */
const DRAW_REST = 12

/**
 * Shows a chain as it is read (chains.ts fetchChainEvents `newestFirst`): the newest stretch at once, then longer ones
 * as they land (events.ts newestStretch, store setSpectateStretch), each a little after the last. Nothing over a whole
 * chain already on show, nor for someone presence knows to be stopped, whom their newest moves would stand elsewhere
 * than where they are drawn (knownStand). What is on show goes as soon as it is known not to be their chain: a newer
 * spawn, or a fork among its links.
 */
function stretchDrawer(pubkey: string, wanted: () => boolean, live: () => NostrEvent[]): { onRead: (read: () => NostrEvent[]) => void; heard: () => void; end: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  let nextAt = 0
  let latest: (() => NostrEvent[]) | null = null
  const draw = (): void => {
    timer = null
    if (!wanted()) return
    const shown = useCyberspace.getState().spectate
    if (!shown || shown.pubkey !== pubkey || (shown.actions.length > 0 && !shown.stretch)) return
    if (usePresence.getState().people[pubkey]?.frozen) return
    const began = performance.now()
    const events = mergeEvents(latest?.() ?? [], live())
    const rows = newestStretch(events, pubkey)
    const spawn = newestSpawn(events, pubkey)
    const on = shown.actions[0]
    const stale = on !== undefined && (rows === 'fork' || (spawn !== null && spawn.id !== (on.genesisId ?? on.id)))
    const next = rows === 'fork' ? [] : rows ?? []
    // Never a shorter one of the same chain: what is on show may be from the read before this one (lib/nearbyReturn.ts).
    if (stale || next.length > shown.actions.length) useCyberspace.getState().setSpectateStretch(pubkey, events, next)
    nextAt = performance.now() + Math.max(DRAW_EVERY_MS, (performance.now() - began) * DRAW_REST)
  }
  const soon = (): void => { timer ??= setTimeout(draw, Math.max(0, nextAt - performance.now())) }
  return {
    onRead: (read) => { latest = read; soon() },
    heard: soon,
    end: () => { if (timer !== null) clearTimeout(timer); latest = null },
  }
}

export async function spectate(pubkey: string, seed: NostrEvent[] = []): Promise<void> {
  // Someone blocked is not watched: their avatar and chain are what the block hides (store/useMutes).
  if (useMutes.getState().muted.pubkeys.has(pubkey)) {
    useToast.getState().show({ label: 'BLOCKED', meta: 'Unblock them to spectate.', mark: 'block', ms: BRIEF_TOAST_MS })
    return
  }
  // From one avatar to the next, only the old watch closes: the spectation
  // itself is replaced by beginSpectate, which carries the first one's
  // return view over. Ending it here first dropped that view in BUILD mode,
  // where ending a spectation puts no angle back, so the camera came home
  // to the angle of the switch (review of #235).
  closeWatch()
  const store = useCyberspace.getState()
  // In BUILD mode the build cursor's view stays up and is aimed at them, so
  // the mode carries on beside the spectation (store/useBuilder.ts).
  // They start where they were last seen, if anywhere (knownStand), then
  // where their newest action puts them (newestStand, below), and FETCHING
  // CHAIN says the rest is on its way.
  const known = knownStand(pubkey)
  store.beginSpectate(pubkey, useBuilder.getState().active, known)

  // Anything published while the fetch is in flight is caught by the watch,
  // which starts from a minute ago so nothing falls between the two.
  const since = Math.floor(Date.now() / 1000) - 60
  // A chain already in hand (a spectation being resumed) stands at once, so
  // the explored link survives the refetch: the ids match and the store keeps it.
  let events: ReturnType<typeof mergeEvents> = mergeEvents([], seed)
  if (events.length > 0) store.setSpectateChain(pubkey, events)
  else {
    // The chain presence already read is shown while the relays are asked
    // again; FETCHING CHAIN stays up until they answer.
    events = mergeEvents([], chainInHand(pubkey, known))
    if (events.length > 0) store.setSpectateChain(pubkey, events, 'loading')
  }
  // Set when the relays hold the chain with a stretch missing; kept for every
  // later update, since a new action does not fill an old hole.
  let partial = false
  // FETCHING CHAIN stays up until the fetch below settles, whatever the
  // watch hears meanwhile.
  let fetching = true
  const stop = new AbortController()
  // With no chain in hand, what is read is shown as it lands (stretchDrawer), and a move heard meanwhile with it.
  const reading = events.length === 0
  const drawer = stretchDrawer(pubkey, () => current === watching && fetching, () => events)
  const unwatch = watchAuthor(pubkey, since, (ev) => {
    if (current?.pubkey !== pubkey) return
    events = mergeEvents(events, [ev])
    if (reading && fetching) { drawer.heard(); return }
    useCyberspace.getState().setSpectateChain(pubkey, events, partial ? 'partial' : fetching ? 'loading' : undefined)
  })
  const watching = { pubkey, close: () => { unwatch(); drawer.end(); stop.abort() } }
  current = watching

  // With no chain in hand, a whole chain can take many seconds to read (owner, 2026-12-12: "it loads arkinox's
  // entire chain before I can see his current position; this takes like 10 seconds"). Their newest action, asked
  // alone, says where they stand now: the scene goes there as soon as it is heard, and the chain, still being
  // read, fills in their trail and has the last word. One small question, its REQ closed on its answer. Not asked
  // of someone presence holds: it watches them live and has placed them already, a stop on their chain included,
  // which a newest action alone knows nothing of.
  if (events.length === 0 && !usePresence.getState().people[pubkey]) {
    void newestStand(pubkey).then((at) => {
      if (at && current === watching) useCyberspace.getState().setSpectateKnown(pubkey, at)
    })
  }

  try {
    // Newest first, and nobody asked for the rest once the spectation ends (chains.ts fetchNewestFirst).
    const fetched = await fetchChainEvents(pubkey, undefined, [], undefined, { newestFirst: { stop: stop.signal, onRead: drawer.onRead } })
    fetching = false
    drawer.end()
    if (current !== watching) return
    events = mergeEvents(fetched, events)
    useCyberspace.getState().setSpectateChain(pubkey, events)
  } catch (err) {
    fetching = false
    drawer.end()
    if (current !== watching) return
    // A stretch of the chain is on no relay: show it up to the hole and say
    // so, because for a viewer the hole may never fill. Your own chain holds
    // on the same answer instead (chainHold.ts).
    if (err instanceof ChainGapError) {
      partial = true
      events = mergeEvents(err.events, events)
      useCyberspace.getState().setSpectateChain(pubkey, events, 'partial')
      return
    }
    useCyberspace.getState().setSpectateChain(pubkey, events, 'error')
  }
}

function closeWatch(): void {
  current?.close()
  current = null
}

export function stopSpectating(): void {
  closeWatch()
  if (useCyberspace.getState().spectate) useCyberspace.getState().endSpectate()
}

let watchingBlocks = false

/**
 * A block of the person being spectated ends the spectation: their avatar
 * and chain are what it hides (store/useMutes). Started from App, once every
 * store has loaded: the mute store is imported by the stores this one
 * imports, so a subscription made while this module loads could run first.
 */
export function watchBlockedSpectation(): void {
  if (watchingBlocks) return
  watchingBlocks = true
  useMutes.subscribe((s, prev) => {
    if (s.muted === prev.muted) return
    const watched = useCyberspace.getState().spectate?.pubkey
    if (watched && s.muted.pubkeys.has(watched)) stopSpectating()
  })
}

// However a spectation ends (END SPECTATION, a view that replaces it, an
// identity switch), the relay watch on that pubkey goes with it. focusOn
// clears the spectation in the store and could not reach the socket here,
// so the subscription used to stay open (review of #235).
useCyberspace.subscribe((s) => {
  if (current && s.spectate?.pubkey !== current.pubkey) closeWatch()
})
