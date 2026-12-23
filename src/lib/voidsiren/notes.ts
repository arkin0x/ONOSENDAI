/**
 * notes.ts: the Voidsiren's notes, two octaves from C5 to C7, every semitone: 0 is the low C, 24 the high one. Its own:
 * the melody locks have theirs (lib/melody/keys.ts). All of it reads these: the shape, the pads, the keys, the strum,
 * the light, the voices.
 */

/** The lowest, as a MIDI number; and how many there are. */
export const LOWEST = 72
export const TINES = 25
/** What a note sounds, Hz. */
export const hz = (note: number): number => 440 * 2 ** ((LOWEST + note - 69) / 12)

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const nameOf = (note: number): string => NAMES[note % 12]
export const isSharp = (note: number): boolean => nameOf(note).length > 1
/** The light of a note, from cyan at the low end, through blue and violet, to rose at the high one, as the locks' own. */
export const colourOf = (note: number): string => `hsl(${Math.round(178 + (note / (TINES - 1)) * 150)} 95% 72%)`

/**
 * Which note hangs where, from left to right. As on a kalimba the lowest hangs in the middle and they go up outward, one
 * to the right, one to the left, so the longest are the lowest; a sharp hangs beside its own natural, on the outer side.
 */
export const HANG: readonly number[] = [24, 22, 21, 18, 17, 15, 14, 11, 8, 7, 4, 1, 0, 2, 3, 5, 6, 9, 10, 12, 13, 16, 19, 20, 23]

/** The computer's keys, as music programs have them: the lower octave on the bottom rows, the upper on the top ones; the C between them is on both. */
export const KEYS: Readonly<Record<string, number>> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24,
}
/** What is written on a key. */
export const keyName = (code: string): string => (code === 'Comma' ? ',' : code.replace(/^Key|^Digit/, ''))
