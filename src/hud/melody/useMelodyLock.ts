/**
 * useMelodyLock.ts: what happens at a chest or a door that opens to a melody while it is played, however it is shown:
 * the Voidsiren raised in front of it (terrain/voidsiren/HeldVoidsiren.tsx), or the plain bar (MelodyBar.tsx).
 *
 * No button tries it: once there are enough notes, the last ones are always tried (lib/melody/tries.ts), so a bad start
 * never has to be cleared.
 *
 * RIGHT: a breath, then the place plays your notes back, lower and wider, in the time they were made in, and the lid or
 * the door opens on the last one, as OPEN opens any other. It is yours from the moment the melody is right: put away in
 * the middle of the answer it opens at once, and a page closed then finds it open the next time.
 * WRONG: once you have stopped for a second and a half, the marks fade. One note off or every note off, it looks and
 * sounds the same: the key is all that is ever tested, and nothing here compares notes. A try this device could not
 * make is not a wrong melody, and says so.
 *
 * NOTHING IS SENT. The notes stay in this component; no event, no relay, no room hears them. It only answers where the
 * lock does (store/onSite.ts): step out of its reach and the notes go away with nothing tried.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { melodyLock, warmMelodyWorker, type MelodyLock } from '../../lib/melody/keyClient'
import { lockOfHex } from '../../lib/locks'
import { Tries } from '../../lib/melody/tries'
import { ANSWER_AFTER_MS, answerStepMs } from '../../lib/melody/voice'
import { useCyberspace } from '../../store/useCyberspace'
import { useMelody, type MelodyAt } from '../../store/useMelody'
import { commitMelodies, keptMelody } from '../../store/melodyKept'
import { lightAt } from '../../store/melodyLight'
import { keepOpened } from '../../store/useOpenedChests'
import { useToast } from '../../store/useToast'
import { useTines } from './tines'
import { playbackTimes, usePlayback, type Lit } from './usePlayback'

/** How long after the last note a row that opened nothing fades. */
export const FADE_AFTER_MS = 1500
const FADE_MS = 450

/** `play`: notes are being tried. Then, once it is right: `answer`, it plays them back; `hold`, it is open; `over`, it goes away. */
export type MelodyPhase = 'play' | 'answer' | 'hold' | 'over'

/** What whoever shows it does with each note played back, and how long it stays once the place has opened, ms. */
export interface MelodyShow {
  hear: (midi: number) => void
  answer: (midi: number, last: boolean, tune: readonly number[]) => void
  hold: number
  over: number
}

export interface MelodyPlayed {
  notes: readonly number[]
  fading: boolean
  phase: MelodyPhase
  /** The note played back now, and its place in the row. */
  lit: Lit | null
  index: number | null
  /** One note played. */
  note: (midi: number) => void
  /** Its maker's: the melody heard again. */
  hear: (() => void) | null
  /** The rest of the answer passed over: it opens now. */
  skip: () => void
  putAway: () => void
}

/** The time between its notes as it lies inside, for whoever holds its key. */
const rhythmKept = (at: MelodyAt, key: string | undefined): number[] | null => { const lock = key && lockOfHex(key); return lock ? at.rhythm?.(lock.secretHex) ?? null : null }

export function useMelodyLock(at: MelodyAt, show: MelodyShow): MelodyPlayed {
  const me = useCyberspace((s) => s.identity.pubkey)
  const [notes, setNotes] = useState<number[]>([])
  const [fading, setFading] = useState(false)
  const [phase, setPhase] = useState<MelodyPhase>('play')
  const played = useRef<Array<{ midi: number; at: number }>>([])
  const stopped = useRef(false)
  const failed = useRef(false)
  const right = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const after = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playback = usePlayback()
  const count = at.ask.count
  const own = at.mine ? keptMelody(me, at.ask.lock) : null
  const how = useRef(show)
  how.current = show
  useTines()

  // The melody was right and the place is not open yet: whatever happens to the notes, it opens.
  const owed = useRef<(() => void) | null>(null)
  const openNow = useCallback((): void => { const open = owed.current; owed.current = null; open?.() }, [])

  const leave = useCallback((): void => {
    if (useMelody.getState().at === at) useMelody.getState().close()
  }, [at])
  const putAway = useCallback((): void => {
    leave()
    if (!right.current) at.back?.()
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

  const goAway = useCallback((): void => {
    if (after.current) clearTimeout(after.current)
    if (how.current.over <= 0) { leave(); return }
    setPhase('over')
    after.current = setTimeout(leave, how.current.over)
  }, [leave])

  // Opened: the place answers, and the lid goes on its last note.
  const answer = useRef<(made: MelodyLock, tune: number[]) => void>(() => undefined)
  answer.current = (made, tune) => {
    if (timer.current) clearTimeout(timer.current)
    right.current = true
    setPhase('answer')
    setFading(false)
    setNotes(tune)
    const heard = played.current
    const from = heard.map((h) => h.midi)
    let start = -1
    for (let i = from.length - tune.length; i >= 0 && start < 0; i--) if (tune.every((n, j) => from[i + j] === n)) start = i
    // In the time its maker played it in: as this device kept it, else as it lies inside. A lock without one: even steps.
    const known = (own?.notes && own.gaps) || at.rhythm?.(made.lock.secretHex) || null
    const gaps = known ?? (start >= 0 ? tune.slice(1).map((_, i) => Math.round(heard[start + i + 1].at - heard[start + i].at)) : undefined)
    const key = { id: `melody:${made.lock.pubkey}`, itemPubkey: made.lock.pubkey, secretHex: made.lock.secretHex }
    // Its key, so it is read again after a reload; its notes too when it is yours. Not kept, it still opens now, and
    // asks for its melody again after a reload (hud/ItemRows.tsx asksMelody).
    void commitMelodies(me, { [made.lock.pubkey]: { key: made.keyHex, salt: at.ask.salt, at: Math.floor(Date.now() / 1000), ...(at.mine ? { notes: tune, ...(gaps ? { gaps } : {}) } : {}) } }).catch(() => undefined)
    owed.current = () => { void at.open(key).catch((err: unknown) => useToast.getState().show({ label: 'IT DID NOT OPEN', meta: err instanceof Error ? err.message : String(err), mark: 'build' })) }
    // A page closed before the last note finds it open the next time; a door only with its room's key, or it would stand
    // open with nothing behind it. Not kept: it asks for its melody again.
    if (at.keep) void at.keep(made.lock.secretHex).then(() => keepOpened(me, at.id, at.ask.lock)).catch(() => undefined)
    else keepOpened(me, at.id, at.ask.lock)
    const step = answerStepMs(tune.length)
    const times = known ? playbackTimes(tune.length, known) : tune.map((_, i) => i * step)
    playback.start(tune, times.map((t) => ANSWER_AFTER_MS + t), (midi, last) => { lightAt(at.id, midi); how.current.answer(midi, last, tune) }, () => {
      openNow()
      if (how.current.hold <= 0) { goAway(); return }
      setPhase('hold')
      after.current = setTimeout(goAway, how.current.hold)
    })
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
      if (after.current) clearTimeout(after.current)
      openNow()
    }
    // One row, one lock: `at` never changes under it (it is keyed by its lock).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Out of its reach, or another identity: the notes go away.
  useEffect(() => useCyberspace.subscribe((s, was) => {
    if (s.identity.pubkey !== me || ((s.position !== was.position || s.headPlane !== was.headPlane) && !at.here())) leave()
  }), [at, me, leave])

  const note = (midi: number): void => {
    if (right.current) return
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
  const tune = own?.notes
  const hear = tune ? (): void => {
    if (!right.current) playback.start(tune, playbackTimes(tune.length, own?.gaps ?? rhythmKept(at, own?.key)), (midi) => { lightAt(at.id, midi); how.current.hear(midi) })
  } : null
  const skip = (): void => {
    if (!right.current || phase === 'over') return
    playback.stop()
    openNow()
    goAway()
  }
  return { notes, fading, phase, lit: playback.lit, index: playback.index, note, hear, skip, putAway }
}
