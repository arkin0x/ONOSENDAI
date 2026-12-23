/**
 * keyboard.ts: the keys of the notes while an instrument is out, as music
 * programs have them (lib/voidsiren/notes.ts KEYS), and those keys do nothing
 * else: no slot is chosen, no blueprint shown, nobody walks. Every other key is
 * left alone, and Esc puts the notes away as it does anything
 * (hooks/useEscape.ts).
 *
 * The listener goes up as this file loads, ahead of the ones the HUD puts up
 * as it mounts (terrain/Hotbar.tsx, terrain/TerrainView.tsx,
 * hud/blueprint/PinnedBlueprint.tsx all listen first, in the capture phase):
 * among listeners of one kind on one target, the first one added hears first.
 */

import { useEffect, useRef } from 'react'
import { KEYS } from '../../lib/voidsiren/notes'

/** A note's key pressed: 0 is the lowest note. */
export type NoteKeys = (note: number) => void

const out: NoteKeys[] = []
/** Keys whose press was a note's here, so their release is too, and no other's. */
const taken = new Set<string>()

/** Take the notes' keys until the returned function gives them back. The latest instrument out has them. */
export function holdNoteKeys(keys: NoteKeys): () => void {
  out.push(keys)
  return () => {
    const i = out.indexOf(keys)
    if (i >= 0) out.splice(i, 1)
  }
}

/** The same for as long as something is on screen (and `on`). */
export function useNoteKeys(play: NoteKeys, on = true): void {
  const now = useRef(play)
  now.current = play
  useEffect(() => (on ? holdNoteKeys((note) => now.current(note)) : undefined), [on])
}

const whole: Array<(e: KeyboardEvent) => boolean> = []
/** An instrument with the screen to itself (the Voidsiren) hears every key first, until the returned function: true from `down` takes it. */
export function holdEveryKey(down: (e: KeyboardEvent) => boolean): () => void {
  whole.push(down)
  return () => {
    const i = whole.indexOf(down)
    if (i >= 0) whole.splice(i, 1)
  }
}

const inField = (e: Event): boolean => {
  const t = e.target as HTMLElement | null
  return !!t && (t.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? ''))
}
const swallow = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation() }

export function noteKeyDown(e: KeyboardEvent): void {
  const all = whole[whole.length - 1]
  if (all) { if (!(e.ctrlKey || e.metaKey || e.altKey || inField(e)) && all(e)) swallow(e); return }
  const keys = out[out.length - 1]
  if (!keys || e.ctrlKey || e.metaKey || e.altKey || inField(e)) return
  const note = KEYS[e.code]
  if (note === undefined) return
  swallow(e)
  if (e.repeat) return
  taken.add(e.code)
  keys(note)
}

export function noteKeyUp(e: KeyboardEvent): void {
  if (!taken.delete(e.code)) return
  swallow(e)
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', noteKeyDown, true)
  window.addEventListener('keyup', noteKeyUp, true)
  window.addEventListener('blur', () => { taken.clear() })
}
