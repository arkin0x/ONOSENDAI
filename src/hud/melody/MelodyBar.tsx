/**
 * MelodyBar.tsx: the music bar OPEN brings up on a chest or a door that opens
 * to a melody (owner, 2026-12-21: "you probably have to click "open" on the
 * chest, and then it will bring up a music bar, indicating you have to play
 * notes"). A row of empty marks says how many notes it wants; the pads play
 * them. No button tries it: once there are enough, the last notes are always
 * tried (lib/melody/tries.ts), so a bad start never has to be cleared.
 *
 * RIGHT: a breath, then the place plays your notes back, lower and wider, and
 * the lid or the door opens on the last one, as OPEN opens any other.
 * WRONG: once you have stopped for a second and a half, the marks fade. One
 * note off or every note off, it looks and sounds the same: the key is all
 * that is ever tested, and nothing here compares notes. A try this device could
 * not make is not a wrong melody, and says so.
 *
 * NOTHING IS SENT. The notes stay in this component; no event, no relay, no
 * room hears them. It only answers where the lock does (store/onSite.ts):
 * step out of its reach and the bar goes away with nothing tried.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { useEscape } from '../../hooks/useEscape'
import { melodyLock, warmMelodyWorker, type MelodyLock } from '../../lib/melody/keyClient'
import { Tries } from '../../lib/melody/tries'
import { ANSWER_AFTER_MS, answerStepMs, playAnswer, playNote } from '../../lib/melody/voice'
import { useCyberspace } from '../../store/useCyberspace'
import { useMelody, type MelodyAt } from '../../store/useMelody'
import { commitMelodies, keptMelody } from '../../store/melodyKept'
import { lightAt } from '../../store/melodyLight'
import { useToast } from '../../store/useToast'
import { ModalClose } from '../ui/ModalClose'
import { MelodyMarks, MelodyPads } from './MelodyPads'
import { playbackTimes, usePlayback } from './usePlayback'

/** How long after the last note a row that opened nothing fades. */
export const FADE_AFTER_MS = 1500
const FADE_MS = 450

export function MelodyBar(): JSX.Element | null {
  const at = useMelody((s) => s.at)
  return at ? <Bar key={at.id} at={at} /> : null
}

function Bar({ at }: { at: MelodyAt }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const [notes, setNotes] = useState<number[]>([])
  const [fading, setFading] = useState(false)
  const [answering, setAnswering] = useState(false)
  const played = useRef<Array<{ midi: number; at: number }>>([])
  const stopped = useRef(false)
  const failed = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playback = usePlayback()
  const count = at.ask.count
  const own = at.mine ? keptMelody(me, at.ask.lock) : null

  // Put away in the middle of the answer, it opens at once: the melody was right.
  const owed = useRef<(() => void) | null>(null)

  const leave = useCallback((): void => {
    if (useMelody.getState().at === at) useMelody.getState().close()
  }, [at])
  const putAway = useCallback((): void => {
    const opening = owed.current !== null
    leave()
    if (!opening) at.back?.()
  }, [leave, at])

  // The row fades only when the hand has stopped and every try is done, however near it was.
  const tries = useRef<Tries<MelodyLock> | null>(null)
  const maybeFade = useCallback((): void => {
    if (!stopped.current || tries.current?.busy) return
    if (failed.current) {
      failed.current = false
      setNotes([])
      useToast.getState().show({ label: 'IT COULD NOT BE TRIED', meta: 'This device could not work out the key. Play it again.', mark: 'build' })
      return
    }
    setNotes((n) => { if (n.length >= count) setFading(true); return n })
  }, [count])
  useEffect(() => {
    if (!fading) return
    const t = setTimeout(() => { setNotes([]); setFading(false) }, FADE_MS)
    return () => clearTimeout(t)
  }, [fading])

  // Opened: the place answers, and the lid goes on its last note.
  const answer = useRef<(made: MelodyLock, tune: number[]) => void>(() => undefined)
  answer.current = (made, tune) => {
    if (timer.current) clearTimeout(timer.current)
    setAnswering(true)
    setFading(false)
    setNotes(tune)
    const heard = played.current
    const from = heard.map((h) => h.midi)
    let start = -1
    for (let i = from.length - tune.length; i >= 0 && start < 0; i--) if (tune.every((n, j) => from[i + j] === n)) start = i
    const gaps = start >= 0 ? tune.slice(1).map((_, i) => Math.round(heard[start + i + 1].at - heard[start + i].at)) : undefined
    const key = { id: `melody:${made.lock.pubkey}`, itemPubkey: made.lock.pubkey, secretHex: made.lock.secretHex }
    // Its key, so it is read again after a reload; its notes too when it is yours. Not kept, it still opens now, and
    // asks for its melody again after a reload (hud/ItemRows.tsx asksMelody).
    void commitMelodies(me, { [made.lock.pubkey]: { key: made.keyHex, salt: at.ask.salt, at: Math.floor(Date.now() / 1000), ...(at.mine ? { notes: tune, ...(gaps ? { gaps } : {}) } : {}) } }).catch(() => undefined)
    const step = answerStepMs(tune.length)
    owed.current = () => { void at.open(key).catch((err: unknown) => useToast.getState().show({ label: 'IT DID NOT OPEN', meta: err instanceof Error ? err.message : String(err), mark: 'build' })) }
    // The bar goes on the last note, and with it the lid (below, as it unmounts).
    playback.start(tune, tune.map((_, i) => ANSWER_AFTER_MS + i * step), (midi, last) => { playAnswer(midi, last); lightAt(at.id, midi) }, leave)
  }

  useEffect(() => {
    warmMelodyWorker()
    const place = at.locationKey()
    // Said once: a place whose key cannot be made here answers no melody.
    place.catch((err: unknown) => {
      useToast.getState().show({ label: 'IT CANNOT BE PLAYED HERE', meta: err instanceof Error ? err.message : String(err), mark: 'build' })
      putAway()
    })
    const t = new Tries<MelodyLock>(
      count,
      async (tune) => {
        const made = await melodyLock(tune, await place, at.ask.salt)
        return made && made.lock.pubkey === at.ask.lock ? made : null
      },
      { opened: (made, tune) => answer.current(made, tune), idle: maybeFade, failed: () => { failed.current = true } },
      at.here,
    )
    tries.current = t
    return () => {
      t.close()
      if (timer.current) clearTimeout(timer.current)
      const open = owed.current
      owed.current = null
      open?.()
    }
    // One bar, one lock: `at` never changes under it (MelodyBar's key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Out of its reach, or another identity: the notes go away.
  useEffect(() => useCyberspace.subscribe((s, was) => {
    if (s.identity.pubkey !== me || ((s.position !== was.position || s.headPlane !== was.headPlane) && !at.here())) leave()
  }), [at, me, leave])
  useEscape('chip', true, putAway)

  const note = (midi: number): void => {
    if (answering) return
    if (!at.here()) { leave(); return }
    playback.stop()
    stopped.current = false
    failed.current = false
    lightAt(at.id, midi)
    played.current = [...played.current, { midi, at: performance.now() }].slice(-count * 4)
    setNotes((n) => [...(fading ? [] : n), midi].slice(-count))
    setFading(false)
    tries.current?.note(midi)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { stopped.current = true; maybeFade() }, FADE_AFTER_MS)
  }
  const hear = (): void => {
    if (!own?.notes) return
    playback.start(own.notes, playbackTimes(own.notes.length, own.gaps), (midi) => { playNote(midi); lightAt(at.id, midi) })
  }

  return (
    <div className="mbar chamfered" role="group" aria-label={`Play ${at.name} open`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="mbar__head">
        <span className="mbar__name">{at.name}</span>
        <MelodyMarks notes={notes} places={count} fading={fading} sounding={answering ? playback.index : null} />
        <span className="mbar__acts">
          {own?.notes && <button className="chest__act mbar__hear" onClick={hear} disabled={answering} title="Your own melody, for you only"><Volume2 size={12} aria-hidden="true" />HEAR IT</button>}
          <ModalClose onClose={putAway} label="Put the notes away" />
        </span>
      </div>
      <MelodyPads onNote={note} lit={playback.lit} disabled={answering} bar />
    </div>
  )
}
