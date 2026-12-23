/**
 * FarTerrainSetting.tsx - Settings' one control for how far away terrain is
 * drawn as its simplified copy (terrain/farTerrain.ts; owner, 2026-12-21:
 * "we need to increase the draw distance significantly on chunks"). A slider
 * in chunks, 0 for off, kept on this device. It changes only what this
 * device draws: the blocks themselves, SURVEY, SMASH and what you walk on
 * are the same at any setting.
 */

import { useEffect, useState, type CSSProperties } from 'react'
import { FAR_CHOICES, farReach, onFarReach, setFarReach } from '../terrain/farTerrain'

export const FAR_TERRAIN_ROW = 'view-far-terrain'
export const FAR_TERRAIN_TITLE = 'Far terrain'
export const FAR_TERRAIN_HINT = 'How far away blocks are drawn, simplified. Higher shows more and costs more.'
/** One step of the slider, in chunks. */
export const FAR_TERRAIN_STEP = 4

/** What the slider says beside it. */
export function farTerrainWords(chunks: number): string {
  return chunks <= 0 ? 'Off' : `${chunks} chunks`
}

export function FarTerrainSetting(): JSX.Element {
  const [reach, setReach] = useState(farReach)
  useEffect(() => onFarReach(() => setReach(farReach())), [])
  const max = Math.max(FAR_CHOICES[FAR_CHOICES.length - 1], reach)
  return (
    <div className="ui-field pfov" role="group" aria-labelledby={`${FAR_TERRAIN_ROW}-title`}>
      <span className="ui-field__text">
        <label className="ui-field__label" id={`${FAR_TERRAIN_ROW}-title`} htmlFor={FAR_TERRAIN_ROW}>{FAR_TERRAIN_TITLE}</label>
        <span className="ui-field__hint">{FAR_TERRAIN_HINT}</span>
      </span>
      <div className="pfov__controls">
        <input
          id={FAR_TERRAIN_ROW}
          className="ui-range pfov__range"
          type="range"
          min={0}
          max={max}
          step={FAR_TERRAIN_STEP}
          value={reach}
          style={{ '--frac': max > 0 ? reach / max : 0 } as CSSProperties}
          onChange={(e) => setFarReach(Number(e.target.value), true)}
          aria-valuetext={farTerrainWords(reach)}
        />
        <output className="pfov__value" htmlFor={FAR_TERRAIN_ROW}>
          <span className="pfov__across">{farTerrainWords(reach)}</span>
          {reach > 0 && <span className="pfov__tall">{reach * 32} blocks</span>}
        </output>
      </div>
    </div>
  )
}
