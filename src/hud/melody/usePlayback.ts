/**
 * usePlayback.ts: a melody played back on this device, note by note, with the
 * rhythm it was made in: HEAR IT, the composer's one playback, and the place's
 * answer. Each note is timed from the start, not from the one before, so a
 * busy frame never drags the tune.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { EVEN_MS, MAX_GAP_MS, MIN_GAP_MS } from '../../lib/melody/rhythm'

/** When each note sounds, ms from the first. */
export function playbackTimes(count: number, gaps?: readonly number[] | null): number[] {
  const out = [0]
  for (let i = 1; i < count; i++) {
    const g = gaps && gaps.length === count - 1 ? Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, gaps[i - 1])) : EVEN_MS
    out.push(out[i - 1] + g)
  }
  return out.slice(0, count)
}

/** A note lit as a melody is played back; `n` moves with each one, so the same note twice lights twice. */
export interface Lit { midi: number; n: number }

export interface Playback {
  /** The note sounding now, for the pads. */
  lit: Lit | null
  /** Its place in the melody, for the marks. */
  index: number | null
  playing: boolean
  start: (notes: readonly number[], times: readonly number[], sound: (midi: number, last: boolean) => void, done?: () => void) => void
  stop: () => void
}

export function usePlayback(): Playback {
  const [lit, setLit] = useState<Lit | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([])
  const n = useRef(0)
  const clear = (): void => { for (const t of timers.current) clearTimeout(t); timers.current = [] }
  const stop = useCallback(() => { clear(); setIndex(null); setPlaying(false) }, [])
  const start = useCallback<Playback['start']>((notes, times, sound, done) => {
    clear()
    setPlaying(true)
    notes.forEach((midi, i) => {
      timers.current.push(setTimeout(() => {
        const last = i === notes.length - 1
        sound(midi, last)
        n.current += 1
        setLit({ midi, n: n.current })
        setIndex(i)
        if (last) {
          done?.()
          timers.current.push(setTimeout(() => { setIndex(null); setPlaying(false) }, 500))
        }
      }, times[i] ?? 0))
    })
  }, [])
  useEffect(() => clear, [])
  return { lit, index, playing, start, stop }
}
