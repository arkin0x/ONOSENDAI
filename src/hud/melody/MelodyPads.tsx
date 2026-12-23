/**
 * MelodyPads.tsx: the notes a melody lock is made and played with: twelve pads
 * and a sharp (lib/melody/keys.ts), big enough for a thumb, each with its own
 * light, sounding the moment it is touched (pointerdown, never a click). Two
 * fingers play two notes. Nothing played here leaves the device. The Voidsiren
 * is played on the same pads, silent of their own (`sound` null), and `light`
 * is given the way to light the pad of a note played on its tines (terrain/voidsiren/).
 */

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { playNote } from '../../lib/melody/voice'
import { NO_SHARP, PADS, noteColour, noteName, padNote, padOf, sharpDown, sharpOn, sharpPlayed, sharpUp, shiftUp, type Sharp } from '../../lib/melody/keys'
import { holdNoteKeys } from './keyboard'

/** A note lit from outside, as a melody is played back; `n` moves with each one, so the same note twice lights twice. */
export interface Lit { midi: number; n: number }

export function MelodyPads({ onNote, lit, disabled = false, bar = false, sound = playNote, light }: { onNote: (midi: number) => void; lit?: Lit | null; disabled?: boolean; bar?: boolean; sound?: ((midi: number) => void) | null; light?: MutableRefObject<((midi: number) => void) | null> }): JSX.Element {
  const [sharp, setSharp] = useState<Sharp>(NO_SHARP)
  // The sharp as it is this instant: two keys inside one frame must both read it right.
  const now = useRef(sharp)
  const setNow = useCallback((s: Sharp): void => { now.current = s; setSharp(s) }, [])
  // How often each pad was struck, so its light starts over each time.
  const [struck, setStruck] = useState<Record<number, { n: number; midi: number }>>({})
  const strike = useCallback((pad: number, midi: number): void => setStruck((s) => ({ ...s, [pad]: { n: (s[pad]?.n ?? 0) + 1, midi } })), [])
  const latest = useRef({ onNote, disabled, sound })
  latest.current = { onNote, disabled, sound }

  const play = useCallback((pad: number): void => {
    if (latest.current.disabled) return
    const midi = padNote(PADS[pad], sharpOn(now.current))
    if (midi === null) return
    latest.current.sound?.(midi)
    strike(pad, midi)
    setNow(sharpPlayed(now.current))
    latest.current.onNote(midi)
  }, [setNow, strike])
  const press = useCallback((down: boolean): void => setNow(down ? sharpDown(now.current) : sharpUp(now.current)), [setNow])

  useEffect(() => holdNoteKeys({ pad: play, sharp: (down) => setNow(down ? sharpDown(now.current) : shiftUp(now.current)) }), [play, setNow])
  useEffect(() => { if (lit) strike(padOf(lit.midi).pad, lit.midi) }, [lit, strike])
  useEffect(() => {
    if (!light) return
    light.current = (midi) => strike(padOf(midi).pad, midi)
    return () => { light.current = null }
  }, [light, strike])

  const on = sharpOn(sharp)
  return (
    <div className={`mpads ${bar ? 'mpads--bar' : ''}`} role="group" aria-label="Notes" onContextMenu={(e) => e.preventDefault()}>
      {PADS.map((p, i) => {
        const midi = padNote(p, on)
        const hit = struck[i]
        const colour = noteColour(midi ?? p.midi)
        return (
          <button
            key={p.code}
            type="button"
            className="mpad chamfered"
            data-pad={i}
            disabled={disabled || midi === null}
            style={{ '--note': colour } as React.CSSProperties}
            aria-label={noteName(midi ?? p.midi)}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); (e.target as Element).releasePointerCapture?.(e.pointerId); play(i) }}
            // A screen reader's or a keyboard's press, which comes with no pointer.
            onClick={(e) => { if (e.detail === 0) play(i) }}
          >
            {hit && <span key={hit.n} className="mpad__light" style={{ '--note': noteColour(hit.midi) } as React.CSSProperties} aria-hidden="true" />}
            <span className="mpad__name">{p.name}{on && midi !== null && <sup>♯</sup>}</span>
            <kbd className="mpad__key" aria-hidden="true">{p.hint}</kbd>
          </button>
        )
      })}
      <button
        type="button"
        className={`mpad mpad--sharp chamfered ${on ? 'is-on' : ''}`}
        disabled={disabled}
        aria-label="Sharp"
        aria-pressed={on}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId); press(true) }}
        onPointerUp={() => press(false)}
        onPointerCancel={() => press(false)}
        onClick={(e) => { if (e.detail === 0) { press(true); press(false) } }}
      >
        <span className="mpad__name">♯</span>
        <kbd className="mpad__key" aria-hidden="true">SHIFT</kbd>
      </button>
    </div>
  )
}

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
            style={midi !== undefined ? { '--note': noteColour(midi), '--rise': `${-((midi - 80) / 9) * 8}px` } as React.CSSProperties : undefined}
          />
        )
      })}
    </div>
  )
}
