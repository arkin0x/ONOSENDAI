/**
 * keys.ts: the nineteen notes under a hand. Twelve naturals you can see, B4 to
 * F6, and a sharp that raises the next one: every flat is the sharp of the
 * note below, so there is no flat.
 *
 * | | Phone | Keyboard |
 * |---|---|---|
 * | C to D, the main nine | nine big pads | 1 to 9 |
 * | low B | a pad before them | the key left of 1 |
 * | high E and F | two after them | 0 and - |
 * | sharp | a pad under the other thumb | Shift |
 *
 * The sharp works like a phone's shift key: tapped, it raises one note; held,
 * every note until it is let go. On a keyboard Shift is only ever held: a
 * press that plays nothing leaves nothing on. The highest F has none: F sharp 6 is past the
 * range.
 */

import { HIGHEST } from './format'

export interface Pad { midi: number; name: string; code: string; hint: string }

export const PADS: readonly Pad[] = [
  { midi: 71, name: 'B', code: 'Backquote', hint: '`' },
  { midi: 72, name: 'C', code: 'Digit1', hint: '1' },
  { midi: 74, name: 'D', code: 'Digit2', hint: '2' },
  { midi: 76, name: 'E', code: 'Digit3', hint: '3' },
  { midi: 77, name: 'F', code: 'Digit4', hint: '4' },
  { midi: 79, name: 'G', code: 'Digit5', hint: '5' },
  { midi: 81, name: 'A', code: 'Digit6', hint: '6' },
  { midi: 83, name: 'B', code: 'Digit7', hint: '7' },
  { midi: 84, name: 'C', code: 'Digit8', hint: '8' },
  { midi: 86, name: 'D', code: 'Digit9', hint: '9' },
  { midi: 88, name: 'E', code: 'Digit0', hint: '0' },
  { midi: 89, name: 'F', code: 'Minus', hint: '-' },
]

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
/** A note's name, as people read it: C♯5. */
export const noteName = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`

/** A pad's note, raised by a sharp or not; null where there is none. */
export function padNote(pad: Pick<Pad, 'midi'>, sharp: boolean): number | null {
  const n = pad.midi + (sharp ? 1 : 0)
  return n <= HIGHEST ? n : null
}

/** The pad a note is played on, and whether with the sharp: the natural it is, else the one below it. */
export function padOf(midi: number): { pad: number; sharp: boolean } {
  const natural = PADS.findIndex((p) => p.midi === midi)
  return natural >= 0 ? { pad: natural, sharp: false } : { pad: PADS.findIndex((p) => p.midi === midi - 1), sharp: true }
}

/** The light of a note: from cyan at the low end, through blue and violet, to rose at the high one. */
export const noteHue = (midi: number): number => 178 + ((midi - 71) / 18) * 150
export const noteColour = (midi: number, light = 72): string => `hsl(${Math.round(noteHue(midi))} 95% ${light}%)`

/** The sharp, as a phone's shift key works. Pure: each step gives the next state. */
export interface Sharp { armed: boolean; held: boolean; used: boolean }
export const NO_SHARP: Sharp = { armed: false, held: false, used: false }
export const sharpOn = (s: Sharp): boolean => s.armed || s.held
export const sharpDown = (s: Sharp): Sharp => ({ ...s, held: true, used: false })
/** Let go: a tap turns it on for one note, or off again; a hold that raised a note leaves nothing behind. */
export const sharpUp = (s: Sharp): Sharp => (s.held ? { armed: s.used ? false : !s.armed, held: false, used: false } : s)
/** Shift let go. */
export const shiftUp = (s: Sharp): Sharp => ({ armed: s.armed, held: false, used: false })
export const sharpPlayed = (s: Sharp): Sharp => (s.held ? { ...s, used: true } : NO_SHARP)
