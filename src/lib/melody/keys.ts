/**
 * keys.ts: the names and the lights of a melody's notes, C5 to C7, the
 * Voidsiren's own: its pads play them (terrain/voidsiren/VoidsirenPads.tsx).
 */

import { HIGHEST, LOWEST } from './format'

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
/** A note's name, as people read it: C♯5. */
export const noteName = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`

/** The light of a note: from cyan at the low end, through blue and violet, to rose at the high one. */
export const noteHue = (midi: number): number => 178 + ((midi - LOWEST) / (HIGHEST - LOWEST)) * 150
export const noteColour = (midi: number, light = 72): string => `hsl(${Math.round(noteHue(midi))} 95% ${light}%)`
