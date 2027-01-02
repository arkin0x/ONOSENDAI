/**
 * playerSyncLive.ts - the player record (store/playerSync.ts) wired to the app: the relays, the signer, the tutorial,
 * the tab coming and going, and the stores whose changes it carries. Started once from App.
 *
 * Starred places and TARGET are read from this device's database a moment after an identity comes on screen: once a
 * list has been read, the relay's copy is laid into it (store/playerLists.ts never takes a list not read for removals).
 *
 * READ on start, on every identity switch, when LIVE comes on, when the tab is shown again, and every READ_EVERY_MS
 * while it is shown. A change in a store it carries sets the next write (store/selfRecordSync.ts: hard changes soon,
 * soft ones later, never two tries within the floor). Hiding the page writes what waits.
 */

import { CYBERSPACE_RELAY, publishMany, queryChecked, relaySet } from '../lib/relay'
import { READ_EVERY_MS, setSelfDeps, type SelfDeps } from './selfRecordSync'
import { playerSync } from './playerSync'
import { useCyberspace } from './useCyberspace'
import { tutorialRunFor } from './useTutorial'
import { useWildWatch } from './wildWatch'
import { useSpriteWatch } from './spriteWatch'
import type { SpriteRecord } from '../lib/sprites/watch'
import { useLadder } from './useLadder'
import { useFeats } from './useFeats'
import { useStirColours } from './stirColours'
import { onCraftMarks } from './craftMarks'
import { useCodexFinds } from './codexFinds'
import { starredList, useStarred } from './useStarred'
import { useNotifications } from './useNotifications'
import { useTutorial } from './useTutorial'
import { useFoundGames } from '../lib/games/discovered'
import { useNewcomer } from '../newcomer/useNewcomer'
import { targetsKept } from './useCyberspace'
import { showLockUprightFor, useLockUpright } from './lockUpright'

const sameRelay = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\/+$/, '') === b.trim().toLowerCase().replace(/\/+$/, '')
/** A person may be reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000
/** Changes in the stores are looked at together after this long: a sprite's travel is measured every second. */
const LOOK_MS = 3_000

/** The live deps every private record of this kind shares. */
export const LIVE_SELF_DEPS: Partial<SelfDeps> = {
  self: () => useCyberspace.getState().identity.pubkey,
  live: () => useCyberspace.getState().live,
  tutorial: (me) => tutorialRunFor(me),
  crypto: () => {
    const c = useCyberspace.getState().selfCrypto()
    return { nip44Encrypt: c.nip44Encrypt, nip44Decrypt: c.nip44Decrypt }
  },
  asks: () => useCyberspace.getState().signerKind !== 'local',
  fetch: async (filter) => { const r = await queryChecked(filter); return { events: r.events, trouble: !!r.trouble } },
  sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
  // Saved means the canonical relay took it, as for the hidden list and the starred chunks.
  publish: async (event) => {
    const res = await publishMany(relaySet(), event)
    if (res.ok && res.accepted && !res.accepted.some((u) => sameRelay(u, CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
    return res
  },
}

let started = false

export function startPlayerSync(): void {
  if (started) return
  started = true
  setSelfDeps(LIVE_SELF_DEPS)
  const sync = playerSync

  let look: ReturnType<typeof setTimeout> | null = null
  const changed = (): void => {
    if (look) return
    look = setTimeout(() => { look = null; sync.changed() }, LOOK_MS)
  }

  const targetKey = (t: Record<string, { name: string | null }>): string => Object.keys(t).sort().map((k) => `${k}:${t[k].name ?? ''}`).join(',')
  let tracked = ''
  /** A list read for the identity on screen since the last sync: the relay's copy is laid into it now. */
  const ready = { places: '', targets: '' }
  const listsRead = (): void => {
    const me = useCyberspace.getState().identity.pubkey
    const places = starredList.ready() === me ? me : ''
    const targets = targetsKept(me) ? me : ''
    if (places === ready.places && targets === ready.targets) return
    const fresh = (places && places !== ready.places) || (targets && targets !== ready.targets)
    ready.places = places
    ready.targets = targets
    if (fresh) void sync.sync(true)
  }
  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) { showLockUprightFor(s.identity.pubkey); sync.identityChanged() }
    else if (s.live && !prev.live) void sync.sync(true)
    // A tracked target's chain moving replaces `targets`: only who is tracked, and their names, count.
    if (s.targets !== prev.targets) { const now = targetKey(s.targets); if (now !== tracked) { tracked = now; listsRead(); changed() } }
    if (s.respawns !== prev.respawns) changed()
  })
  useStarred.subscribe((s, p) => { if (s.places !== p.places) { listsRead(); changed() } })
  useNotifications.subscribe((s, p) => { if (s.lastSeen !== p.lastSeen) changed() })
  useTutorial.subscribe((s, p) => { if (s.active !== p.active) changed() })
  useFoundGames.subscribe(changed)
  useNewcomer.subscribe((s, p) => { if (s.record !== p.record) changed() })
  useWildWatch.subscribe((s, p) => { if (s.record !== p.record) changed() })
  // A watched sprite's travel (how far along it is) changes as it moves and is not in the record: only the marks count.
  const marksOf = (w: SpriteRecord['watched']): string => Object.keys(w).sort().map((id) => `${id}:${w[id].at}:${w[id].from ? w[id].block : -1}`).join(',')
  let marks = ''
  useSpriteWatch.subscribe((s, p) => {
    let moved = s.record.seen !== p.record.seen || s.record.off !== p.record.off
    if (s.record.watched !== p.record.watched) { const now = marksOf(s.record.watched); if (now !== marks) { marks = now; moved = true } }
    if (moved) changed()
  })
  useLadder.subscribe((s, p) => { if (s.progress !== p.progress) changed() })
  useFeats.subscribe((s, p) => { if (s.progress !== p.progress) changed() })
  useStirColours.subscribe(changed)
  useCodexFinds.subscribe((s, p) => { if (s.finds !== p.finds && !s.reading) changed() })
  onCraftMarks(changed)
  // LOCK UPRIGHT, the identity on screen's (store/lockUpright.ts); another identity's choice shown is no change.
  useLockUpright.subscribe((s, p) => { if (s.on !== p.on && s.me === p.me) changed() })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sync.hide()
      else sync.read()
    })
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => sync.hide())
  setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') sync.read() }, READ_EVERY_MS)
  showLockUprightFor(useCyberspace.getState().identity.pubkey)
  // Whatever this device already holds goes to the relay the first time (nothing found before is lost).
  sync.identityChanged()
}
