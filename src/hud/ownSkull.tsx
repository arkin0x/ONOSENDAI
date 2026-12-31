/**
 * ownSkull.tsx - your own chain's skull (the owner's D7 and ruling 2 of 12-25; lib/chainSkulls.ts), kept apart from the
 * skull's card so the broken chain notice (hud/BrokenChain.tsx) can say where others see it without the card's
 * imports: where your chain last held, or for a fork the step both branches share; none for a chain that stands, a
 * tall hop the relay leaves unchecked, or a stop only a later rule makes. VIEW SKULL frames it close enough to read.
 */

import { useEffect } from 'react'
import { Eye } from 'lucide-react'
import type { Plane } from 'cyberspace-core'
import { useChainStop } from '../hooks/useChainStop'
import { useCyberspace } from '../store/useCyberspace'
import { setTutorialZoom } from '../store/useTutorialCam'
import { shortAxis } from '../lib/viewAt'
import { stopIsLaterRule } from '../lib/chainBreak'
import { addSkull, useChainSkulls, type ChainSkull } from '../lib/chainSkulls'
import type { ChainStop } from '../lib/chainStop'
import type { ActionEvent } from '../lib/events'
import type { Position } from '../lib/space'
import type { BreakWhy } from '../lib/neighborChains'

const placeAxes = (p: Position): string[] => [shortAxis(p.x), shortAxis(p.y), shortAxis(p.z)]

/**
 * How far off VIEW SKULL puts the camera, in render cells at 2^0: close enough that the skull stands about 60 px tall
 * on a phone (look review of #1582), eased to as the tutorial's zooms are, and ended the same way, by WALK or the
 * player taking the camera.
 */
export const SKULL_VIEW_DISTANCE = 14

/** Look at a skull: VIEW at its cell at 2^0, the camera eased in to SKULL_VIEW_DISTANCE. */
export function viewSkullAt(skull: Pick<ChainSkull, 'position' | 'plane'>): void {
  useCyberspace.getState().viewAt(skull.position, skull.plane, 'SKULL', 0)
  setTutorialZoom(SKULL_VIEW_DISTANCE)
}

/** Where your own chain's skull stands, from where it stops: null for a chain that stands, or a tall hop the relay leaves unchecked. */
export function ownSkullOf(stop: ChainStop | null | undefined, actions: ActionEvent[], pubkey: string, now: number): ChainSkull | null {
  if (!stop || actions.length === 0 || !pubkey) return null
  // A stop only a later rule makes leaves no skull (coordinator's ruling of 12-25 on #1582).
  if (stopIsLaterRule(stop.source === 'rules' ? { source: 'rules', action: stop.broken.action } : stop)) return null
  const spawn = actions[0]
  let at: Pick<ActionEvent, 'position' | 'plane'>
  let why: BreakWhy
  if (stop.source === 'rules') {
    const fork = stop.broken.action.fork
    if (fork) {
      // Every row of a forked chain is drawn at the spawn: where the shared step claimed to be is its `declared` place.
      const shared = actions.find((a) => a.id === fork.previousId) ?? actions[actions.length - 1]
      at = shared.declared ?? shared
      why = 'fork'
    } else {
      at = stop.broken.lastValid ?? spawn
      why = 'step'
    }
  } else {
    if (stop.stop.kind !== 'broken') return null
    at = stop.stop.lastValid ?? spawn
    why = stop.stop.rule === 'chain-rule' ? 'step' : 'proof'
  }
  return { spawnId: spawn.id, pubkey, position: at.position, plane: at.plane as Plane, at: now, why }
}

/** Your own chain's skull, left once when it stops: the first time it is seen to, so its day runs from then. */
export function useOwnSkull(): ChainSkull | null {
  const stop = useChainStop()
  const pubkey = useCyberspace((s) => s.identity.pubkey)
  const events = useCyberspace((s) => s.events)
  const spawnId = useCyberspace.getState().actions()[0]?.id
  const kept = useChainSkulls((s) => (spawnId ? s.skulls[spawnId] : undefined))
  useEffect(() => {
    const skull = ownSkullOf(stop, useCyberspace.getState().actions(), pubkey, Date.now())
    if (skull) addSkull(skull)
  }, [stop, pubkey, events])
  return kept && kept.pubkey === pubkey ? kept : null
}

/** The one line on your own broken chain's notice: where others see your skull, and a VIEW of it (ruling 2). */
export function OwnSkullLine({ onView }: { onView?: () => void }): JSX.Element | null {
  const skull = useOwnSkull()
  if (!skull) return null
  return (
    <div className="skullline">
      <p className="brokenchain__line">
        {/* Each axis kept whole: a coordinate broken mid-number does not read. */}
        <b>Your skull:</b> others see one at <span className="skullline__axes">{placeAxes(skull.position).map((a, i) => <span key={i}>{a}{i < 2 ? ', ' : ''}</span>)}</span>, where your chain last held. It fades in a day.
      </p>
      <div className="brokenchain__actions">
        <button type="button" className="tag tag--tap skullline__view" onClick={() => { onView?.(); viewSkullAt(skull) }}><Eye size={11} strokeWidth={2.25} aria-hidden />VIEW SKULL</button>
      </div>
    </div>
  )
}

