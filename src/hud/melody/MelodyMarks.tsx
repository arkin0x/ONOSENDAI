import { HIGHEST, LOWEST } from '../../lib/melody/format'
import { noteColour } from '../../lib/melody/keys'

/** How high a mark stands for its note, px from the middle: 8 at either end. */
const rise = (midi: number): number => -((midi - (LOWEST + HIGHEST) / 2) / ((HIGHEST - LOWEST) / 2)) * 8

/**
 * The notes so far, as a row of marks: one place for each note there is room
 * for, faint until it is played, then lit in the note's own colour and set
 * higher or lower by its pitch. Never says whether a note is right.
 */
export function MelodyMarks({ notes, places, fading = false, sounding }: { notes: readonly number[]; places: number; fading?: boolean; sounding?: number | null }): JSX.Element {
  return (
    <div className={`mmarks ${fading ? 'is-fading' : ''}`} role="img" aria-label={`${notes.length} of ${places} notes`}>
      {Array.from({ length: Math.max(places, notes.length) }, (_, i) => {
        const midi = notes[i]
        return (
          <span
            key={i}
            className={`mmark ${midi !== undefined ? 'is-on' : ''} ${sounding === i ? 'is-sounding' : ''}`}
            style={midi !== undefined ? { '--note': noteColour(midi), '--rise': `${rise(midi)}px` } as React.CSSProperties : undefined}
          />
        )
      })}
    </div>
  )
}
