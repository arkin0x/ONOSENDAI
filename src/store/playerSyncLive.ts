/**
 * playerSyncLive.ts - the player record (store/playerSync.ts) wired to the app: the relays, the signer, the tutorial,
 * the tab coming and going, and the stores whose changes it carries. Started once from App.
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

  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) sync.identityChanged()
    else if (s.live && !prev.live) void sync.sync(true)
  })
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

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sync.hide()
      else sync.read()
    })
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => sync.hide())
  setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') sync.read() }, READ_EVERY_MS)
  // Whatever this device already holds goes to the relay the first time (nothing found before is lost).
  sync.identityChanged()
}
