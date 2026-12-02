/**
 * useHiddenAudio.ts: every sound a hidden audio item makes, and what is
 * playing (DECK-0007; arkinox's rulings of 2026-10-23).
 *
 * One place for all of it, so the card's PLAY, the world's sources and the
 * NOW PLAYING list read and drive the same voices. A voice is a decrypted
 * file (lib/audioFile openAudio) in an audio element, sent into the one
 * audio context (lib/audioContext) through three.js: a card's PLAY through a
 * plain THREE.Audio, the file as it is; a source in the world through a
 * THREE.PositionalAudio placed at the item in the scene, its distance
 * fading turned off (rolloff 0), because how loud it is comes from the
 * region's fade (lib/audioWorld), set on its gain. The listener is three's
 * AudioListener, put where the camera is (scene/HiddenAudio), told only what
 * moved and never by ramps (lib/audioPlace).
 *
 * A voice the browser will not let play waits (phase `waiting`): the
 * context is still held back, or (Safari, iOS above all) the element may
 * only start inside a tap. TAP FOR SOUND says so, and the next tap or key
 * anywhere calls every waiting voice's play inside that gesture
 * (letSoundOut). A voice a call or the lock screen paused waits the same
 * way. A world voice that fails is not tried again at once: it waits out a
 * growing pause (worldFailed), so a dead or hostile URL is not fetched over
 * and over by everyone standing there.
 *
 * Where there is no Web Audio at all, a card still plays its file through
 * the element alone, and nothing sounds in the world.
 */

import { create } from 'zustand'
import { Audio as ThreeAudio, AudioContext as ThreeAudioContext, AudioListener, PositionalAudio, Vector3, type Camera } from 'three'
import { sendListener, sendSource, sentRecord, type ListenerLike, type PannerLike, type Sent } from '../lib/audioPlace'
import { openAudio } from '../lib/audioFile'
import { audioFileName, type AudioItem } from '../lib/audioItem'
import { audioContext, audioRunning, onAudioContext, resumeAudio, setAudioSession, wantSound } from '../lib/audioContext'
import { hidesThing } from '../lib/muteList'
import { useMutes } from './useMutes'
import { useCyberspace } from './useCyberspace'
import { duckMusic } from './useTvMusic'
import { trackSilenced, useSoundMutes } from './useSoundMutes'
import { DUCKED } from '../lib/audioWorld'
import { useMessagesRead } from './useMessagesRead'
import { clearNearbyNew } from './nearbyNew'

export type AudioPhase = 'loading' | 'waiting' | 'playing' | 'error'
export type VoiceMode = 'card' | 'world'

export interface AudioEntry {
  phase: AudioPhase
  title: string
  mode: VoiceMode
  /** The world item this is the sound of. */
  itemKey: string
  /**
   * The track, as NOW PLAYING mutes it: the item's lineage id, which a move
   * or an EDIT keeps (store/useSoundMutes). Absent: only MUTE ALL reaches it.
   */
  trackId?: string
  /** Why it failed, for the card. */
  error?: string
}

interface HiddenAudioState {
  /** By voice key (cardKey, worldKey). Absent: silent. */
  entries: Record<string, AudioEntry>
}

export const useHiddenAudio = create<HiddenAudioState>(() => ({ entries: {} }))

/** The voice of an item's card PLAY. */
export const cardKey = (itemKey: string): string => `card:${itemKey}`
/** The voice of an item sounding where it is hidden. */
export const worldKey = (itemKey: string): string => `world:${itemKey}`

interface Voice {
  /** The element a streamed voice plays from; absent for a file decoded whole (a short world file). */
  el?: HTMLAudioElement
  url?: string
  node: ThreeAudio<GainNode | PannerNode> | null
  /** Try to play now; inside a gesture where a browser asks for one. */
  play: () => void
  /** Hold it where it is, to pick up there. */
  pause: () => void
  /** What NOW PLAYING mutes it by (AudioEntry trackId). */
  trackId?: string
  /** Where its panner was last told it is (lib/audioPlace sendSource); a world voice's. */
  placed?: Sent
  /** The level its gain was last eased toward: the same level is not scheduled again (setWorldGain). */
  aimed?: number
}

const voices = new Map<string, Voice>()

/** What the mute list is asked about a voice's item (useShards muteSubject). */
export interface MuteSubject { authors: readonly (string | null | undefined)[]; ids: readonly (string | null | undefined)[]; mine?: boolean }
/** Each voice's item, as the mute list would be asked about it. */
const subjects = new Map<string, MuteSubject>()

/**
 * Stop every voice whose item the mute list now hides: a mute or a block
 * made anywhere (an avatar card, the BLOCKED list, another device's list
 * arriving) silences what already plays, and NOW PLAYING drops it. World
 * voices would stop at the scene's next tick anyway, since muted items leave
 * the world (useShards worldItems); a card's PLAY has no tick, so this is
 * what stops it.
 */
export function stopMutedVoices(): string[] {
  const muted = useMutes.getState().muted
  const me = useCyberspace.getState().identity.pubkey
  const stopped: string[] = []
  for (const [key, who] of [...subjects]) {
    if (!hidesThing(muted, who, me)) continue
    stopVoice(key)
    stopped.push(key)
  }
  return stopped
}

const offMutes = useMutes.subscribe((s, prev) => { if (s.muted !== prev.muted) stopMutedVoices() })

/**
 * NOW PLAYING's mutes, on the gain (store/useSoundMutes). A muted voice is
 * never stopped: it plays on, silent, so it still raises NOW PLAYING and
 * stays listed there, and unmuting it is heard from where it now is. The
 * gain eases, so neither way is a click. Where there is no Web Audio (a
 * card on the element alone) the element itself is muted.
 */
function muteFactor(trackId: string | undefined): number {
  return trackSilenced(trackId) ? 0 : 1
}

/** How loud a voice's gain should be: a world voice's region fade, a card's full, times its mute. */
function voiceLevel(key: string, v: Voice): number {
  const base = key.startsWith('world:') ? Math.max(0, Math.min(1, pendingGain.get(key) ?? 0)) : 1
  return base * muteFactor(v.trackId)
}

function applyMute(key: string, v: Voice): void {
  const ctx = audioContext()
  if (v.node && ctx) {
    v.aimed = voiceLevel(key, v)
    v.node.gain.gain.setTargetAtTime(v.aimed, ctx.currentTime, 0.08)
  } else if (v.el && !v.node) v.el.muted = trackSilenced(v.trackId)
}

/** A voice's first level, set at once rather than eased from full: a muted one never sounds for a moment. */
function startLevel(node: ThreeAudio<GainNode | PannerNode>, level: number): void {
  const ctx = audioContext()
  if (ctx) node.gain.gain.setValueAtTime(level, ctx.currentTime)
  else node.setVolume(level)
}

/**
 * What waits for a voice to be heard, by voice key: a once-trigger's
 * onStarted, held while its track is silent (muted, MUTE ALL, or the
 * switches not read yet), so a one-shot never spends its one play unheard
 * (lib/audioWorld planWorld keeps the same rule for a tap). It runs the
 * moment the voice sounds and is heard; a voice stopped first drops it, and
 * the trigger is left for the next entry.
 */
const awaitingHeard = new Map<string, () => void>()

/** Run each held onStarted whose voice now sounds and is heard. */
function flushHeard(): void {
  if (awaitingHeard.size === 0) return
  const entries = useHiddenAudio.getState().entries
  for (const [key, run] of [...awaitingHeard]) {
    const e = entries[key]
    if (!e || !entryHeard(e)) continue
    awaitingHeard.delete(key)
    run()
  }
}

/** A voice's onStarted, held until it is heard (awaitingHeard). */
function onceHeard(key: string, run: (() => void) | undefined): (() => void) | undefined {
  if (!run) return undefined
  return () => { awaitingHeard.set(key, run); flushHeard() }
}

/** Every voice follows a change of the mutes at once, and TV's ducking with them. */
export function applySoundMutes(): void {
  for (const [key, v] of voices) applyMute(key, v)
  duckFor()
  flushHeard()
}

const offSoundMutes = useSoundMutes.subscribe((s, prev) => {
  if (s.tracks !== prev.tracks || s.master !== prev.master || s.ready !== prev.ready) applySoundMutes()
})

/** Whether a voice is heard, by its entry: sounding and not muted. */
export function entryHeard(e: AudioEntry): boolean {
  return e.phase === 'playing' && !trackSilenced(e.trackId)
}

/** Voices waiting to be let out: their play, to be called inside a tap. */
const waitingPlays = new Set<string>()
let gestureOff: (() => void) | null = null

/** What a tap on a field is for: typing, not sound. */
function onField(e: Event): boolean {
  const t = e.target as { closest?: (s: string) => unknown } | null
  return typeof t?.closest === 'function' && t.closest('input, select, textarea') !== null
}

/** Listen for the next tap or key while anything waits; stop once nothing does. */
function armGesture(): void {
  if (waitingPlays.size === 0) { gestureOff?.(); return }
  if (gestureOff || typeof window === 'undefined') return
  const go = (e: Event): void => { if (!onField(e)) letSoundOut() }
  const kinds = ['pointerup', 'touchend', 'click', 'keydown'] as const
  for (const k of kinds) window.addEventListener(k, go, { capture: true })
  gestureOff = () => {
    for (const k of kinds) window.removeEventListener(k, go, { capture: true })
    gestureOff = null
  }
}

/** A voice waits for a tap: TAP FOR SOUND counts it, and the next tap plays it. */
function waitForTap(key: string): void {
  const e = useHiddenAudio.getState().entries[key]
  if (e && e.phase !== 'waiting') setEntry(key, { ...e, phase: 'waiting' })
  waitingPlays.add(key)
  wantSound()
  armGesture()
}

/**
 * Let sound out, from inside a tap (TAP FOR SOUND, or any tap while
 * something waits): resume the context, and call every waiting voice's play
 * in the same gesture, as Safari asks.
 */
export function letSoundOut(): void {
  resumeAudio()
  for (const key of [...waitingPlays]) voices.get(key)?.play()
}

/**
 * Voices follow the context: one that sounded when the browser (or the
 * phone, for a call or the lock screen) suspended sound waits again; when
 * sound is back, every waiting voice is tried, and one still refused waits
 * on for a tap.
 */
export function syncVoicePhases(): void {
  if (!audioRunning()) {
    for (const key of voices.keys()) {
      const e = useHiddenAudio.getState().entries[key]
      // Paused where it is, so a one-shot does not run on unheard and is not over when sound is back.
      if (e?.phase === 'playing') { voices.get(key)?.pause(); waitForTap(key) }
    }
    return
  }
  for (const key of [...waitingPlays]) voices.get(key)?.play()
}

/** Safari's session follows what plays: `playback` while any hidden audio sounds, `auto` otherwise. */
const offSession = useHiddenAudio.subscribe((s) => {
  setAudioSession(Object.values(s.entries).some((e) => e.phase === 'playing') ? 'playback' : 'auto')
})

const offContext = onAudioContext(syncVoicePhases)
// A reload in development leaves no second subscription behind.
if (import.meta.hot) import.meta.hot.dispose(() => { offMutes(); offSoundMutes(); offContext(); offSession(); gestureOff?.() })
/** Changes on every start and stop of a key: what an answer for an older one is ignored by. */
const sessions = new Map<string, number>()

function setEntry(key: string, entry: AudioEntry | null): void {
  const was = useHiddenAudio.getState().entries[key]
  const entries = { ...useHiddenAudio.getState().entries }
  if (entry) entries[key] = entry
  else delete entries[key]
  useHiddenAudio.setState({ entries })
  if (entry && entryHeard(entry) && was?.phase !== 'playing') soundHeard(entry)
}

/**
 * A sound heard, from its card or where it is hidden, whatever the Spatial
 * Audio switch shows: it is READ in the world, as a letter opened is
 * (store/useMessagesRead, by its track, the item's lineage), and no longer
 * NEW on NEARBY's +N (store/nearbyNew; owner ruling, 2026-11-27: read and new
 * states on every hidden thing). A track muted in NOW PLAYING is not heard.
 */
function soundHeard(entry: AudioEntry): void {
  try {
    useMessagesRead.getState().markRead(entry.trackId || entry.itemKey)
    const me = useCyberspace.getState().identity.pubkey
    if (me) clearNearbyNew(me, [entry.itemKey])
  } catch { /* the record is a nicety; a sound plays whatever it says */ }
}

let listener: AudioListener | null = null

/** three's listener, on the shared context, made once; null where there is no Web Audio. */
export function audioListener(): AudioListener | null {
  if (listener) return listener
  const ctx = audioContext()
  if (!ctx) return null
  try {
    ThreeAudioContext.setContext(ctx)
    listener = new AudioListener()
  } catch {
    listener = null
  }
  return listener
}

/** What the ears were last told (lib/audioPlace), for the listener made with it. */
let heard: { of: AudioListener; sent: Sent } | null = null
const fwd = new Vector3()
const upward = new Vector3()

/**
 * Put the ears where the camera is, facing where it faces: asked every frame
 * (scene/HiddenAudio), sent only when it moved, as plain values, never three's
 * per-frame ramps (lib/audioPlace, why).
 */
export function moveListener(camera: Camera): void {
  const l = listener
  if (!l) return
  if (heard?.of !== l) heard = { of: l, sent: sentRecord(9) }
  fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
  upward.set(0, 1, 0).applyQuaternion(camera.quaternion)
  const p = camera.position
  sendListener(l.context.listener as unknown as ListenerLike, heard.sent, [p.x, p.y, p.z], [fwd.x, fwd.y, fwd.z], [upward.x, upward.y, upward.z])
}

function release(key: string): void {
  waitingPlays.delete(key)
  awaitingHeard.delete(key)
  armGesture()
  const an = analysers.get(key)
  if (an) { analysers.delete(key); try { an.node.disconnect() } catch { /* already apart */ } }
  const v = voices.get(key)
  if (!v) return
  voices.delete(key)
  v.el?.pause()
  // A file decoded whole plays from a buffer source, stopped here.
  try { if (!v.el && v.node?.isPlaying) v.node.stop() } catch { /* already stopped */ }
  // three's disconnect parts the source only; its gain (and a panner) stay
  // wired to the listener, so they are parted too, or every voice leaves
  // live nodes in the graph.
  try { v.node?.disconnect() } catch { /* already apart */ }
  try { (v.node?.getOutput() as AudioNode | undefined)?.disconnect() } catch { /* already apart */ }
  try { v.node?.gain.disconnect() } catch { /* already apart */ }
  if (v.el) {
    v.el.removeAttribute('src')
    v.el.load()
  }
  if (v.url) URL.revokeObjectURL(v.url)
}

/** Whether a voice is sounding, or about to. */
export function isPlaying(key: string): boolean {
  const e = useHiddenAudio.getState().entries[key]
  return e?.phase === 'playing' || e?.phase === 'loading' || e?.phase === 'waiting'
}

/** Stop a voice, and forget it. */
export function stopVoice(key: string): void {
  sessions.set(key, (sessions.get(key) ?? 0) + 1)
  subjects.delete(key)
  startAt.delete(key)
  if (key.startsWith('world:')) { pendingGain.delete(key); pendingPlace.delete(key) }
  release(key)
  setEntry(key, null)
}

/** Stop an item's card PLAY. */
export function stopAudio(itemKey: string): void {
  stopVoice(cardKey(itemKey))
}

/**
 * Where an item's card PLAY is in its file and how long the file is, in
 * seconds (the card's waveform scrubber reads it each frame while it plays);
 * null when nothing plays from the card. A length not known yet is 0.
 */
export function cardTime(itemKey: string): { at: number; duration: number } | null {
  const el = voices.get(cardKey(itemKey))?.el
  if (!el) return null
  return { at: Number.isFinite(el.currentTime) ? el.currentTime : 0, duration: Number.isFinite(el.duration) ? el.duration : 0 }
}

/** Where a card PLAY not yet started begins (seekCard before playAudio), by voice key. */
const startAt = new Map<string, number>()

/**
 * Move an item's card PLAY to `seconds` into its file: at once while it
 * plays, or, with nothing playing from the card, where the next PLAY starts
 * (the scrubber tapped before PLAY). True when a playing file moved.
 */
export function seekCard(itemKey: string, seconds: number): boolean {
  const key = cardKey(itemKey)
  const at = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const el = voices.get(key)?.el
  if (el) {
    try { el.currentTime = at } catch { /* not seekable yet: it plays on from where it is */ }
    return true
  }
  startAt.set(key, at)
  return false
}

function failWith(err: unknown): string {
  const name = (err as { name?: string })?.name
  if (name === 'NotAllowedError') return 'The browser held the sound back. Tap PLAY again.'
  if (name === 'NotSupportedError') return 'This browser cannot play this kind of file. DOWNLOAD it instead.'
  return err instanceof Error && err.message ? err.message : 'The file could not be played.'
}

/**
 * An element for a file, wired to end and fail as one voice. A world
 * voice's element that fails, at any moment (a file this browser cannot
 * decode fails as it loads, even while the voice waits for a tap), is a
 * failure of the item and waits out its pause (worldFailure).
 */
function element(key: string, mine: number, url: string, loop: boolean, title: string, mode: VoiceMode, itemKey: string, onEnded: () => void, trackId?: string): HTMLAudioElement {
  const el = new Audio()
  el.loop = loop
  el.preload = 'auto'
  el.src = url
  el.addEventListener('ended', () => { if (sessions.get(key) === mine) onEnded() })
  el.addEventListener('error', () => {
    if (sessions.get(key) !== mine) return
    if (mode === 'world') { worldFailure(itemKey, new Error('This browser cannot play this kind of file.')); return }
    release(key)
    setEntry(key, { phase: 'error', title, mode, itemKey, trackId, error: 'This browser cannot play this kind of file. DOWNLOAD it instead.' })
  })
  return el
}

/**
 * A voice's play: start the element (inside a tap when called from one),
 * then it sounds; refused for want of a tap, it waits for one; anything
 * else is a failure. `onStarted` runs the first time it really sounds.
 */
function playerOf(key: string, mine: number, el: HTMLAudioElement, entry: Omit<AudioEntry, 'phase'>, routed: boolean, onStarted: (() => void) | undefined, onFailed: (err: unknown) => void): () => void {
  let started = false
  return () => {
    if (sessions.get(key) !== mine) return
    let p: Promise<void>
    try { p = el.play() } catch (err) { onFailed(err); return }
    void Promise.resolve(p).then(() => {
      if (sessions.get(key) !== mine) return
      waitingPlays.delete(key)
      armGesture()
      // An element playing into a context the browser still holds back is not
      // heard: it is paused where it is, and picks up there when sound is back.
      if (routed && !audioRunning()) { el.pause(); waitForTap(key); return }
      setEntry(key, { ...entry, phase: 'playing' })
      // It sounds: whatever failed before is forgiven.
      if (entry.mode === 'world') failures.delete(entry.itemKey)
      if (!started) { started = true; onStarted?.() }
    }, (err: unknown) => {
      if (sessions.get(key) !== mine) return
      if ((err as { name?: string })?.name === 'NotAllowedError') { waitForTap(key); return }
      onFailed(err)
    })
  }
}

/**
 * Play an item from its card, from a tap: the file as it is, not placed in
 * space. Its file is fetched and decrypted the first time; a play already
 * going is started over. It plays on when the card closes; NOW PLAYING
 * stops it.
 */
export async function playAudio(itemKey: string, audio: AudioItem, who?: MuteSubject, trackId?: string): Promise<void> {
  if (typeof Audio === 'undefined') return
  const key = cardKey(itemKey)
  const mine = (sessions.get(key) ?? 0) + 1
  sessions.set(key, mine)
  release(key)
  if (who) subjects.set(key, who)
  // In the tap itself, before any await: the browser lets sound out now.
  const l = audioListener()
  resumeAudio()
  setEntry(key, { phase: 'loading', title: audio.title, mode: 'card', itemKey, trackId })
  try {
    const blob = await openAudio(audio)
    if (sessions.get(key) !== mine) return
    const url = URL.createObjectURL(blob)
    const el = element(key, mine, url, audio.loop, audio.title, 'card', itemKey, () => stopVoice(key), trackId)
    // The scrubber tapped before PLAY: it starts there.
    const from = startAt.get(key)
    startAt.delete(key)
    if (from) { try { el.currentTime = from } catch { /* starts at the top */ } }
    let node: ThreeAudio<GainNode> | null = null
    if (l) {
      try {
        node = new ThreeAudio(l)
        node.setMediaElementSource(el)
        // Muted from its first sound when its track is (store/useSoundMutes).
        startLevel(node, muteFactor(trackId))
      } catch { node = null }
    }
    if (!node) el.muted = trackSilenced(trackId)
    const entry = { title: audio.title, mode: 'card' as const, itemKey, trackId }
    const play = playerOf(key, mine, el, entry, node !== null, undefined, (err) => {
      release(key)
      setEntry(key, { ...entry, phase: 'error', error: failWith(err) })
    })
    voices.set(key, { el, url, node, play, pause: () => el.pause(), trackId })
    play()
  } catch (err) {
    if (sessions.get(key) !== mine) return
    // A scrub before this PLAY is not kept for the next: the card shows the top again.
    startAt.delete(key)
    release(key)
    setEntry(key, { phase: 'error', title: audio.title, mode: 'card', itemKey, trackId, error: failWith(err) })
  }
}

/**
 * Start an item sounding where it is hidden: a positional voice, silent
 * until its gain is set (setWorldGain). It waits for the browser to let
 * sound out if it must. `onStarted` runs once it really sounds and is heard:
 * a one-shot's once-trigger is marked fired then, not when it would have
 * been heard, and not while its track is muted (awaitingHeard).
 */
export async function startWorld(itemKey: string, audio: AudioItem, onStarted?: () => void, who?: MuteSubject, trackId?: string): Promise<void> {
  if (typeof Audio === 'undefined') return
  const l = audioListener()
  if (!l) return
  const key = worldKey(itemKey)
  const mine = (sessions.get(key) ?? 0) + 1
  sessions.set(key, mine)
  release(key)
  if (who) subjects.set(key, who)
  // Run when it sounds and is heard, not merely when it sounds (awaitingHeard).
  onStarted = onceHeard(key, onStarted)
  setEntry(key, { phase: 'loading', title: audio.title, mode: 'world', itemKey, trackId })
  try {
    const blob = await openAudio(audio)
    if (sessions.get(key) !== mine) return
    // A short loop is decoded whole and played from a buffer: no gap at its
    // seam, and a buffer needs no tap of its own once sound is out. Short by
    // a size whose worst case is bounded (DECODE_WHOLE_BYTES): no header can
    // be trusted to say how long a file is (review of #468).
    const buffer = audio.loop && blob.size <= DECODE_WHOLE_WAV_BYTES && decodeWholeOk(new Uint8Array(await blob.arrayBuffer()), blob.size, audioContext()?.sampleRate || 48_000) ? await shortLoopBuffer(blob) : null
    if (sessions.get(key) !== mine) return
    if (buffer) {
      const node = new PositionalAudio(l)
      node.setRolloffFactor(0)
      node.setBuffer(buffer)
      node.setLoop(audio.loop)
      startLevel(node, (pendingGain.get(key) ?? 0) * muteFactor(trackId))
      // A one-shot that reaches its end is let go, as an element's 'ended' does.
      const ended = node.onEnded.bind(node)
      node.onEnded = () => { ended(); if (sessions.get(key) === mine) stopVoice(key) }
      const entry = { title: audio.title, mode: 'world' as const, itemKey, trackId }
      let started = false
      const play = (): void => {
        if (sessions.get(key) !== mine) return
        if (!audioRunning()) { waitForTap(key); return }
        if (!node.isPlaying) node.play()
        waitingPlays.delete(key)
        armGesture()
        setEntry(key, { ...entry, phase: 'playing' })
        failures.delete(itemKey)
        if (!started) { started = true; onStarted?.() }
      }
      voices.set(key, { node, play, pause: () => { if (node.isPlaying) node.pause() }, trackId, placed: placedAt(key, node) })
      if (audioRunning()) play()
      else waitForTap(key)
      return
    }
    const url = URL.createObjectURL(blob)
    let el: HTMLAudioElement
    let node: PositionalAudio
    try {
      el = element(key, mine, url, audio.loop, audio.title, 'world', itemKey, () => stopVoice(key), trackId)
      node = new PositionalAudio(l)
      // How loud is the region's fade, on the gain; the panner only places it.
      node.setRolloffFactor(0)
      node.setMediaElementSource(el)
      startLevel(node, (pendingGain.get(key) ?? 0) * muteFactor(trackId))
    } catch (err) {
      URL.revokeObjectURL(url)
      throw err
    }
    const entry = { title: audio.title, mode: 'world' as const, itemKey, trackId }
    const play = playerOf(key, mine, el, entry, true, onStarted, (err) => worldFailure(itemKey, err))
    voices.set(key, { el, url, node, play, pause: () => el.pause(), trackId, placed: placedAt(key, node) })
    if (audioRunning()) play()
    else waitForTap(key)
  } catch (err) {
    if (sessions.get(key) !== mine) return
    worldFailure(itemKey, err)
  }
}

/**
 * When a loop is decoded whole: only when its file (decrypted) is at most
 * DECODE_WHOLE_BYTES, or DECODE_WHOLE_WAV_BYTES for uncompressed WAV by its
 * own bytes (decodeWholeOk, isPcmWav; never by the `m` tag). Nothing in a file can be trusted to say how long it
 * is (a hider writes the headers), and decodeAudioData allocates the whole
 * buffer before anything can refuse it, so the bound is the file's size
 * against the lowest bitrate a decoder plays: 64 KB at 6 kbps (Opus's floor;
 * MP3's is 8) is about 87 s, which at 48 kHz in stereo float is about
 * 33 MB. That is the most one decoded loop can hold, and at most MAX_VOICES
 * sound at once. A loop that size at an ordinary bitrate is a few seconds:
 * the water trickles and drones it is for. Longer loops stream, with a small
 * seam where they wrap. After decoding, more than two channels or more than
 * DECODE_WHOLE_MAX_PCM bytes is still let go and streamed.
 */
export const DECODE_WHOLE_BYTES = 64 * 1024
/** An uncompressed WAV up to this size is decoded whole when its exact decoded size, read from its own `fmt ` and `data` chunks, fits the budget. */
export const DECODE_WHOLE_WAV_BYTES = 1024 * 1024
export const DECODE_WHOLE_MAX_PCM = 40 * 1024 * 1024

/**
 * How many bytes an uncompressed WAV decodes to on a context running at
 * `ctxRate`, read from its own bytes (never the `m` tag a hider writes):
 * a RIFF/WAVE file whose `fmt ` chunk says PCM (1) or float (3), at 8 to
 * 192 kHz, 1 or 2 channels, 8 to 32 bits, with its `data` size. Its
 * samples are its data, so this is exact: frames, resampled to the
 * context's rate, by its channels, 4 bytes each. Null when it is not such
 * a file (MP3 wrapped in WAV, 0x55, is not), or says anything out of range.
 */
export function wavDecodedBytes(b: Uint8Array, ctxRate: number): number | null {
  const ascii = (at: number, t: string): boolean => [...t].every((c, k) => b[at + k] === c.charCodeAt(0))
  const u16 = (at: number): number => b[at] | (b[at + 1] << 8)
  const u32 = (at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0
  if (b.length < 20 || !ascii(0, 'RIFF') || !ascii(8, 'WAVE')) return null
  let fmt: { channels: number; rate: number; bits: number } | null = null
  for (let at = 12; at + 8 <= b.length;) {
    const size = u32(at + 4)
    if (ascii(at, 'fmt ')) {
      if (at + 24 > b.length) return null
      const format = u16(at + 8)
      const channels = u16(at + 10)
      const rate = u32(at + 12)
      const bits = u16(at + 22)
      if ((format !== 1 && format !== 3) || channels < 1 || channels > 2 || rate < 8000 || rate > 192_000 || ![8, 16, 24, 32].includes(bits)) return null
      fmt = { channels, rate, bits }
    } else if (ascii(at, 'data')) {
      if (!fmt) return null
      // Whatever the chunk claims (a decoder may read a size of 0, or any
      // size, to the end of the file), the most that can decode is every
      // byte left in the file: the bound is taken from that.
      void size
      const data = b.length - (at + 8)
      const frames = Math.floor(data / ((fmt.bits / 8) * fmt.channels))
      return Math.ceil(frames * (ctxRate / fmt.rate)) * fmt.channels * 4
    }
    at += 8 + size + (size & 1)
  }
  return null
}

/** Whether a file is uncompressed WAV by its own bytes (wavDecodedBytes reads it). */
export function isPcmWav(b: Uint8Array): boolean {
  return wavDecodedBytes(b, 48_000) !== null
}

/**
 * Whether a file's worst case decoded fits the budget by its bytes alone,
 * on a context at `ctxRate`: uncompressed WAV when its exact decoded size
 * fits DECODE_WHOLE_MAX_PCM (and the file is at most 1 MB); anything else
 * when it is at most 64 KB, less on a context faster than 48 kHz, whose
 * worst case grows with the rate.
 */
export function decodeWholeOk(file: Uint8Array, bytes: number, ctxRate = 48_000): boolean {
  const wav = wavDecodedBytes(file, ctxRate)
  if (wav !== null) return bytes <= DECODE_WHOLE_WAV_BYTES && wav <= DECODE_WHOLE_MAX_PCM
  return bytes <= DECODE_WHOLE_BYTES * Math.min(1, 48_000 / ctxRate)
}

/** Decodes run one at a time, so the peak is one decode, never MAX_VOICES at once. */
let decoding: Promise<unknown> = Promise.resolve()

/** Whether a decoded buffer is within budget: two channels at most, DECODE_WHOLE_MAX_PCM bytes at most. */
export function decodedFits(b: Pick<AudioBuffer, 'length' | 'numberOfChannels'>): boolean {
  return b.numberOfChannels <= 2 && b.length * b.numberOfChannels * 4 <= DECODE_WHOLE_MAX_PCM
}

/** A short loop's decoded buffer, or null to stream it. Throws when the browser cannot decode it at all. */
function shortLoopBuffer(blob: Blob): Promise<AudioBuffer | null> {
  const run = decoding.then(() => decodeWhole(blob)).then((buffer) => (decodedFits(buffer) ? buffer : null))
  // The next decode waits for this one, whether it succeeds or not.
  decoding = run.catch(() => undefined)
  return run
}

/**
 * A small file decoded whole for its waveform (store/useWaveforms), on the
 * same one-at-a-time queue as a short loop, so the two never decode at once;
 * null when its worst case does not fit the budget by its bytes
 * (decodeWholeOk) or its decoded buffer does not (decodedFits).
 */
export function decodeForShape(blob: Blob, file: Uint8Array): Promise<AudioBuffer | null> {
  const ctx = audioContext()
  if (!ctx || !decodeWholeOk(file, blob.size, ctx.sampleRate)) return Promise.resolve(null)
  return shortLoopBuffer(blob)
}

/** An analyser on each card voice whose level is asked for (cardLevel), by voice key. */
const analysers = new Map<string, { node: AnalyserNode; samples: Float32Array }>()

/**
 * How loud an item's card PLAY is this moment, 0 to 1 (the loudest sample
 * of the last few milliseconds), or null when nothing plays from the card or
 * its sound is not on the audio context. The waveform of a file too large to
 * decode whole is drawn from these as it is heard (store/useWaveforms). The
 * analyser hangs off the voice's source, before its mute and level gain, and
 * goes with the voice.
 */
export function cardLevel(itemKey: string): number | null {
  const key = cardKey(itemKey)
  const v = voices.get(key)
  const ctx = audioContext()
  if (!v?.node || !ctx) return null
  let a = analysers.get(key)
  if (!a) {
    try {
      const node = ctx.createAnalyser()
      node.fftSize = 256
      // From the file itself, before the voice's mute and level: a muted or fading play still reads as the file sounds.
      ;((v.node.source as AudioNode | null) ?? (v.node.getOutput() as AudioNode)).connect(node)
      a = { node, samples: new Float32Array(node.fftSize) }
      analysers.set(key, a)
    } catch { return null }
  }
  a.node.getFloatTimeDomainData(a.samples as Float32Array<ArrayBuffer>)
  let peak = 0
  for (let i = 0; i < a.samples.length; i++) { const x = Math.abs(a.samples[i]); if (x > peak) peak = x }
  return Math.min(1, peak)
}

/** Decode a file into a buffer on the shared context; the callback form, which every Safari has. Throws when it cannot. */
function decodeWhole(blob: Blob): Promise<AudioBuffer> {
  const ctx = audioContext()
  if (!ctx) return Promise.reject(new Error('No audio here.'))
  return blob.arrayBuffer().then((bytes) => new Promise<AudioBuffer>((resolve, reject) => {
    const p = ctx.decodeAudioData(bytes, resolve, () => reject(new Error('This browser cannot play this kind of file.')))
    // Where it also answers with a promise, its refusal is the callback's.
    if (p && typeof (p as Promise<AudioBuffer>).catch === 'function') (p as Promise<AudioBuffer>).catch(() => { /* told by the callback */ })
  }))
}

/** Failed world items: how many times in a row, and until when they are not tried again (ms, performance clock). */
const failures = new Map<string, { count: number; until: number }>()
/** The first pause after a failure, ms; each further failure in a row waits four times as long, up to RETRY_MAX_MS. */
const RETRY_MS = 15_000
const RETRY_MAX_MS = 10 * 60_000

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

/** A world voice failed: let it go, and do not try the item again for a while. */
export function worldFailure(itemKey: string, err: unknown): void {
  void err
  const key = worldKey(itemKey)
  const was = failures.get(itemKey)
  const count = (was?.count ?? 0) + 1
  failures.set(itemKey, { count, until: nowMs() + Math.min(RETRY_MAX_MS, RETRY_MS * 4 ** (count - 1)) })
  stopVoice(key)
}

/** Whether a world item failed and is waiting out its pause: the scene does not plan it until then. */
export function worldFailed(itemKey: string, now = nowMs()): boolean {
  const f = failures.get(itemKey)
  return !!f && now < f.until
}

/** The gain a voice still loading should start at. */
const pendingGain = new Map<string, number>()

/** How loud a world voice is, 0 to 1, eased so a step across a wall is not a click. */
export function setWorldGain(itemKey: string, gain: number): void {
  const key = worldKey(itemKey)
  pendingGain.set(key, gain)
  const v = voices.get(key)
  const ctx = audioContext()
  if (!v?.node || !ctx) return
  // Times its mute: a muted track keeps its fade, unheard (applyMute). Asked
  // ten times a second (scene/HiddenAudio); scheduled only when the level
  // changed, so a steady sound leaves its gain with nothing to work out.
  const level = voiceLevel(key, v)
  if (v.aimed !== undefined && Math.abs(level - v.aimed) < 1e-4) return
  v.aimed = level
  v.node.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.08)
}

/** How loud a world voice was last asked to be, or null when it has none (tests and the browser check). */
export function worldGainOf(itemKey: string): number | null {
  return pendingGain.get(worldKey(itemKey)) ?? null
}

/**
 * Where each world voice was last placed, kept from before it exists (as
 * pendingGain is): a voice is placed as it is made, so a short loop that
 * starts at once never sounds from the scene's origin for a frame.
 */
const pendingPlace = new Map<string, readonly [number, number, number]>()

/** A new world voice's panner, sent its place if the scene has given one (pendingPlace); its record for sendSource. */
function placedAt(key: string, node: PositionalAudio): Sent {
  const sent = sentRecord(3)
  const at = pendingPlace.get(key)
  if (at) sendSource(node.panner as unknown as PannerLike, sent, at)
  return sent
}

/**
 * Where a world voice is in the scene. Only its position is sent: the
 * panner's orientation stays the browser's default, which nothing hears,
 * since no source has a directional cone (a cone would need it sent).
 */
export function placeWorld(itemKey: string, at: readonly [number, number, number]): void {
  const key = worldKey(itemKey)
  pendingPlace.set(key, at)
  const v = voices.get(key)
  if (!v?.node) return
  // Sent only when it moved, as plain values (lib/audioPlace): never three's per-frame ramps.
  const panner = (v.node as { panner?: PannerNode }).panner
  if (!panner) return
  v.placed ??= sentRecord(3)
  sendSource(panner as unknown as PannerLike, v.placed, at)
}

/** Stop an item sounding in the world. */
export function stopWorld(itemKey: string): void {
  stopVoice(worldKey(itemKey))
}

/** The items with a world voice: starting, waiting for a tap, or sounding. */
export function worldVoices(): Set<string> {
  const out = new Set<string>()
  for (const e of Object.values(useHiddenAudio.getState().entries)) if (e.mode === 'world' && e.phase !== 'error') out.add(e.itemKey)
  return out
}

/** The items whose world voice has not sounded yet: still loading, or waiting for a tap. */
export function worldPending(): Set<string> {
  const out = new Set<string>()
  for (const e of Object.values(useHiddenAudio.getState().entries)) if (e.mode === 'world' && (e.phase === 'loading' || e.phase === 'waiting')) out.add(e.itemKey)
  return out
}

/** Whether the world wants TV's music stepped down (scene/HiddenAudio). */
let worldDuck = false

/** The world's half of TV ducking; a card's PLAY is the other, and ducks even with the scene away (TV on). */
export function setWorldDuck(on: boolean): void {
  worldDuck = on
  duckFor()
}

function duckFor(): void {
  duckMusic(worldDuck || cardSounding() ? DUCKED : 1)
}

const offDuck = useHiddenAudio.subscribe(() => { duckFor(); flushHeard() })
if (import.meta.hot) import.meta.hot.dispose(() => offDuck())

/** Whether any card's PLAY is sounding, and heard: a muted one does not step TV down. */
export function cardSounding(): boolean {
  return Object.values(useHiddenAudio.getState().entries).some((e) => e.mode === 'card' && entryHeard(e))
}

/** Save the decrypted file. Resolves to an error sentence, or null when the save began. */
export async function downloadAudio(audio: AudioItem): Promise<string | null> {
  try {
    const blob = await openAudio(audio)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = audioFileName(audio)
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    // The save has the bytes by the next task; a minute is generous.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return null
  } catch (err) {
    return err instanceof Error && err.message ? err.message : 'The file could not be saved.'
  }
}

/** Stop everything (tests). */
export function stopAllAudio(): void {
  for (const key of [...voices.keys(), ...Object.keys(useHiddenAudio.getState().entries)]) stopVoice(key)
  pendingGain.clear()
  failures.clear()
}
