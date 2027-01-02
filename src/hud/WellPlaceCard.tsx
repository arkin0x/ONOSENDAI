/**
 * WellPlaceCard.tsx - placing a gravity well (DECK-0010 §8.12.3; the owner's rulings of 2026-12-16). PLACE with a Well
 * in hand opens it (lib/gravityWell/wellItem.ts; store/useGravityWells.ts beginWellPlacing): it aims at a cell near you
 * and stands over the hotbar, as a deploy card does. PLACE with Singularity cores in hand sets a core down as a block
 * (owner, 2026-12-30). Two rows and PLACE:
 *
 * | Row | Choices |
 * |---|---|
 * | CORES | from a Well, its own size alone, lit (the Well is taken); else the steps your held cores reach (1, 2, 4, 8, 16, 32), the largest lit first, the rest kept |
 * | STRENGTH | 1X first, then 0.5X and 2X |
 *
 * The well's ghost stands at the aimed cell while the card is open (scene/GravityWells.tsx). The shared close mark
 * and Esc shut it; nothing is placed until PLACE. No instruction text.
 *
 * Only a fresh press works its buttons (hooks/usePressGuard.ts useFreshPress; owner, 2026-12-19: "when you let go of
 * place, you end up hitting the gravity well modal confirmation button"): the card opens while the finger is still on
 * the tools' PLACE, and that finger's lift is never a choice or a PLACE here. On a phone the card stands clear over
 * the tools' PLACE (styles.css .wellplace).
 */

import { useEffect, useState } from 'react'
import { CircleLetterG } from './ui/CircleLetterG'
import { ModalClose } from './ui/ModalClose'
import { Choice } from './deploy/DeployCards'
import { useEscape } from '../hooks/useEscape'
import { useFreshPress } from '../hooks/usePressGuard'
import { useTerrain, headNow } from '../store/useTerrain'
import { cancelWellPlacing, placeWell, useGravityWells, wellPlaceChoice } from '../store/useGravityWells'
import { STRENGTHS, pool, stepsWithin, type Strength } from '../lib/gravityWell/wellRules'
import { wellCoresOf } from '../lib/terrain/terrainDb'

export function WellPlaceCard(): JSX.Element | null {
  const placing = useGravityWells((s) => s.placing)
  // A preview's test cores alone while you hold any (lib/terrain/terrainDb.ts wellCoresOf): a test well never takes yours.
  const held = useTerrain((s) => wellCoresOf(s.inventory))
  // From a Well in hand: its own size, nothing kept.
  const item = placing?.item
  const steps = item !== undefined ? [item] : stepsWithin(held)
  const most = item ?? pool(held)?.cores ?? 0
  const [cores, setCores] = useState(most)
  const [strength, setStrength] = useState<Strength>('1')
  const [refusal, setRefusal] = useState<string | null>(null)
  const open = placing !== null
  // Each time it opens: the most the cores reach, at 1X.
  useEffect(() => {
    if (!open) return
    setCores(most)
    setStrength('1')
    setRefusal(null)
  }, [open, placing?.at.x, placing?.at.y, placing?.at.z, item])
  useEffect(() => { wellPlaceChoice.cores = cores; wellPlaceChoice.strength = strength }, [cores, strength])
  // On screen: the touch pad steps aside for it (App.tsx), and only while it is drawn.
  useEffect(() => {
    if (!open) return
    useGravityWells.setState({ cardShown: true })
    return () => { useGravityWells.setState({ cardShown: false }) }
  }, [open])
  useEscape('chip', open, cancelWellPlacing)
  // The press that opened it (PLACE, still held) never presses anything on it: a click needs a press begun on it since.
  useFreshPress('.wellplace', open)
  if (!placing) return null
  const chosen = steps.includes(cores) ? cores : most
  const kept = item !== undefined ? 0 : held - chosen
  const place = (): void => {
    const why = placeWell(chosen, strength, headNow())
    if (why) setRefusal(why)
  }
  return (
    <div className="wellplace hudplate hudpanel chamfered" role="dialog" aria-label="Place a gravity well">
      <div className="wellplace__top">
        <span className="wellplace__title"><CircleLetterG size={14} strokeWidth={2.25} aria-hidden />GRAVITY WELL</span>
        <ModalClose onClose={cancelWellPlacing} title="Close (Esc)" />
      </div>
      <div className="wellplace__row">
        <span className="wellplace__label">CORES</span>
        <span className="wellplace__kept" aria-label={`${kept} kept`}>{kept > 0 ? `${kept} KEPT` : ''}</span>
      </div>
      <div className="wellplace__choices" role="group" aria-label="Cores">
        {steps.map((n) => <Choice key={n} on={chosen === n} onPick={() => { setCores(n); setRefusal(null) }} label={`${n} cores`}>{n}</Choice>)}
      </div>
      <div className="wellplace__row"><span className="wellplace__label">STRENGTH</span></div>
      <div className="wellplace__choices" role="group" aria-label="Strength">
        {STRENGTHS.map((s) => <Choice key={s} on={strength === s} onPick={() => { setStrength(s); setRefusal(null) }} label={`Strength ${s}`}>{`${s}X`}</Choice>)}
      </div>
      <button type="button" className="wellplace__place chamfered" disabled={chosen === 0} onClick={place}>PLACE</button>
      {refusal && <span className="wellplace__refusal" role="status">{refusal}</span>}
    </div>
  )
}
