/**
 * mainOrView.ts - past the tour there is no HOP to be left in (owner, 2026-12-03: "There is only MAIN and VIEW and every
 * mode folds into these").
 *
 * Many flows still end where the old HOP mode stood, an empty in-between state with a COMMIT nobody can see:
 * NAVIGATE on a saved chunk, a portal's ride landing, a respawn or WALK ending under MAIN, an identity switch, a load
 * on any address but the bare one, a head check out longer than HEAD_WAIT_MS, a touch before the chain is in, RETURN
 * from a plain look. One watcher closes all of them: whenever the pad is in HOP and nothing is in progress, it goes on
 * to MAIN, or to VIEW on the cursor when the flow left the cursor off your avatar (a goal or NAVIGATE lined up, a
 * hyperspace stop, RETURN with a goal's last mile set), so HOP HERE is ready there (viewToggle viewOrMain). WALK left
 * standing as a mode of its own goes to MAIN, which walks (strandedInWalk).
 *
 * In progress, and left alone: spectating, history under a look (your own history alone is MAIN's, and comes back to
 * the latest), a ride or boarding, a plain look (GO TO IT, a tapped deployment:
 * its RETURN ends it), a move being planned, proved or sent (HOSAKA's too), a deploy lined up or hiding, a portal
 * entering, a game, the workshop, and Cyberspace TV, tuning or on: TV started from MAIN leaves the old HOP standing at
 * your head until its first shot, and from VIEW a VIEW opened under TV would end it (store/useTv.ts, "any other view
 * taking over ends TV"); TV off, the watcher looks again and opens MAIN (a VIEW TV put back is VIEW already). The
 * /demo tour, which sets its own scenes (VIEW at your avatar, plain looks at its places, MAIN on its walk step:
 * store/useDemo.ts applyScene); once it ends, the watcher opens MAIN. The teaching list (the newcomer view, the tour)
 * keeps HOP as a mode.
 *
 * Start-up: it waits for the identity's saved chain on this device, and no longer for the relays' check of its head
 * (owner, 2026-12-05: "refresh > menu > close menu > old ui and then it zooms into first person and gets MAIN ui").
 * That check could take up to HEAD_WAIT_MS, 15 s, and all that time the old HOP pad stood on screen. MAIN opens at the
 * saved head now, and a newer head the relays bring later moves MAIN's eye to it, as another device's move always
 * does (store/useWalk.ts). A route that names its own screen (/tutorial, /demo, /tv, /workshop, a /C/ link, ?mode=view
 * or ?mode=region) has opened it by then, and HOP is never what it opened.
 *
 * The old pad never shows past the tour: while the pad is in HOP (or WALK) with MAIN or VIEW about to open, the pad
 * is not drawn (oldPadHeld, App). That covers the first frames of a load, an identity switch, and MAIN closing into
 * HOP until the watcher opens it again. Only a try that was refused (MAIN would not open) gives the old pad back, so
 * a player is never left with no controls.
 * Armed by App (watchMainOrView); a test that wants it arms it.
 */

import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { savedChainLoaded, samePosition, useCyberspace, VIEW_FOCUS_LABEL, shownProof, shownPlan } from './useCyberspace'
import { buildHeld, currentPadMode, enterTerrainMode } from './padMode'
import { customModesApply } from './modeOrder'
import { arrivalModePending } from './arrivalMode'
import { useTutorial } from './useTutorial'
import { useDemo } from './useDemo'
import { setTvMainHooks, useTv } from './useTv'
import { resetHopHold } from './hopHold'
import { useNewcomer } from '../newcomer/useNewcomer'
import { viewOrMain } from './viewToggle'
import { useBuilder } from './useBuilder'
import { useShards } from './useShards'
import { lookingBack, useTerrain } from './useTerrain'
import { useScan } from './useScan'
import { useHyperspace } from './useHyperspace'
import { rideUnderWay, useRideRun } from './rideRun'
import { rideScreenOn } from './rideScreen'
import { usePortals } from './usePortals'
import { useGame } from './useGame'
import { useWorkshop } from './useWorkshop'
import { useWalk } from './useWalk'
import { useTryEye } from './tryEye'
import { moveUnderWay } from '../lib/buildCursor'

// What Cyberspace TV asks of MAIN (store/useTv.ts tvBlocked and start): TV starts from MAIN past the tour, ending it
// quietly, and this watcher opens MAIN again once TV is off (hopInProgress keeps it quiet meanwhile).
setTvMainHooks({
  inMain: () => useTerrain.getState().active && customModesApply(),
  leaveMain: () => {
    void useTerrain.getState().exit()
    return !useTerrain.getState().active && !useCyberspace.getState().walking
  },
  portalEntering: () => usePortals.getState().entering,
  releaseHopHold: resetHopHold,
})

/**
 * Whether the watcher's last try left the pad where it was (MAIN refused, the field not in): the old pad shows then,
 * as the way on. Cleared once MAIN or VIEW is open, or nothing is stranded, or the identity changes.
 */
export const useMainOrViewTry = create<{ refused: boolean }>(() => ({ refused: false }))

/** Set useMainOrViewTry's `refused`, telling its listeners only on a change. */
function setRefused(refused: boolean): void {
  if (useMainOrViewTry.getState().refused !== refused) useMainOrViewTry.setState({ refused })
}

/** After MAIN would not open (the field not ready, a refusal), the next try waits this long, ms. */
export const RETRY_MS = 1000

/** Something under way that the old HOP's state belongs to: the watcher leaves it alone. */
export function hopInProgress(): boolean {
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || cs.transit !== null || cs.walking) return true
  // History under a look is the look's (its RETURN ends both). Your own history with nothing else on screen is MAIN's
  // alone (store/mainHistory.ts), never the old HOP's: MAIN shut under it (TV started there, a look ended over it) left
  // no mode bar and no way back but a reload (owner, 2026-12-14). It goes back to the latest and MAIN (viewOrMain).
  if (cs.exploreIndex !== null && !lookingBack(cs)) return true
  // A plain look (GO TO IT, a tapped deployment, a hyperspace stop's look): RETURN ends it, and then it is HOP.
  if (cs.focus !== null || useHyperspace.getState().viewOwned) return true
  // A HOSAKA flow that failed is over: its words stay in its panel, and the player goes on to MAIN (a failed ride once
  // left the old HOP standing for good, its CONTROLS chip the only way on).
  if (shownPlan(cs) !== null || shownProof(cs).status === 'computing' || (cs.cloud.status !== 'idle' && cs.cloud.status !== 'error') || moveUnderWay(cs)) return true
  // A ride proved here, chained from a stop too (no boarding then): the ride screen's until it lands (store/rideScreen.ts).
  // And a BOARD from a look, brought home and not answered yet: GO never opens for the moment between.
  if (rideUnderWay(cs) || useRideRun.getState().boarding) return true
  const sh = useShards.getState()
  if (sh.pending !== null || sh.deployStatus === 'working') return true
  if (usePortals.getState().entering) return true
  if (useGame.getState().session !== null || useWorkshop.getState().open) return true
  // Cyberspace TV has the screen, tuning included: MAIN or VIEW opened under it would end it.
  if (useTv.getState().on) return true
  // The /demo tour sets its own scenes, each in VIEW, MAIN or a plain look (store/useDemo.ts applyScene).
  if (useDemo.getState().active) return true
  // The address asked for VIEW (?mode=view or ?mode=region): it wins, applied once the chain is in (store/arrivalMode.ts).
  if (arrivalModePending()) return true
  return false
}

/** Whether the watcher would move the pad now: past the tour, in HOP, with nothing in progress. */
export function strandedInHop(): boolean {
  return customModesApply() && currentPadMode() === 'hop' && !hopInProgress()
}

/**
 * WALK standing as a mode of its own past the tour (a portal's ride re-entering WALK, TERRAIN closing with the walk kept,
 * anything the teaching list's WALK left behind): MAIN walks, so MAIN, the walk going on under it (padMode
 * enterTerrainMode keeps steps waiting on proofs). Left alone: SET EYE's TRY WALK (the workshop's preview, which ends
 * back in the workshop: store/tryEye.ts), a ride on a moving object, a game or the workshop.
 */
export function strandedInWalk(): boolean {
  if (!customModesApply() || currentPadMode() !== 'walk') return false
  if (useTryEye.getState().shard !== null || useWalk.getState().riding || useTv.getState().on) return false
  // A deploy lined up (or being sent) is PLACE's or CANCEL's to settle: MAIN would only refuse it, every second.
  const sh = useShards.getState()
  if (sh.pending !== null || sh.deployStatus === 'working') return false
  return useGame.getState().session === null && !useWorkshop.getState().open
}

/**
 * The player just moved past the tour (the tour finished or skipped, the newcomer view left, Settings' "Show everything"): a BUILD started on the teaching list is a mode, decided when it began (useBuilder `quiet`), and
 * there is no BUILD mode past the tour. With nothing lined up it ends, the cursor kept, and the watcher then opens VIEW
 * on it (or MAIN on your avatar). With something lined up it goes on as a placing session, VIEW to the player, so the
 * deploy is kept for PLACE or CANCEL (store/placeSession.ts).
 */
export function endTeachingBuild(): void {
  const b = useBuilder.getState()
  if (!b.active || b.quiet) return
  if (!buildHeld()) { b.exit({ keepCursor: true }); if (!useBuilder.getState().active) return }
  useBuilder.setState({ quiet: true })
  const cs = useCyberspace.getState()
  if (!cs.viewing() && cs.spectate === null) cs.viewAt({ ...cs.cursor }, cs.plane, VIEW_FOCUS_LABEL)
}

/**
 * Past the tour with the old pad about to give way (see the head): HOP or WALK standing with MAIN or VIEW next, or HOP
 * held for the address's VIEW (?mode=view or ?mode=region). The pad is not drawn then (App). False once a try was
 * refused, so the old pad comes back as the way on rather than no controls at all.
 */
export function oldPadHeld(): boolean {
  if (useMainOrViewTry.getState().refused) return false
  if (strandedInHop() || strandedInWalk()) return true
  return customModesApply() && currentPadMode() === 'hop' && arrivalModePending()
}

/** Every store oldPadHeld reads: any change looks again. */
const PAD_STORES = [useCyberspace, useRideRun, useBuilder, useTerrain, useScan, useShards, useHyperspace, usePortals, useWalk, useTryEye,
  useGame, useWorkshop, useTutorial, useNewcomer, useDemo, useTv, useMainOrViewTry] as const

/** Listen to every PAD_STORES store; returns what stops it (useSyncExternalStore). */
function subscribePadStores(onChange: () => void): () => void {
  const offs = PAD_STORES.map((store) => (store as { subscribe: (l: () => void) => () => void }).subscribe(onChange))
  return () => { for (const off of offs) off() }
}

/** oldPadHeld, for React: App leaves the pad out while it holds. */
export function useOldPadHeld(): boolean {
  return useSyncExternalStore(subscribePadStores, oldPadHeld, oldPadHeld)
}

/** The identity's saved chain on this device in (see the head: the relays' check of its head is not waited for). */
async function chainIn(): Promise<void> {
  try { await savedChainLoaded() } catch { /* go on where the app knows */ }
}

/**
 * Watch for the old HOP standing empty past the tour, and send it to MAIN or VIEW (see the head). Returns what stops
 * the watching (App's effect).
 */
export function watchMainOrView(ready: (pubkey: string) => Promise<unknown> = chainIn): () => void {
  let stopped = false
  let scheduled = false
  let waitUntil = 0
  let retry: ReturnType<typeof setTimeout> | null = null
  // The identity whose chain and head are in: until then nothing moves (start-up, a switch).
  let readyFor: string | null = null
  let waitingFor: string | null = null

  // Whether the player was past the tour at the last look: moving past it ends a teaching BUILD (endTeachingBuild).
  let wasPast = customModesApply()

  const check = (): void => {
    scheduled = false
    if (stopped) return
    const past = customModesApply()
    if (past && !wasPast) { endTeachingBuild(); waitUntil = 0 }
    wasPast = past
    const pubkey = useCyberspace.getState().identity.pubkey
    if (!pubkey) return
    if (readyFor !== pubkey) { awaitReady(pubkey); return }
    // A ride chained from a stop leaves you at your head, with no boarding to end the walk: GO ends here as a BOARD ends
    // it, or its controls would stand live over a ride that nothing may move (store/rideScreen.ts, hud/RideDock.tsx).
    if (rideScreenOn()) {
      if (useTerrain.getState().active) void useTerrain.getState().exit()
      else if (useCyberspace.getState().walking) useWalk.getState().exit({ land: true })
    }
    // The address's mode still to come: look again in a while, as it applies or is dropped with no change seen here.
    if (arrivalModePending() && currentPadMode() === 'hop') { later(RETRY_MS); return }
    const walk = strandedInWalk()
    if (!walk && !strandedInHop()) { setRefused(false); return }
    const now = Date.now()
    if (now < waitUntil) { later(waitUntil - now); return }
    if (walk) enterTerrainMode()
    // The app's doing, not a press: nobody is moved before their first one (useWalk enter `noFall`).
    else viewOrMain({ noFall: true })
    // Refused: the old pad shows as the way on until a try opens MAIN or VIEW (oldPadHeld).
    setRefused(currentPadMode() === 'hop' || currentPadMode() === 'walk')
    // MAIN would not open (the field not in yet, a refusal): try again in a while, not on every change. Opened, the next
    // move waits as long too, so a MAIN that keeps closing at once is never a loop.
    waitUntil = now + RETRY_MS
    if (currentPadMode() === 'hop' || currentPadMode() === 'walk') later(RETRY_MS)
  }

  const schedule = (): void => {
    if (scheduled || stopped) return
    scheduled = true
    // After the change that set it off and whatever it starts in the same turn (a flow passing through HOP).
    queueMicrotask(check)
  }

  const later = (ms: number): void => {
    if (retry) return
    retry = setTimeout(() => { retry = null; schedule() }, ms)
  }

  const awaitReady = (pubkey: string): void => {
    if (waitingFor === pubkey) return
    waitingFor = pubkey
    void (async () => {
      try { await ready(pubkey) } catch { /* go on where the app knows */ }
      if (stopped || useCyberspace.getState().identity.pubkey !== pubkey) { if (waitingFor === pubkey) waitingFor = null; return }
      readyFor = pubkey
      waitingFor = null
      schedule()
    })()
  }

  const offs = [
    useCyberspace.subscribe((s, prev) => {
      if (s.identity.pubkey !== prev.identity.pubkey) { readyFor = null; waitUntil = 0; setRefused(false) }
      // The cursor alone moving in HOP is a press under way (a key, a tap), not an end: only the state's own changes.
      if (s.focus !== prev.focus || s.walking !== prev.walking || s.spectate !== prev.spectate || s.exploreIndex !== prev.exploreIndex
        || s.transit !== prev.transit || s.plan !== prev.plan || s.proof.status !== prev.proof.status || s.quietProof !== prev.quietProof || s.quietPlan !== prev.quietPlan || s.cloud.status !== prev.cloud.status
        || s.identity.pubkey !== prev.identity.pubkey || !samePosition(s.position, prev.position)) schedule()
    }),
    useBuilder.subscribe((b, prev) => { if (b.active !== prev.active) schedule() }),
    useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) schedule() }),
    useScan.subscribe((s, prev) => { if (s.active !== prev.active) schedule() }),
    useShards.subscribe((s, prev) => { if (s.pending !== prev.pending || s.deployStatus !== prev.deployStatus) schedule() }),
    useHyperspace.subscribe((s, prev) => { if (s.viewOwned !== prev.viewOwned) schedule() }),
    // A ride proved here starting or ending (its look ends with it: hud/HyperspacePanel.tsx startRide).
    useRideRun.subscribe((s, prev) => { if ((s.progress === null) !== (prev.progress === null) || s.hosaka !== prev.hosaka || s.boarding !== prev.boarding) schedule() }),
    usePortals.subscribe((s, prev) => { if (s.entering !== prev.entering) schedule() }),
    useWalk.subscribe((s, prev) => { if (s.riding !== prev.riding) schedule() }),
    useTryEye.subscribe((s, prev) => { if (s.shard !== prev.shard) schedule() }),
    useGame.subscribe((s, prev) => { if (s.session !== prev.session) schedule() }),
    useWorkshop.subscribe((s, prev) => { if (s.open !== prev.open) schedule() }),
    // What decides "past the tour" (modeOrder customModesApply): the tour ending or skipped on any step, the newcomer
    // view left (Settings' "Show everything"). The pad may be in HOP, BUILD or WALK then.
    useTutorial.subscribe((s, prev) => { if (s.active !== prev.active) schedule() }),
    useNewcomer.subscribe((s, prev) => { if (s.record !== prev.record) schedule() }),
    // /demo ending (hopInProgress): back to MAIN from the old HOP its EXIT leaves at your head.
    useDemo.subscribe((s, prev) => { if (s.active !== prev.active) schedule() }),
    // TV ending (hopInProgress): back to MAIN from the old HOP TV leaves at your head.
    useTv.subscribe((s, prev) => { if (s.on !== prev.on) schedule() }),
  ]
  setRefused(false)
  schedule()
  return () => {
    stopped = true
    if (retry) clearTimeout(retry)
    for (const off of offs) off()
  }
}
