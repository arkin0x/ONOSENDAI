/**
 * MelodyBar.tsx: the line of a chest or a door that opens to a melody, and the plain bar it is played on where the
 * Voidsiren (terrain/voidsiren/HeldVoidsiren.tsx) could not be fetched (owner, 2026-12-21: "you probably have
 * to click "open" on the chest, and then it will bring up a music bar, indicating you have to play notes"): a row of
 * empty marks says how many notes it wants, the pads play them. What is played, and what comes of it, is
 * useMelodyLock.ts.
 */

import { useRef } from 'react'
import { Volume2 } from 'lucide-react'
import { useEscape } from '../../hooks/useEscape'
import { playAnswer } from '../../lib/melody/voice'
import { LOWEST } from '../../lib/voidsiren/notes'
import { VoidsirenPads } from '../../terrain/voidsiren/VoidsirenPads'
import { useMelody, type MelodyAt } from '../../store/useMelody'
import { ModalClose } from '../ui/ModalClose'
import { MelodyMarks } from './MelodyMarks'
import { useNoteKeys } from './keyboard'
import { playTine } from './tines'
import { useMelodyLock, type MelodyShow } from './useMelodyLock'

/** The bar alone: where the Voidsiren could not be fetched. */
export function PlainMelody(): JSX.Element | null {
  const at = useMelody((s) => s.at)
  return at ? <PlainBar key={at.id} at={at} /> : null
}

export function PlainBar({ at }: { at: MelodyAt }): JSX.Element {
  const light = useRef<((note: number) => void) | null>(null)
  const show: MelodyShow = {
    hear: (midi) => { playTine(midi); light.current?.(midi - LOWEST) },
    answer: (midi, last) => { playAnswer(midi, last); light.current?.(midi - LOWEST) },
    hold: 0, over: 0,
  }
  const p = useMelodyLock(at, show), answering = p.phase !== 'play'
  const play = (tine: number): void => { if (!answering) { playTine(LOWEST + tine); p.note(LOWEST + tine) } }
  useNoteKeys((tine) => { if (!answering) { play(tine); light.current?.(tine) } })
  useEscape('chip', true, p.putAway)
  return (
    <div className="mbar chamfered" role="group" aria-label={`Play ${at.name} open`} onPointerDown={(e) => e.stopPropagation()}>
      <MelodyLine at={at} played={p} />
      <VoidsirenPads onNote={play} light={light} disabled={answering} />
      <ModalClose className="mbar__close" onClose={p.putAway} label="Put the notes away" />
    </div>
  )
}

/** Its name, a mark for each note it wants, and HEAR IT for its maker. */
export function MelodyLine({ at, played: p }: { at: MelodyAt; played: ReturnType<typeof useMelodyLock> }): JSX.Element {
  return (
    <div className="mline">
      <span className="mbar__name">{at.name}</span>
      <MelodyMarks notes={p.notes} places={at.ask.count} fading={p.fading || p.phase === 'over'} sounding={p.phase === 'play' ? null : p.index} />
      {p.hear && <button type="button" className="chest__act mbar__hear" onClick={p.hear} style={p.phase === 'play' ? undefined : { visibility: 'hidden' }} title="Your own melody, for you only"><Volume2 size={12} aria-hidden="true" />HEAR IT</button>}
    </div>
  )
}

