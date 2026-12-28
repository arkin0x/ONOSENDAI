/**
 * TargetChip.tsx - the HUD target's chip (owner, 2026-12-28: "if you have a target set, we need a small chip in the hud
 * that simply lets you cancel your target. it should have the orange target icon. tap it to cancel your target").
 *
 * WHAT IT SHOWS. TARGET's own icon (lucide Crosshair, the one SAVED's TARGET, a well's TARGET and the CODEX's wear) in
 * the gold a TARGET set is lit in (STAR_GOLD, the marker's colour), on the fold arrow's plate: 26px, the 6px chamfer, the
 * HUD plate's line and glass (.chipfold, .nextchip). No word, no name, no count (owner rule: no instruction text in the
 * HUD). Only while there is a HUD target, which is one at most (store/starredChunks.ts): a saved chunk's, a saved
 * place's (while the place is still saved) or a gravity well's, placed or wild. Nothing at all otherwise.
 *
 * A TAP takes the target off (clearHudTarget): the marker and a ship's pointer go (hooks/useTargets.ts), and every
 * TARGET button that was lit goes dark, since each reads the same store. A chunk's beacon, a thing of its own, stays.
 *
 * WHERE. On the fold arrow's row, right of the arrow (App.tsx .foldrow): nothing stands after it, so its coming and going
 * moves nothing (owner rule: no layout jumps). It fades with the chips when they fold, and it is hidden with every other
 * chip while a panel opened from the stack is open (styles.css "One chip open").
 */

import { Crosshair } from 'lucide-react'
import { clearHudTarget, useStarredChunks } from '../store/starredChunks'
import { useStarred } from '../store/useStarred'
import { placeKey, placeName } from '../lib/starred'
import { chunkName } from '../lib/terrain/starredChunk'
import { placedCode, wildCode } from '../lib/wildWells/wellCode'

/** The HUD target's name, as a screen reader hears it, or null with none set. */
export function useHudTargetName(): string | null {
  const chunk = useStarredChunks((s) => {
    if (!s.guide?.hud) return null
    const e = s.entries.find((x) => x.c === s.guide!.key)
    return e ? chunkName(e) : 'saved chunk'
  })
  const placeTarget = useStarredChunks((s) => s.place)
  const place = useStarred((s) => (placeTarget ? s.places.find((p) => placeKey(p) === placeTarget) : undefined))
  const well = useStarredChunks((s) => (s.well ? (s.well.kind === 'placed' ? `well ${placedCode(s.well.event)}` : `wild well ${wildCode(s.well.id)}`) : null))
  return chunk ?? (place ? placeName(place) : null) ?? well
}

export function TargetChip(): JSX.Element | null {
  const name = useHudTargetName()
  if (name === null) return null
  const label = `Take the target off ${name}`
  return (
    <div className="targetchip-wrap">
      <button type="button" className="targetchip" onClick={(ev) => { ev?.currentTarget?.blur?.(); clearHudTarget() }} aria-label={label} title={label}>
        <span className="targetchip__plate hudplate chamfered" aria-hidden />
        <Crosshair className="targetchip__icon" size={15} strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  )
}
