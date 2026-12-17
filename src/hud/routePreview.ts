/**
 * routePreview.ts - the route the cursor lines up, as data the HUD can show
 * live: the Movement proof panel and the route overlay above the controls
 * read the same preview, so the two never disagree.
 *
 * The steps are built once per cursor position (buildMovePlan, capped) and
 * the summary is read off them, so a cursor held on a key costs one walk of
 * at most PREVIEW_STEPS_MAX steps per move; a walk longer than that is
 * summarised with a "+" and its list shows the first and last few.
 */

import { useEffect, useMemo, useState } from 'react'
import { estimateHopCost } from 'cyberspace-core'
import { useCalibration } from '../lib/calibration'
import { offloadFrom } from '../lib/crossover'
import { cloudHopsSold } from '../lib/hosaka'
import { buildMovePlan, planSummary, type Ceilings, type PlanStep, type PlanSummary } from '../lib/movePlan'
import { hopPlane, MAX_COMPUTE_HEIGHT, samePosition, useCyberspace } from '../store/useCyberspace'
import { useRoutePlan } from '../store/routePlan'

/** The preview lists this many steps at most; beyond it, the first and last few with a gap. */
export const PREVIEW_STEPS_MAX = 2_000
/**
 * In VIEW (ROUTE on) the walk is planned this far at most, and only once the cursor has been still for
 * VIEW_SETTLE_MS: a far cursor (2^36 away) cost 14 to 60 ms per walk at 2,000 steps, and a held arrow key repeats
 * every 33 ms, so the pad crawled (review of #1212). At 300 steps a walk is 3 to 13 ms, and a held key plans nothing
 * until it lets go.
 */
export const VIEW_STEPS_MAX = 300
export const VIEW_SETTLE_MS = 120
const PREVIEW_HEAD = 6
const PREVIEW_TAIL = 3

export interface RoutePreview {
  hop: ReturnType<typeof estimateHopCost>
  /** Null when one hop reaches the cursor: nothing to list. */
  route: PlanSummary | null
  steps: PlanStep[] | null
  /** Some step of the way is HOSAKA's. */
  needsCloud: boolean
  /**
   * In VIEW: the cursor has moved on since this route was planned (it waits for the cursor to be still,
   * VIEW_SETTLE_MS), so the route is the last still spot's, not the cursor's. Shown dim, never as current.
   */
  moving: boolean
}

function summaryOf(steps: PlanStep[]): PlanSummary {
  let hops = 0, sidesteps = 0, tallestWall = 0, cloudSteps = 0
  let infeasibleAt: number | null = null
  steps.forEach((s, i) => {
    if (s.kind === 'hop') hops++
    else { sidesteps++; if (s.maxHeight > tallestWall) tallestWall = s.maxHeight }
    if (s.source === 'cloud') cloudSteps++
    if (s.source === 'infeasible' && infeasibleAt === null) infeasibleAt = i
  })
  return { steps: steps.length, hops, sidesteps, tallestWall, capped: false, cloudSteps, infeasibleAt }
}

/**
 * The route from the avatar to the cursor, with this machine's ceilings and HOSAKA's caps as they stand.
 *
 * `enabled` false plans nothing (null): the route overlay asks it so in WALK, where it is never shown. In WALK at
 * your head (the Movement proof panel), the route is planned only once your avatar and the cursor have both been
 * still for VIEW_SETTLE_MS: while walking, the cursor is the walk's predicted head out ahead of the chain and both
 * move every step, so a route planned for every step was never read, and planning it was most of a walking frame
 * in the Cyber City (owner, 2026-12-16). What is planned for a spot is exactly what was planned before.
 */
export function useRoutePreview(enabled: boolean = true): RoutePreview | null {
  // Only at your head: in a free view the cursor is a thousand hops from the
  // avatar, and planning that route on every press is what made the pad crawl.
  // Or in VIEW with ROUTE on (store/routePlan.ts; owner, 2026-12-07, items 11 and 18): the route HOP HERE would take,
  // from your avatar to VIEW's cursor, worked out only while it is asked for.
  const atHead = useCyberspace((s) => s.atHead())
  const viewing = useCyberspace((s) => s.viewing() && !s.walking)
  const routeOn = useRoutePlan((r) => r.on)
  const home = enabled && (atHead || (viewing && routeOn))
  const livePosition = useCyberspace((s) => s.position)
  const liveCursor = useCyberspace((s) => s.cursor)
  // In VIEW, the cursor once it is still (VIEW_SETTLE_MS); at your head, as it is. Going between the two starts it over
  // from the cursor as it stands, so nothing planned for an earlier spot is shown (review 2 of #1212).
  const viewCursor = useSettled(liveCursor, atHead ? 0 : VIEW_SETTLE_MS, atHead ? 'head' : 'view')
  // In WALK at your head: the avatar and the cursor once both are still (above). Elsewhere as they are.
  const walkHead = useCyberspace((s) => s.walking) && atHead
  const live = useMemo(() => ({ position: livePosition, cursor: liveCursor }), [livePosition, liveCursor])
  const still = useSettled(live, walkHead ? VIEW_SETTLE_MS : 0, walkHead ? 'walk' : 'other')
  const position = walkHead ? still.position : livePosition
  const cursor = walkHead ? still.cursor : viewCursor
  // The live cursor home (a RECALL, a hop landed): nothing to show at once, whatever was planned a moment ago.
  const liveHome = samePosition(livePosition, liveCursor)
  const moving = !samePosition(liveCursor, cursor) || !samePosition(livePosition, position)
  const cap = atHead ? PREVIEW_STEPS_MAX : VIEW_STEPS_MAX
  // The plane the hop lands in: in a VIEW of the other plane that one, as HOP HERE prices it (useCyberspace hopPlane).
  const plane = useCyberspace(hopPlane)
  const limits = useCyberspace((s) => s.cloud.limits)
  const hopCeil = useCalibration((s) => s.hopHeight)
  const sidestepCeil = useCalibration((s) => s.sidestepHeight)
  const ceiling = Math.min(MAX_COMPUTE_HEIGHT, hopCeil)
  const cloudHop = cloudHopsSold(limits)
  const cloudSidestep = limits?.max_sidestep_height ?? 0
  const profile = useCyberspace((st) => st.cloudPrefs.profile)
  const provider = useCyberspace((st) => st.cloud.provider)
  const signerKind = useCyberspace((st) => st.signerKind)
  const cantorMsByHeight = useCalibration((st) => st.cantorMsByHeight)
  const sha256PerSec = useCalibration((st) => st.sha256PerSec)
  const from = offloadFrom(profile, { hopCeiling: ceiling, sidestepCeiling: sidestepCeil, cloudHop, provider: provider ?? null, signerKind, cantorMsByHeight, sha256PerSec })
  const planned = useMemo((): Omit<RoutePreview, 'moving'> | null => {
    if (!home || samePosition(position, cursor)) return null
    const hop = estimateHopCost(position.x, position.y, position.z, cursor.x, cursor.y, cursor.z, plane, ceiling)
    if (!hop.exceedsLimit) return { hop, route: null, steps: null, needsCloud: false }
    // HOSAKA's caps whatever the cloud mode: what a move needs does not
    // depend on a setting, and the button (useOffer) reads it the same way.
    const ceilings: Ceilings = { hop: ceiling, sidestep: sidestepCeil, cloudHop, cloudSidestep, offloadFrom: from }
    let steps: PlanStep[] | null = null
    try { steps = buildMovePlan(position, cursor, ceilings, cap) } catch { steps = null }
    const route = steps ? summaryOf(steps) : planSummary(position, cursor, ceilings, cap)
    return { hop, route, steps, needsCloud: route.cloudSteps > 0 }
  }, [home, position, cursor, plane, ceiling, sidestepCeil, cloudHop, cloudSidestep, from, cap])
  return useMemo(() => (planned === null || liveHome ? null : { ...planned, moving }), [planned, liveHome, moving])
}

/**
 * `value`, once it has stayed the same for `ms` (as it is for 0): what a held key passes through is never planned. A
 * new `reset` (your head to VIEW and back) starts over from `value` as it stands, so a value settled before the switch
 * is never returned after it.
 */
export function useSettled<T>(value: T, ms: number, reset: string = ''): T {
  const [settled, setSettled] = useState({ value, reset })
  // A switch: start over now, in this render (React's state-from-props pattern), not a frame later.
  if (settled.reset !== reset) setSettled({ value, reset })
  useEffect(() => {
    if (ms <= 0) return
    const t = setTimeout(() => setSettled({ value, reset }), ms)
    return () => clearTimeout(t)
  }, [value, ms, reset])
  return ms <= 0 || settled.reset !== reset ? value : settled.value
}

export interface PreviewRow { index: number; kind: string; height: string; state: string; label: string }

export function previewRow(step: PlanStep, index: number): PreviewRow {
  return {
    index,
    kind: `${step.source === 'cloud' ? 'CLOUD ' : ''}${step.kind === 'sidestep' ? 'SIDESTEP' : 'HOP'}`,
    height: `2^${step.maxHeight}`,
    state: step.source === 'cloud' ? 'funding' : step.source === 'infeasible' ? 'failed' : 'next',
    label: step.source === 'cloud' ? 'HOSAKA' : step.source === 'infeasible' ? 'beyond reach' : 'this machine',
  }
}

/**
 * Every step when the route is short. When it is not, the first and last few
 * with the count of the rest between them (a number is a gap), and the step
 * nobody can do always shown, however deep in the walk it sits: the notice
 * names it, so the list must too.
 */
export function previewWindow(steps: PlanStep[], head: number = PREVIEW_HEAD, tail: number = PREVIEW_TAIL): Array<PreviewRow | number> {
  if (steps.length <= head + tail + 1) return steps.map(previewRow)
  const keep = new Set<number>()
  for (let i = 0; i < head; i++) keep.add(i)
  for (let i = steps.length - tail; i < steps.length; i++) keep.add(i)
  const blocked = steps.findIndex((s) => s.source === 'infeasible')
  if (blocked >= 0) keep.add(blocked)
  const out: Array<PreviewRow | number> = []
  let skipped = 0
  steps.forEach((s, i) => {
    if (keep.has(i)) {
      if (skipped) { out.push(skipped); skipped = 0 }
      out.push(previewRow(s, i))
    } else skipped++
  })
  return out
}

export function routeLabel(r: PlanSummary): string {
  const more = r.capped ? '+' : ''
  const hops = `${r.hops}${more} hop${r.hops === 1 ? '' : 's'}`
  const sides = `${r.sidesteps}${more} sidestep${r.sidesteps === 1 ? '' : 's'}`
  return `${hops}, ${sides}`
}
