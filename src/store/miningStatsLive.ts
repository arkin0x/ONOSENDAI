/**
 * miningStatsLive.ts: store/miningStats.ts wired to the app: the relays, the
 * signer, the tutorial, the page going hidden, and the clock of time spent in
 * TERRAIN. Started once from App.
 *
 * TIME IN TERRAIN. Counted while TERRAIN is the mode, the tab is on screen
 * and you stand in a chunk surveyed or developed (by you, or by someone whose
 * claim is yours to build on: useTerrain hereSurveyedBy), for the identity on
 * screen as it started: every TICK_MS, at once whenever TERRAIN, the tab or
 * the identity changes, and within SAMPLE_MS of walking into or out of such a
 * chunk (store/terrainClock.ts). Time in an unsurveyed chunk, where nothing
 * can be mined, is not counted (owner, 2026-12-06). Time counted before this
 * rule stays as it was: the stored total has no record of where it was spent.
 */

import { swarmHeld, whenSwarmScanned } from '../lib/swarm/swarmGrant'
import { CYBERSPACE_RELAY, publishMany, queryChecked, relaySet } from '../lib/relay'
import { useCyberspace } from './useCyberspace'
import { hereSurveyedBy, terrainSession, useTerrain } from './useTerrain'
import { terrainClock } from './terrainClock'
import { tutorialRunFor } from './useTutorial'
import { addTerrainTime, identityChanged, nudgeMining, schedule, setMiningDeps, type MiningDeps } from './miningStats'

const sameRelay = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\/+$/, '') === b.trim().toLowerCase().replace(/\/+$/, '')
/** A person may be reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000
/** How often time in TERRAIN is added up while it runs. */
export const TICK_MS = 30_000
/** How often it looks whether you stand in a surveyed or developed chunk: a crossing is placed to within this. */
export const SAMPLE_MS = 1000

const visible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden'

/**
 * Who time in TERRAIN counts for now: the identity on screen while TERRAIN is
 * on, the tab is on screen and you stand in a chunk surveyed or developed for
 * you; '' otherwise. The field loaded must be the one on screen (its identity
 * and plane): just after a switch the old field still answers for a moment,
 * and its chunks never count for the new identity.
 */
export function terrainTimeOwner(): string {
  if (!useTerrain.getState().active || !visible()) return ''
  const cs = useCyberspace.getState()
  const me = cs.identity.pubkey
  const s = terrainSession
  if (!me || !s || s.owner !== me || s.plane !== cs.plane) return ''
  return hereSurveyedBy(s) ? me : ''
}

let started = false

export function startMiningStats(): void {
  if (started) return
  started = true
  const deps: Partial<MiningDeps> = {
    self: () => useCyberspace.getState().identity.pubkey,
    // Held on a preview that ever held the swarm grant (lib/swarm/swarmGrant.ts swarmHeld): LIVE switches, nothing publishes.
    live: () => useCyberspace.getState().live && !swarmHeld(),
    tutorial: (me) => tutorialRunFor(me),
    crypto: () => {
      const c = useCyberspace.getState().selfCrypto()
      return { nip44Encrypt: c.nip44Encrypt, nip44Decrypt: c.nip44Decrypt }
    },
    fetch: async (filter) => { const r = await queryChecked(filter); return { events: r.events, trouble: !!r.trouble } },
    sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
    // Saved means the canonical relay took it, as for the hidden list.
    publish: async (event) => {
      const res = await publishMany(relaySet(), event)
      if (res.ok && res.accepted && !res.accepted.some((u) => sameRelay(u, CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
      return res
    },
  }
  setMiningDeps(deps)

  // Time in TERRAIN, on screen, in a surveyed or developed chunk.
  const { tick, sample } = terrainClock({ now: () => Date.now(), counting: terrainTimeOwner, add: addTerrainTime })
  setInterval(tick, TICK_MS)
  // The look for a crossing runs only while TERRAIN is open.
  let sampling: ReturnType<typeof setInterval> | undefined
  const sampleWhile = (on: boolean): void => {
    if (on && sampling === undefined) sampling = setInterval(sample, SAMPLE_MS)
    else if (!on && sampling !== undefined) { clearInterval(sampling); sampling = undefined }
  }
  sampleWhile(useTerrain.getState().active)
  useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) { tick(); sampleWhile(t.active) } })

  // The preview's look for swarm leftovers held publishing until done (lib/swarm/swarmGrant.ts): LIVE goes on from there.
  whenSwarmScanned(() => { if (useCyberspace.getState().live) schedule() })
  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) { tick(); identityChanged() }
    // LIVE again: what LOCAL held back.
    else if (s.live && !prev.live) schedule()
  })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      tick()
      if (document.visibilityState === 'hidden') nudgeMining('hide')
    })
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { tick(); nudgeMining('hide') })
  // Anything left from the last visit.
  schedule()
}
