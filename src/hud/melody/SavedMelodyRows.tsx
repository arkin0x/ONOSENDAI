/**
 * SavedMelodyRows.tsx: BAG > ITEMS > OTHER LOOT > MELODY, the melodies saved from playing the Voidsiren for fun (owner,
 * 2026-12-25; store/savedMelodies.ts). One row each, newest first, laid out as every OTHER LOOT row is: a picture, its
 * marks (the very ones the Voidsiren drew as it was played, hud/melody/MelodyMarks.tsx) with when it was saved, and PLAY
 * and DELETE. PLAY sounds it on the Voidsiren's tines with the rhythm it was played in, its marks lit one by one; one
 * melody at a time. Its title, when it has one, is its name over the marks; TITLE gives, changes or (left empty) takes
 * it off, in place. DELETE asks first, and nothing goes until DELETE FOREVER.
 */

import { Music, Play, Square } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { MAX_TITLE_CHARS, melodyTimes, type SavedMelody } from '../../lib/melody/savedMelodies'
import { formatAgo, formatStamp } from '../../lib/time'
import { deleteMelody, nudgeSavedMelodies, setMelodyTitle, useSavedMelodies } from '../../store/savedMelodies'
import { ConfirmModal } from '../ConfirmModal'
import { THUMB_ICON_PX } from '../ItemThumb'
import { Chamfer, THUMB_PX } from '../ui/Chamfer'
import { MelodyMarks } from './MelodyMarks'
import { playTine, useTines } from './tines'
import { usePlayback } from './usePlayback'

/** The one melody playing, so starting another stops it. */
let playingNow: (() => void) | null = null

function SavedMelodyRow({ melody }: { melody: SavedMelody }): JSX.Element {
  const pb = usePlayback()
  const [asking, setAsking] = useState(false)
  const [naming, setNaming] = useState<string | null>(null)
  const keepTitle = (e?: FormEvent): void => { e?.preventDefault(); if (naming !== null) setMelodyTitle(melody.id, naming); setNaming(null) }
  const play = (): void => {
    if (pb.playing) { pb.stop(); playingNow = null; return }
    playingNow?.()
    playingNow = pb.stop
    pb.start(melody.notes, melodyTimes(melody), (midi) => playTine(midi), () => { if (playingNow === pb.stop) playingNow = null })
  }
  useEffect(() => () => { if (playingNow === pb.stop) playingNow = null }, [pb.stop])
  const count = melody.notes.length
  return (
    <li className="secrets__row held__row held__row--loot held__row--melody" data-kind="melody">
      <Chamfer className="itemthumb" size={THUMB_PX}>
        <Music className="itemthumb__icon itemthumb__icon--melody" size={THUMB_ICON_PX} strokeWidth={1.75} aria-hidden />
      </Chamfer>
      <span className="item__line held__line">
        {melody.title && <span className="item__name" title={melody.title}>{melody.title}</span>}
        <MelodyMarks notes={melody.notes} places={count} sounding={pb.index} />
        <span className="item__meta held__meta">
          <span className="held__src">{count === 1 ? '1 note' : `${count} notes`}</span>
          <span className="held__age">{'\u00a0· '}<span title={formatStamp(melody.at)}>{formatAgo(melody.at)}</span></span>
        </span>
      </span>
      <span className="held__acts">
        <button type="button" className="chest__act held__melody-play" onClick={play} aria-pressed={pb.playing} title={pb.playing ? 'Stop' : 'Hear it'}>
          {pb.playing ? <Square size={11} aria-hidden /> : <Play size={11} aria-hidden />}{pb.playing ? 'STOP' : 'PLAY'}
        </button>
        <button type="button" className="chest__act" onClick={() => setNaming(melody.title ?? '')} aria-expanded={naming !== null} title="Give it a title, or change it">TITLE</button>
        <button type="button" className="chest__act chest__act--danger" onClick={() => setAsking(true)} title="Delete it. Asks first">DELETE</button>
      </span>
      {naming !== null && (
        <form className="held__details held__melody-name" onSubmit={keepTitle}>
          <input className="avatars__input" value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setNaming(null) } }} placeholder="Title" maxLength={MAX_TITLE_CHARS * 2} spellCheck={false} autoComplete="off" aria-label="Title" autoFocus />
          <button type="submit" className="chest__act" onClick={keepTitle}>SAVE</button>
          <button type="button" className="chest__act" onClick={() => setNaming(null)}>CANCEL</button>
        </form>
      )}
      {asking && (
        <ConfirmModal
          title="Delete this melody?"
          body="It goes from your bag on every device you sign in on."
          confirmLabel="DELETE FOREVER"
          cancelLabel="CANCEL"
          danger
          onConfirm={() => { pb.stop(); deleteMelody(melody.id); setAsking(false) }}
          onCancel={() => setAsking(false)}
        />
      )}
    </li>
  )
}

/** The rows of MELODY, inside OTHER LOOT's list. Shown, the Voidsiren's voice is fetched, and the other devices' saves are read. */
export function SavedMelodyRows(): JSX.Element {
  const melodies = useSavedMelodies((s) => s.melodies)
  useTines(true)
  useEffect(() => { nudgeSavedMelodies('panel') }, [])
  return <>{melodies.map((m) => <SavedMelodyRow key={m.id} melody={m} />)}</>
}
