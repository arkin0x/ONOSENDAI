/**
 * HopHoldPanel.tsx - the hop panel of HOP HERE (store/hopHold.ts; PROPOSAL-v2.md
 * 2.1): while the hold runs, DISTANCE, COST and TIME for a hop to the
 * cursor, the bar filling, and the XOR of your avatar and the cursor (the
 * XOR BITS readout, the one moment it explains something: PROPOSAL-v2.1
 * "VIEW in the same slots").
 *
 * A route with a HOSAKA step anywhere on it draws HOSAKA's bar: gold with a
 * hatch (so it differs by more than colour), the HOSAKA mark, HOP HERE WITH
 * HOSAKA, how many steps are HOSAKA's and COST paid. Its price is not known
 * until ESTIMATE, so the panel guesses none; the line under the bar says a
 * full bar opens HOSAKA and nothing is paid yet. A hop that cannot go shows
 * its reason and no bar. HOP COMMITTED for a moment once the bar is full, or, when the commit then says no (a chain
 * to choose first, a game holding the avatar, a head check), its reason in the same place.
 */

import { CloudUpload, Crosshair } from 'lucide-react'
import { estimateHopCost } from 'cyberspace-core'
import { useMemo } from 'react'
import { useCalibration } from '../lib/calibration'
import { cloudHopsSold } from '../lib/hosaka'
import { offloadFrom } from '../lib/crossover'
import { buildMovePlan, type PlanStep } from '../lib/movePlan'
import { etaLabel, gibsonsBetween, portalEta } from '../lib/portal'
import { xorReadout } from '../lib/bits'
import { hopPlane, MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { HOP_HOLD_MS, HOP_REFUSAL_WORDS, useHopHold } from '../store/hopHold'
import { useFingerInput } from '../hooks/useFingerInput'
import { MAIN_VIEW_MODES, useEffectiveModes } from '../store/modeOrder'
import type { Plane } from 'cyberspace-core'
import { useProviderMark } from './useProviderMark'

/** Gibsons in plain words: 1 234 567, or a power of two past a billion. */
export function distanceWords(g: bigint): string {
  if (g < 1_000_000_000n) return `${g.toLocaleString('en-US')} G`
  return `2^${g.toString(2).length - 1} G`
}

/** How many of a route's steps are HOSAKA's, for the paid bar's stats. */
export function hosakaSteps(steps: readonly PlanStep[] | null): { cloud: number; all: number } | null {
  if (!steps) return null
  return { cloud: steps.filter((s) => s.source === 'cloud' || s.source === 'infeasible').length, all: steps.length }
}

export function HopHoldPanel(): JSX.Element | null {
  const phase = useHopHold((h) => h.phase)
  const route = useHopHold((h) => h.route)
  const refusal = useHopHold((h) => h.refusal)
  const message = useHopHold((h) => h.message)
  const startedAt = useHopHold((h) => h.startedAt)
  const via = useHopHold((h) => h.via)
  // Shift+Space commits at once past the tour (Shift+Enter on the teaching list; owner, 2026-12-15: "hold SPACE to HOP in
  // VIEW mode"; store/hopHold.ts commitHopHoldNow): said only to a keyboard, a hold begun with the key or the button
  // pressed on a device with no finger input. A phone's hold is a finger on HOP HERE, with no key to press.
  const finger = useFingerInput()
  const commitKey = useEffectiveModes() === MAIN_VIEW_MODES ? 'SPACE' : 'ENTER'
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  // The plane the hop lands in: in a VIEW of the other plane, that one (hopPlane), whose K prices the hop.
  const plane = useCyberspace(hopPlane)
  // A hop into the other plane says so on the title's row (the cursor may stand on your avatar: a plane switch).
  const crossing = useCyberspace((s) => hopPlane(s) !== s.headPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const axes = useCyberspace((s) => s.axes())
  const limits = useCyberspace((s) => s.cloud.limits)
  const hopCeil = useCalibration((s) => s.hopHeight)
  const sidestepCeil = useCalibration((s) => s.sidestepHeight)
  const cantorMsByHeight = useCalibration((s) => s.cantorMsByHeight)
  const provider = useCyberspace((s) => s.cloud.provider)
  const mark = useProviderMark()
  const ceiling = Math.min(MAX_COMPUTE_HEIGHT, hopCeil)

  const facts = useMemo(() => {
    if (phase !== 'holding' && phase !== 'done') return null
    const hop = estimateHopCost(position.x, position.y, position.z, cursor.x, cursor.y, cursor.z, plane as Plane, ceiling)
    const eta = portalEta(position, cursor, plane as Plane, ceiling, cantorMsByHeight)
    let steps: PlanStep[] | null = null
    if (hop.exceedsLimit) {
      try {
        const from = offloadFrom(useCyberspace.getState().cloudPrefs.profile, { hopCeiling: ceiling, sidestepCeiling: sidestepCeil, cloudHop: cloudHopsSold(limits), provider: provider ?? null, signerKind: useCyberspace.getState().signerKind, cantorMsByHeight, sha256PerSec: useCalibration.getState().sha256PerSec })
        steps = buildMovePlan(position, cursor, { hop: ceiling, sidestep: sidestepCeil, cloudHop: cloudHopsSold(limits), cloudSidestep: limits?.max_sidestep_height ?? 0, offloadFrom: from }, 2_000)
      } catch { steps = null }
    }
    return { hop, eta, steps, distance: gibsonsBetween(position, cursor) }
    // Worked out once per press: the route the hold started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, startedAt])

  if (phase === null) return null
  const paid = route === 'paid'

  if (phase === 'refused') {
    return (
      <div className="hophold hophold--refused hudplate chamfered" role="status">
        <p className="hophold__title"><Crosshair size={14} strokeWidth={2.25} aria-hidden />HOP HERE</p>
        <p className="hophold__why">{refusal ? HOP_REFUSAL_WORDS[refusal] : message ?? ''}</p>
      </div>
    )
  }

  const height = facts ? Math.max(facts.hop.lcaX, facts.hop.lcaY, facts.hop.lcaZ) : 0
  const cloud = paid ? hosakaSteps(facts?.steps ?? null) : null
  const time = facts?.eta.oneHop ? etaLabel(facts.eta.seconds) : facts?.steps ? `${facts.steps.length} STEPS` : null
  const columns = xorReadout(position, cursor, axes, scaleExp)
  const done = phase === 'done'

  return (
    <div className={`hophold hudplate chamfered${paid ? ' hophold--paid' : ''}${done ? ' is-done' : ''}`} role="status" aria-live="polite">
      <p className="hophold__title">
        {paid
          ? <img className="hophold__mark" src={mark.src} alt="" width={308} height={334} decoding="async" />
          : <Crosshair size={14} strokeWidth={2.25} aria-hidden />}
        {/* A paid bar never shows done: the HOSAKA card takes its place at once (store/hopHold.ts fillHopHold). */}
        {done ? 'HOP COMMITTED' : paid ? `HOP HERE WITH ${mark.name.toUpperCase()}` : 'HOP HERE'}
        {/* Into the other plane, free or paid, held and done alike: on the title's own row, right, so nothing moves. */}
        {crossing && <span className="hophold__into">{`INTO ${plane === 0 ? 'DATASPACE' : 'IDEASPACE'}`}</span>}
      </p>
      <dl className="hophold__stats">
        <div><dt>DISTANCE</dt><dd>{facts ? distanceWords(facts.distance) : ''}</dd></div>
        <div><dt>COST</dt><dd>{paid ? (cloud ? `PAID · ${cloud.cloud} OF ${cloud.all} STEPS` : 'PAID') : `2^${height}`}</dd></div>
        <div><dt>TIME</dt><dd>{paid ? 'AFTER ESTIMATE' : time ?? 'UNKNOWN'}</dd></div>
      </dl>
      <div className="hophold__bar" aria-hidden="true">
        {/* Keyed by the press, so each hold fills from empty; the fill's length is the hold's (styles.css). */}
        {/* Slow at first: a quadratic ease-in over the hold (store/hopHold.ts hopHoldProgress; the curve is HOP_HOLD_EASE, in styles.css). */}
        <span key={startedAt} className="hophold__fill" style={{ animationDuration: `${HOP_HOLD_MS}ms` }} />
      </div>
      <p className="hophold__line">
        {done ? 'PROVING' : paid ? <><CloudUpload size={12} strokeWidth={2.25} aria-hidden />{`A FULL BAR OPENS ${mark.name.toUpperCase()} · NOTHING IS PAID YET`}</> : 'LET GO TO CANCEL'}
      </p>
      {/* XOR BITS while held: the XOR of your avatar and the cursor per axis; its highest set bit is the wall, h. */}
      <div className="hophold__xor" aria-label="XOR bits">
        {columns.map((c) => (
          <span key={c.axis} className="hophold__axis">
            <span className="hophold__axis-key">{`${c.axis.toUpperCase()} h=${c.height}`}</span>
            <span className="hophold__axis-bits"><span className="bits__matched">{c.matched}</span><span className="bits__wall">{c.wall}</span>{c.rest}</span>
          </span>
        ))}
      </div>
      {/* Small, at the bottom: Shift+Space (Shift+Enter on the tour) takes the bar as full now (keyboard only, see `finger` above). */}
      {!done && (via === 'key' || !finger) && <p className="hophold__enter">SHIFT+{commitKey} COMMITS IMMEDIATELY</p>}
    </div>
  )
}
