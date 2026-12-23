/**
 * MelodyLockPicker.tsx: MELODY in a chest's or a door's LOCK block: play the
 * tune that will open it. Eight faint marks wait, three notes are enough and
 * sixteen are the most. When the hand stops it is played back once, as it
 * will open; HEAR IT plays it again.
 *
 * The lock itself is made at the seal, with the place's own key
 * (store/melodySeal.ts), and the tune is kept on this device before anything
 * goes out. FROM A SONG takes the notes of one posted on Ditto or Oota, by its
 * link, in the room the marks had. A melody lock that stands already
 * (`kept`) stays as it is until NEW MELODY is asked for: its notes are never
 * needed to edit what is inside.
 *
 * One line at most is said under it: that sats are safer elsewhere, or that
 * the song is a public one. No strength meter and nothing blocked.
 */

import { useEffect, useRef, useState } from 'react'
import { Delete, Eraser, ListMusic, Volume2 } from 'lucide-react'
import { resumeAudio } from '../../lib/audioContext'
import { MAX_NOTES, MELODY_REQUIRES, MIN_NOTES, melodyText } from '../../lib/melody/format'
import { melodiesOf, publicSongs, songIdIn } from '../../lib/melody/songs'
import { melodySealing } from '../../store/melodySeal'
import type { KeptMelody } from '../../store/melodyKept'
import type { ChestLock } from '../../store/useShards'
import { LOWEST } from '../../lib/voidsiren/notes'
import { VoidsirenPads } from '../../terrain/voidsiren/VoidsirenPads'
import { useNoteKeys } from './keyboard'
import { MelodyMarks } from './MelodyMarks'
import { playTine, useTines } from './tines'
import { playbackTimes, usePlayback } from './usePlayback'
import { tuneLine } from './tuneLine'

/** How many marks wait before a note is played: nobody is told a tune is short, but the empty ones show. */
const WAITING = 8
/** How long after the last note it is played back. */
export const PLAY_BACK_AFTER_MS = 1500

export const PUBLIC_LINE = 'This song is public. Others may know it.'
export const NO_SONG = 'No song at that link.'
export const NO_SONGS = 'The songs did not load. Try again.'

export function MelodyLockPicker({ playable = true, lock, kept, holds, onLock }: {
  /** Whether a new tune can be played here (store/voidsirenRule.ts). */
  playable?: boolean
  /** The tune in the draft, or the melody lock it stands under. */
  lock: ChestLock | null
  /** What this device keeps of the lock it stands under, when it stands under one. */
  kept: KeptMelody | null
  /** What of value is inside, for the one line. */
  holds: 'sats' | 'nfts' | null
  onLock: (lock: ChestLock | null) => void
}): JSX.Element {
  // The lock a standing chest came with, until a new tune takes its place.
  const [standing] = useState(() => (lock && !lock.melody ? lock : null))
  const [fresh, setFresh] = useState(!standing)
  const [notes, setNotes] = useState<number[]>(() => lock?.melody?.notes ?? [])
  const [gaps, setGaps] = useState<number[]>(() => lock?.melody?.gaps ?? [])
  const [songs, setSongs] = useState<ReadonlySet<string>>(() => new Set())
  /** FROM A SONG: the link being given, and what came of the last one. Null while the marks show. */
  const [link, setLink] = useState<string | null>(null)
  const [missed, setMissed] = useState<string | null>(null)
  const asked = useRef(0)
  const lastAt = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playback = usePlayback()
  const { stop } = playback
  const light = useRef<((note: number) => void) | null>(null)
  useTines()

  useEffect(() => {
    let on = true
    void publicSongs().then((s) => { if (on) setSongs(melodiesOf(s)) })
    return () => { on = false; asked.current++; if (timer.current) clearTimeout(timer.current) }
  }, [])

  const give = (n: number[], g: number[]): void => {
    setNotes(n)
    setGaps(g)
    onLock(n.length >= MIN_NOTES ? { pubkey: '', label: MELODY_REQUIRES, kind: 'melody', melody: { notes: n, gaps: g } } : null)
  }
  const hear = (n: readonly number[], g?: readonly number[]): void => {
    resumeAudio()
    playback.start(n, playbackTimes(n.length, g), (midi) => { playTine(midi); light.current?.(midi - LOWEST) })
  }
  const quiet = (): void => {
    if (timer.current) clearTimeout(timer.current)
    stop()
  }
  const note = (midi: number): void => {
    quiet()
    // Playing again: the marks are back, and a link still being looked up counts for nothing.
    asked.current++
    setLink(null)
    if (notes.length >= MAX_NOTES) return
    const at = performance.now()
    const n = [...notes, midi]
    const g = notes.length > 0 ? [...gaps, Math.round(Math.min(59_000, at - lastAt.current))] : []
    lastAt.current = at
    give(n, g)
    // Stopped: heard back once, as it will open.
    if (n.length >= MIN_NOTES) timer.current = setTimeout(() => hear(n, g), PLAY_BACK_AFTER_MS)
  }
  // The keys play the pads that show.
  const full = notes.length >= MAX_NOTES
  const play = (tine: number): void => { if (!full) { playTine(LOWEST + tine); note(LOWEST + tine) } }
  useNoteKeys((tine) => { if (!full) { play(tine); light.current?.(tine) } }, fresh || !standing)
  const takeBack = (): void => { quiet(); give(notes.slice(0, -1), gaps.slice(0, -1)) }
  const clear = (): void => { quiet(); give([], []) }

  /** A link given: its song's notes take the place of what was played. Looked up here, so no relay hears which. */
  const fromLink = async (text: string): Promise<void> => {
    setLink(text)
    setMissed(null)
    const turn = ++asked.current
    if (!text.trim()) return
    const id = songIdIn(text)
    const all = id ? await publicSongs() : null
    if (turn !== asked.current) return
    const song = id && all?.get(id)
    if (!song) { setMissed(all?.size === 0 ? NO_SONGS : NO_SONG); return }
    setSongs(melodiesOf(all!))
    setLink(null)
    give(song.notes, song.gaps)
    hear(song.notes, song.gaps)
  }
  const askSong = (): void => {
    quiet()
    asked.current++
    setMissed(null)
    setLink(link === null ? '' : null)
    // The tap is what lets the song be heard once its link is in.
    resumeAudio()
  }

  if (!fresh && standing) {
    const tune = kept?.notes
    return (
      <div className="lock__melody">
        {tune && <MelodyMarks notes={tune} places={tune.length} sounding={playback.index} />}
        <div className="compose__row">
          {tune && <button type="button" className="chest__act" onClick={() => hear(tune, kept?.gaps)}><Volume2 size={12} aria-hidden="true" /> HEAR IT</button>}
          {melodySealing() && <button type="button" className="chest__act" disabled={!playable} onClick={() => { quiet(); setFresh(true); onLock(null) }}>NEW MELODY</button>}
        </div>
      </div>
    )
  }
  const line = link !== null ? missed : holds ? `${tuneLine(holds).risk} ${tuneLine(holds).safer}` : notes.length >= MIN_NOTES && songs.has(melodyText(notes)) ? PUBLIC_LINE : null
  return (
    <div className="lock__melody">
      <div className="lock__melody-head">
        {link === null
          ? <MelodyMarks notes={notes} places={Math.max(WAITING, Math.min(MAX_NOTES, notes.length + 1))} sounding={playback.index} />
          : <input className="lock__melody-link" value={link} onChange={(e) => void fromLink(e.target.value)} placeholder="Song link" aria-label="Song link" autoFocus autoComplete="off" spellCheck={false} />}
        <span className="lock__melody-acts">
          <button type="button" className={`mtool${link !== null ? ' mtool--on' : ''}`} onClick={askSong} aria-pressed={link !== null} aria-label="From a song" title="From a song"><ListMusic size={18} aria-hidden="true" /></button>
          <button type="button" className="mtool" onClick={() => hear(notes, gaps)} disabled={notes.length < MIN_NOTES} aria-label="Hear it" title="Hear it"><Volume2 size={18} aria-hidden="true" /></button>
          <button type="button" className="mtool" onClick={takeBack} disabled={notes.length === 0} aria-label="Take back the last note" title="Take back the last note"><Delete size={18} aria-hidden="true" /></button>
          <button type="button" className="mtool" onClick={clear} disabled={notes.length === 0} aria-label="Clear the notes" title="Clear the notes"><Eraser size={18} aria-hidden="true" /></button>
          {standing && <button type="button" className="chest__act" onClick={() => { quiet(); setNotes([]); setGaps([]); setFresh(false); onLock(standing) }}>KEEP THE OLD ONE</button>}
        </span>
      </div>
      <VoidsirenPads onNote={play} light={light} disabled={full} />
      {/* Always its height, so a line that comes or goes moves nothing. */}
      <span className="lock__melody-line" role="status">{line ?? '\u00a0'}</span>
    </div>
  )
}
