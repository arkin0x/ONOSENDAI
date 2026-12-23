/**
 * VoidsirenPads.tsx: what the Voidsiren is played on: two octaves as a piano has them, C to C and C to C, the sharps in
 * the gaps over the naturals (lib/voidsiren/notes.ts). On a narrow screen one octave over the other, the C between them
 * at the end of the lower and the start of the upper; with room, one long row (voidsiren.css). A pad looks and lights as
 * they all do (styles.css .mpad) and sounds the moment it is touched, each finger on its own. The melody locks are made
 * on the same pads (hud/melody/MelodyLockPicker.tsx).
 */

import { useCallback, useEffect, useState, type CSSProperties, type MutableRefObject } from 'react'
import { noteName } from '../../lib/melody/keys'
import { KEYS, LOWEST, TINES, colourOf, isSharp, keyName, nameOf } from '../../lib/voidsiren/notes'

interface Pad { note: number; upper: boolean; key: string; two: string; one: string }
/** Every pad and its place in both ways to lay them, as grid-row / grid-column: a natural is two columns wide, a sharp stands over the line between two. */
const PADS: readonly Pad[] = [false, true].flatMap((upper) => {
  const from = upper ? 12 : 0, row = upper ? 1 : 4, code = Object.keys(KEYS).filter((k) => (KEYS[k] < 12 || k === 'Comma') !== upper)
  let plain = upper ? 7 : 0
  return Array.from({ length: 13 }, (_, i): Pad => {
    const note = from + i, sharp = isSharp(note), col = (sharp ? plain * 2 : plain++ * 2 + 1)
    const at = (r: number, c: number): string => `${r} / ${c} / ${r + 1} / ${c + 2}`
    return { note, upper, key: keyName(code.find((k) => KEYS[k] === note) ?? ''), two: at(sharp ? row : row + 1, upper ? col - 14 : col), one: at(sharp ? 1 : 2, col) }
  })
})

/** What is drawn for a note, once its sound is on its way. */
export const nextFrame = (draw: () => void): void => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw); else draw() }

/** `light` is given the way to light a note's pads, for one played on its tines, with a key, or back. `onNote` may answer false: not taken, so not lit. */
export function VoidsirenPads({ onNote, light, disabled = false }: { onNote: (note: number) => boolean | void; light: MutableRefObject<((note: number) => void) | null>; disabled?: boolean }): JSX.Element {
  // How often each note was struck, so its light starts over each time.
  const [struck, setStruck] = useState<readonly number[]>(() => new Array<number>(TINES).fill(0))
  const strike = useCallback((note: number): void => nextFrame(() => setStruck((s) => s.map((n, i) => (i === note ? n + 1 : n)))), [])
  useEffect(() => { light.current = strike; return () => { light.current = null } }, [light, strike])
  const play = (note: number): void => { if (!disabled && onNote(note) !== false) strike(note) }
  return (
    <div className="vpads" role="group" aria-label="Notes" onContextMenu={(e) => e.preventDefault()}>
      {PADS.map(({ note, upper, key, two, one }) => (
        <button
          key={`${upper}${note}`}
          type="button"
          className={`mpad vpad chamfered${isSharp(note) ? ' vpad--sharp' : ''}${upper && note === 12 ? ' vpad--again' : ''}`}
          data-pad={note}
          disabled={disabled}
          style={{ '--note': colourOf(note), '--two': two, '--one': one } as CSSProperties}
          aria-label={noteName(LOWEST + note)}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); (e.target as Element).releasePointerCapture?.(e.pointerId); play(note) }}
          // A screen reader's press, which comes with no pointer.
          onClick={(e) => { if (e.detail === 0) play(note) }}
        >
          {struck[note] > 0 && <span key={struck[note]} className="mpad__light" aria-hidden="true" />}
          <span className="mpad__name">{nameOf(note)}</span>
          <kbd className="mpad__key" aria-hidden="true">{key}</kbd>
        </button>
      ))}
    </div>
  )
}
