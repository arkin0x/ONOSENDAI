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
 * In progress, and left alone: spectating, history, a ride or boarding, a plain look (GO TO IT, a tapped deployment:
 * its RETURN ends it), a move being planned, proved or sent (HOSAKA's too), a deploy lined up or hiding, a portal
 * entering, a game, the workshop, and Cyberspace TV, tuning or on: TV started from MAIN leaves the old HOP standing at
 * your head until its first shot, and from VIEW a VIEW opened under TV would end it (store/useTv.ts, "any other view
 * taking over ends TV"); TV off, the watcher looks again and opens MAIN (a VIEW TV put back is VIEW already). The
 * /demo tour, which sets its own scenes (VIEW at your avatar, plain looks at its places, MAIN on its walk step:
 * store/useDemo.ts applyScene); once it ends, the watcher opens MAIN. The teaching list (the newcomer view, the tour)
 * keeps HOP as a mode.
 *
 * Start-up: it waits for the identity's saved chain and the relays' check of its head (at most HEAD_WAIT_MS, then it
 * goes on anyway), so MAIN starts at your avatar's real place; a route that names its own screen (/tutorial, /demo,
 * /tv, /workshop, a /C/ link, ?mode=view or ?mode=region) has opened it by then, and HOP is never what it opened.
 * Armed by App (watchMainOrView); a test that wants it arms it.
 */

import { savedChainLoaded, samePosition, useCyberspace, VIEW_FOCUS_LABEL } from './useCyberspace'
import { buildHeld, currentPadMode, enterTerrainMode } from './padMode'
import { customModesApply } from './modeOrder'
import { arrivalModePending } from './arrivalMode'
import { useTutorial } from './useTutorial'
import { useDemo } from './useDemo'
import { setTvMainHooks, useTv } from './useTv'
import { resetHopHold } from './hopHold'
import { useNewcomer } from '../newcomer/useNewcomer'
import { headSettled } from './startMode'
import { viewOrMain } from './viewToggle'
import { useBuilder } from './useBuilder'
import { useShards } from './useShards'
import { useTerrain } from './useTerrain'
import { useScan } from './useScan'
import { useHyperspace } from './useHyperspace'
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

/** After MAIN would not open (the field not ready, a refusal), the next try waits this long, ms. */
export const RETRY_MS = 1000

/** Something under way that the old HOP's state belongs to: the watcher leaves it alone. */
export function hopInProgress(): boolean {
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || cs.exploreIndex !== null || cs.transit !== null || cs.walking) return true
  // A plain look (GO TO IT, a tapped deployment, a hyperspace stop's look): RETURN ends it, and then it is HOP.
  if (cs.focus !== null || useHyperspace.getState().viewOwned) return true
  if (cs.plan !== null || cs.proof.status === 'computing' || cs.cloud.status !== 'idle' || moveUnderWay(cs)) return true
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

/** The identity's saved chain in, and the relays' check of its head answered (or HEAD_WAIT_MS gone by). */
async function chainAndHeadIn(pubkey: string): Promise<void> {
  try { await savedChainLoaded() } catch { /* go on where the app knows */ }
  await headSettled(pubkey)
}

/**
 * Watch for the old HOP standing empty past the tour, and send it to MAIN or VIEW (see the head). Returns what stops
 * the watching (App's effect).
 */
export function watchMainOrView(ready: (pubkey: string) => Promise<unknown> = chainAndHeadIn): () => void {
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
    // The address's mode still to come: look again in a while, as it applies or is dropped with no change seen here.
    if (arrivalModePending() && currentPadMode() === 'hop') { later(RETRY_MS); return }
    const walk = strandedInWalk()
    if (!walk && !strandedInHop()) return
    const now = Date.now()
    if (now < waitUntil) { later(waitUntil - now); return }
    if (walk) enterTerrainMode()
    else viewOrMain()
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
      if (s.identity.pubkey !== prev.identity.pubkey) { readyFor = null; waitUntil = 0 }
      // The cursor alone moving in HOP is a press under way (a key, a tap), not an end: only the state's own changes.
      if (s.focus !== prev.focus || s.walking !== prev.walking || s.spectate !== prev.spectate || s.exploreIndex !== prev.exploreIndex
        || s.transit !== prev.transit || s.plan !== prev.plan || s.proof.status !== prev.proof.status || s.cloud.status !== prev.cloud.status
        || s.identity.pubkey !== prev.identity.pubkey || !samePosition(s.position, prev.position)) schedule()
    }),
    useBuilder.subscribe((b, prev) => { if (b.active !== prev.active) schedule() }),
    useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) schedule() }),
    useScan.subscribe((s, prev) => { if (s.active !== prev.active) schedule() }),
    useShards.subscribe((s, prev) => { if (s.pending !== prev.pending || s.deployStatus !== prev.deployStatus) schedule() }),
    useHyperspace.subscribe((s, prev) => { if (s.viewOwned !== prev.viewOwned) schedule() }),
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
  schedule()
  return () => {
    stopped = true
    if (retry) clearTimeout(retry)
    for (const off of offs) off()
  }
}
