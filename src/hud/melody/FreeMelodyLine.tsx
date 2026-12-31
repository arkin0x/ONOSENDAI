/**
 * FreeMelodyLine.tsx: the Voidsiren played for itself (owner, 2026-12-25: "I'd like those melody dots to appear from
 * left to right, right above the note pad"): the notes so far as the very marks a chest's or a door's melody draws
 * (MelodyMarks.tsx), one more with each note, the first MAX_SAVED_NOTES of them. Once there is one, a small dim ✕ right
 * after the last mark clears them (part of the row, never beside the Voidsiren's own close ✕), and to its right SAVE
 * keeps them as a melody in BAG > ITEMS > OTHER LOOT > MELODY
 * (store/savedMelodies.ts). Saved, they fade as SAVE shows a tick, and then a field for its title, which it may go
 * without: the next note starts a new melody, untitled. With as many melodies saved as the bag keeps, SAVE says so and
 * keeps nothing.
 *
 * A melody played again (owner, 2026-12-25: "maybe a golden box appears around the notes and solidifies"): when the
 * notes so far are all of a saved melody's, in order (the rhythm is not asked), a gold frame draws itself round the
 * marks and settles, and SAVE shows its tick, as it is in the bag already; with a title, the line a lock's name has says
 * "You played <title>". One more note and all of that goes.
 *
 * Its place is kept whether or not anything is played (voidsiren.css), so nothing moves as the first note comes.
 *
 * Playing never reads the relay, so a signer is asked nothing for it: a melody is known here from what this device holds,
 * which has the other devices' melodies once MELODY has been opened or a save has been written.
 */

import { Check, Save, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { MAX_SAVED_MELODIES, MAX_TITLE_CHARS, knownMelody } from '../../lib/melody/savedMelodies'
import { saveMelody, setMelodyTitle, useSavedMelodies } from '../../store/savedMelodies'
import { MelodyMarks } from './MelodyMarks'

/** A note played: its MIDI number and when it sounded, ms (performance.now()). */
export interface PlayedNote { midi: number; ms: number }

/** How long the saved notes take to fade and SAVE keeps its tick, ms. */
export const SAVED_MS = 900
/** How long SAVE says the bag is full, ms. */
const FULL_MS = 2400
/** A mark's width and the gap between two, px (.mmark, .mmarks in styles.css): the gold frame's width goes by them. */
const MARK_PX = 12, GAP_PX = 5
/** How far the frame stands off the marks, px, and its corners' cut. */
const PAD_X = 7, FRAME_H = 32, CUT = 6

/** The gold frame round `count` marks: one chamfered line, drawn in once (pathLength 1), then settled. */
function GoldFrame({ count }: { count: number }): JSX.Element {
  const w = count * MARK_PX + (count - 1) * GAP_PX + PAD_X * 2, h = FRAME_H, e = 0.5
  const d = `M${CUT + e} ${e}H${w - e}V${h - CUT - e}L${w - CUT - e} ${h - e}H${e}V${CUT + e}Z`
  return (
    <svg className="voidsiren__gold" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path className="voidsiren__gold-fill" d={d} />
      <path className="voidsiren__gold-line" d={d} pathLength={1} />
    </svg>
  )
}

/** `over`: notes were played past the first MAX_SAVED_NOTES, so the marks are not all that was played. */
export function FreeMelodyLine({ played, over = false, onClear }: { played: readonly PlayedNote[]; over?: boolean; onClear: () => void }): JSX.Element {
  // The notes just saved, fading where they were, until the next note or SAVED_MS.
  const [ghost, setGhost] = useState<{ notes: number[]; fading: boolean } | null>(null)
  const ghostOf = useRef<number[] | null>(null)
  // The melody just saved, whose title the field gives, until the next note.
  const [naming, setNaming] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [full, setFull] = useState(false)
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([])
  useEffect(() => () => { for (const t of timers.current) clearTimeout(t) }, [])
  const later = (ms: number, fn: () => void): void => { timers.current.push(setTimeout(fn, ms)) }
  // A note played after saving is a new melody: the faded one and its title field are gone at once.
  const playing = played.length > 0
  useEffect(() => { if (playing) { ghostOf.current = null; setGhost(null); setNaming(null) } }, [playing])
  const saved = useSavedMelodies((s) => s.melodies)
  const notes = useMemo(() => played.map((p) => p.midi), [played])
  const known = useMemo(() => (playing && !over ? knownMelody(saved, notes) : null), [playing, over, saved, notes])
  // A button pressed never keeps the keys' focus, so Enter or Space never presses it again.
  const done = (e: MouseEvent<HTMLButtonElement>): void => e.currentTarget.blur()
  const clear = (e: MouseEvent<HTMLButtonElement>): void => { done(e); setFull(false); onClear() }
  const save = (e: MouseEvent<HTMLButtonElement>): void => {
    done(e)
    const { result, id } = saveMelody(played)
    if (result === 'full') { setFull(true); later(FULL_MS, () => setFull(false)); return }
    if (result !== 'ok' || !id) return
    setFull(false)
    ghostOf.current = notes
    setGhost({ notes, fading: false })
    onClear()
    // Lit first, then faded, so the fade is seen; then its title, if you give it one.
    later(30, () => { if (ghostOf.current === notes) setGhost({ notes, fading: true }) })
    later(SAVED_MS, () => {
      if (ghostOf.current !== notes) return
      ghostOf.current = null
      setGhost(null)
      setTitle('')
      setNaming(id)
    })
  }
  const keepTitle = (e: FormEvent): void => {
    e.preventDefault()
    if (naming) setMelodyTitle(naming, title)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    setNaming(null)
  }
  // Esc in the field lets it go, untitled, and closes nothing else.
  const fieldKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.currentTarget.blur()
    setNaming(null)
  }
  const shown = playing ? notes : ghost?.notes ?? []
  const acts = playing || !!ghost
  return (
    <>
      {known?.title && <div className="mline voidsiren__played" role="status"><span className="mbar__name">You played {known.title}</span></div>}
      <div className="voidsiren__free">
        {naming && !ghost ? (
          <form className="voidsiren__name" onSubmit={keepTitle}>
            <span className="chamfered voidsiren__title-box">
              <input className="voidsiren__title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={fieldKey} placeholder="Title" maxLength={MAX_TITLE_CHARS * 2} spellCheck={false} autoComplete="off" enterKeyHint="done" aria-label="Title" />
            </span>
            <button type="submit" className="voidsiren__free-act" disabled={!title.trim()} aria-label="Keep title" title="Keep title"><Check size={16} strokeWidth={2} aria-hidden /></button>
          </form>
        ) : (
          <span className={`voidsiren__tune${known ? ' is-known' : ''}`}>
            {known && <GoldFrame key={known.id} count={notes.length} />}
            <MelodyMarks notes={shown} places={shown.length} fading={!playing && !!ghost?.fading} />
          </span>
        )}
        {acts && (
          <>
            <button type="button" className="voidsiren__free-act voidsiren__free-act--clear" onClick={clear} disabled={!playing} aria-label="Clear" title="Clear">
              <X size={13} strokeWidth={1.75} aria-hidden />
            </button>
            {/* Saved just now, or already in the bag (the gold frame): a tick, and nothing to save twice. */}
            <button type="button" className={`voidsiren__free-act voidsiren__free-act--save${ghost || known ? ' is-saved' : ''}`} onClick={save} disabled={!playing || !!known} aria-label={ghost || known ? 'Saved' : 'Save'} title={ghost || known ? 'Saved to your bag' : 'Save to your bag'}>
              {ghost || known ? <Check size={16} strokeWidth={2} aria-hidden /> : <Save size={16} strokeWidth={1.75} aria-hidden />}
            </button>
          </>
        )}
        {full && <span className="voidsiren__full" role="status" title={`Your bag keeps ${MAX_SAVED_MELODIES} melodies`}>BAG FULL</span>}
      </div>
    </>
  )
}
