/**
 * voice.ts: how the Voidsiren sounds, and when it may.
 *
 * A voice is one object (TineVoice): opened on the page's one audio context (lib/audioContext.ts) into the node it is
 * given, plucked, and closed. Another takes its place with setTineVoice and nothing else changes.
 *
 * It is a sound effect: quiet wherever they are (lib/sfx.ts sfxAllowed: MUTE ALL, Sound effects off, TV, a hidden
 * page), and one of those coming on while it rings ends it. Put away, or GO left, it ends too (hush). Nothing here is
 * sent anywhere.
 */

import { audioContext, wantSound } from '../audioContext'
import { whenRunning } from '../audioWake'
import { sfxAllowed } from '../sfx'
import { FIRST_VOICE } from './firstVoice'
import { firstVoiceAsked } from './item'
import { VOID_VOICE } from './voidVoice'

/** A voice opened: its echo and whatever else every note shares. */
export interface OpenVoice {
  /** Pluck tine `index` (notes.ts) at `when` on the context's clock, `vel` about 0.86 to 1. */
  pluck: (index: number, when: number, vel: number) => void
  /** Fade out within CLOSE_S, then stop and let go of everything. */
  close: () => void
}
export interface TineVoice {
  /** `out` is where it goes out: a voice never reaches past it. */
  open: (ac: AudioContext, out: AudioNode) => OpenVoice
  /** How long the last note and its echo may still be heard, seconds: the voice is let go of after that. */
  tail: number
}
/** How long a voice may take to fade as it is closed, seconds. */
export const CLOSE_S = 0.06
/** How often a ringing voice looks whether it may still be heard, ms. */
const LOOK_MS = 150

const OWN_VOICE: TineVoice = firstVoiceAsked ? FIRST_VOICE : VOID_VOICE
let voice = OWN_VOICE
let open: { ac: AudioContext; v: OpenVoice; until: number } | null = null
let look: ReturnType<typeof setInterval> | null = null
/** Whether it is being played on: then it stays open between notes, so a note after a rest finds everything running. */
let kept = false
/** How many times it has been hushed: a note still waiting for the browser to let sound out is not played after one. */
let hushes = 0

/** Another voice in this one's place; none puts its own back. */
export function setTineVoice(v: TineVoice = OWN_VOICE): void { hush(); voice = v }

const hiddenPage = (): void => { if (!sfxAllowed()) hush() }

function ready(ac: AudioContext): NonNullable<typeof open> {
  if (open && open.ac !== ac) hush()
  if (!open) {
    open = { ac, v: voice.open(ac, ac.destination), until: 0 }
    look = setInterval(() => { if (!sfxAllowed() || (!kept && open && open.until > 0 && open.ac.currentTime > open.until)) hush() }, LOOK_MS)
    if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', hiddenPage)
  }
  return open
}

/** Make the voice ready ahead of the first note, so that note is not late. With no note after all, it is let go of as after one. */
export function wakeVoice(): void {
  if (!sfxAllowed()) return
  try {
    const ac = audioContext()
    if (!ac) return
    if (ac.state !== 'running') wantSound()
    const o = ready(ac)
    o.until = Math.max(o.until, ac.currentTime + voice.tail)
  } catch { /* no audio here */ }
}

/** Open for as long as it is played on; what is returned lets it go again, once its last note has rung out. */
export function keepVoice(): () => void {
  kept = true
  wakeVoice()
  return () => { kept = false }
}

/** Pluck one tine now, or `later` seconds from now (the tines of a strum come one after another). Each note comes a hair different in loudness and time, as a thumb plays it. */
export function pluckTine(index: number, later = 0): void {
  if (!sfxAllowed()) return
  try {
    const ac = audioContext()
    if (!ac) return
    if (ac.state !== 'running') wantSound()
    const asked = hushes
    whenRunning(ac, (c, t0) => {
      const o = ready(c)
      o.until = t0 + later + voice.tail
      o.v.pluck(index, t0 + 0.004 + later + Math.random() * 0.004, 0.86 + Math.random() * 0.12)
    }, { still: () => asked === hushes && sfxAllowed() })
  } catch { /* no audio here */ }
}

/** Quiet at once: faded, stopped and let go of. */
export function hush(): void {
  hushes++
  if (look !== null) { clearInterval(look); look = null }
  if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', hiddenPage)
  const was = open
  open = null
  try { was?.v.close() } catch { /* already gone */ }
}

/** Whether a voice is open. */
export const voiceOpen = (): boolean => open !== null
