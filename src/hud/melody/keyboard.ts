/**
 * keyboard.ts: the keys of the notes while an instrument is out: ` 1 to 9 0 -
 * play, Shift is the sharp (lib/melody/keys.ts), and those keys do nothing
 * else: no slot is chosen, no blueprint shown, nobody runs. Every other key is
 * left alone, so you still walk, and Esc puts the notes away as it does
 * anything (hooks/useEscape.ts); unless the instrument has the screen to
 * itself (the Voidsiren), which hears every other key and says which it took.
 *
 * The listener goes up as this file loads, ahead of the ones the HUD puts up
 * as it mounts (terrain/Hotbar.tsx, terrain/TerrainView.tsx,
 * hud/blueprint/PinnedBlueprint.tsx all listen first, in the capture phase):
 * among listeners of one kind on one target, the first one added hears first.
 */

import { PADS } from '../../lib/melody/keys'

export interface NoteKeys { pad: (index: number) => void; sharp: (down: boolean) => void }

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

const others: Array<(e: KeyboardEvent) => boolean> = []
/** Hear every key that is no note while the notes are out too, until the returned function: true from `other` takes the key. */
export function holdOtherKeys(other: (e: KeyboardEvent) => boolean): () => void {
  others.push(other)
  return () => {
    const i = others.indexOf(other)
    if (i >= 0) others.splice(i, 1)
  }
}

const inField = (e: Event): boolean => {
  const t = e.target as HTMLElement | null
  return !!t && (t.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? ''))
}
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
const swallow = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation() }

export function noteKeyDown(e: KeyboardEvent): void {
  const keys = out[out.length - 1]
  if (!keys || e.ctrlKey || e.metaKey || e.altKey || inField(e)) return
  const pad = PADS.findIndex((p) => p.code === e.code)
  if (pad < 0 && !isShift(e.code)) { if (others[others.length - 1]?.(e)) swallow(e); return }
  swallow(e)
  if (e.repeat) return
  taken.add(e.code)
  if (pad >= 0) keys.pad(pad)
  else keys.sharp(true)
}

export function noteKeyUp(e: KeyboardEvent): void {
  if (!taken.delete(e.code)) return
  swallow(e)
  if (isShift(e.code)) out[out.length - 1]?.sharp(false)
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', noteKeyDown, true)
  window.addEventListener('keyup', noteKeyUp, true)
  window.addEventListener('blur', () => { taken.clear(); out[out.length - 1]?.sharp(false) })
}
