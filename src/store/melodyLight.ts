/**
 * melodyLight.ts: the light each note throws on the chest or door it is played
 * at (scene/MelodyLight.tsx reads it every frame). Plain module state: a note
 * draws nothing again in React.
 */

export interface NoteLight { id: string; midi: number; at: number }
let light: NoteLight | null = null

export function lightAt(id: string, midi: number): void {
  light = { id, midi, at: performance.now() }
}
export const noteLight = (): NoteLight | null => light
