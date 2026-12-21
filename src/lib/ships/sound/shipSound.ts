/**
 * shipSound.ts - a ship's sound in the app: the voice (shipVoice.ts) on the app's one audio context
 * (lib/audioContext), behind the four calls the flight side makes: enter, update every frame, exit, dispose.
 *
 * It is let out exactly when the game's other sounds are (lib/sfx.ts): not on Cyberspace TV or its broadcast, only
 * while the page is in view, with Sound effects on in Settings and MUTE ALL off. The app has no volume of its own,
 * so there is none here; the ship's level is its voice's (ShipVoiceDef.level). A switch thrown mid-flight fades the
 * ship out or in within a moment, with no click and nothing restarted.
 *
 * The browser holds the context back until the page is touched, and again after the phone locks, a call, or the tab
 * is put away ('suspended', or 'interrupted' on iOS Safari). The voice's nodes live through that: when the context
 * runs again they sound again, and what they should be doing by then is sent again at once, since whatever was
 * scheduled while the clock stood still is stale. Asking it to run is lib/audioWake's job, from inside a tap or a
 * key and when the page comes back into view; this only asks too.
 *
 * Nothing is left running: exit() lets the voice's last sound finish and then stops every node, dispose() stops
 * them at once, and both drop the listeners.
 */

import { audioContext, wantSound } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { isBroadcast } from '../../tv/broadcast'
import { tvIsOn } from '../../../store/tvOn'
import { useSoundMutes } from '../../../store/useSoundMutes'
import { sfxOn } from '../../../store/sfxSwitch'
import { askedShare, clampTo, speedShare, type ShipFlightState } from '../look/shipFlightState'
import { FIRST_SHIP_VOICE } from './firstShipVoice'
import { buildShipVoice, type ShipVoice, type ShipVoiceDef, type VoiceInput } from './shipVoice'

/** What the flight side holds: one per ship flown. */
export interface ShipSound {
  /** Someone gets in. Call from the tap that seats them, so the browser lets the sound out. */
  enter(state?: ShipFlightState): void
  /** Every frame while seated. */
  update(state: ShipFlightState): void
  /** They get out: the ship winds down and then nothing is left running. */
  exit(): void
  /** Stop at once and let go of everything (the page is going, or the ship is). */
  dispose(): void
  /** The audio nodes alive now: 0 when nobody is seated. */
  nodeCount(): number
}

/** How often the voice is sent the flight, a second: often enough to answer a small input at once. */
const SEND_HZ = 30
/** How often the app's switches are read, a second. */
const GATE_HZ = 5

/** Whether the app lets a game sound out now (lib/sfx.ts's gates). */
export function shipSoundAllowed(): boolean {
  if (isBroadcast() || tvIsOn()) return false
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false
  if (!sfxOn()) return false
  return !useSoundMutes.getState().master
}

/** The flight, as the voice hears it. */
export function voiceInputOf(s: ShipFlightState): VoiceInput {
  const yaw = clampTo(s.yawRate, -3, 3) / 3, pitch = clampTo(s.pitchRate, -3, 3) / 3
  const strafe = clampTo(s.strafe, -1, 1), lift = clampTo(s.lift, -1, 1)
  const speed = speedShare(s)
  // Flung about: turning, more so at speed.
  const strain = Math.min(1, (Math.abs(yaw) + 0.7 * Math.abs(pitch)) * (0.45 + 0.55 * speed))
  return { speed, asked: askedShare(s), burn: clampTo(s.burn, 0, 1), turn: yaw, strain, strafe, lift }
}

interface Live { ac: AudioContext; voice: ShipVoice; gate: GainNode; open: boolean; onState: () => void; onVisible: () => void; timer: ReturnType<typeof setTimeout> | null }

/** A ship's sound. `def` is what makes it that ship's. */
export function makeShipSound(def: ShipVoiceDef = FIRST_SHIP_VOICE): ShipSound {
  let live: Live | null = null
  let last: VoiceInput | null = null
  let sentAt = -1, gatedAt = -1

  const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

  const gate = (l: Live, force = false): void => {
    const open = shipSoundAllowed()
    if (open === l.open && !force) return
    l.open = open
    const t = l.ac.currentTime
    l.gate.gain.cancelScheduledValues(t)
    l.gate.gain.setTargetAtTime(open ? 1 : 0, t, 0.04)
  }

  const end = (): void => {
    const l = live
    if (!l) return
    live = null
    last = null
    if (l.timer) clearTimeout(l.timer)
    l.ac.removeEventListener?.('statechange', l.onState)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', l.onVisible)
    l.voice.stop()
    try { l.gate.disconnect() } catch { /* gone */ }
  }

  return {
    enter(state) {
      if (live) {
        // Back in before the last exit had wound down: start clean.
        end()
      }
      const ac = audioContext()
      if (!ac || ac.state === 'closed') return
      wantSound()
      wakeAudio(ac)
      const g = ac.createGain()
      g.gain.value = 0
      g.connect(ac.destination)
      const voice = buildShipVoice(ac, def, g)
      const l: Live = {
        ac, voice, gate: g, open: false, timer: null,
        // Running again after the browser held it back: the gate and the flight are sent again, on the new clock.
        onState: () => { if (live === l && ac.state === 'running') { gate(l, true); if (last) voice.input(last) } },
        onVisible: () => { if (live !== l) return; gate(l); if (document.visibilityState === 'visible') wakeAudio(ac) },
      }
      ac.addEventListener?.('statechange', l.onState)
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', l.onVisible)
      live = l
      gate(l, true)
      if (state) { last = voiceInputOf(state); voice.input(last) }
      voice.enter()
      sentAt = gatedAt = now()
    },
    update(state) {
      const l = live
      if (!l || l.timer) return
      const t = now()
      if (t - gatedAt >= 1000 / GATE_HZ) { gatedAt = t; gate(l) }
      if (t - sentAt < 1000 / SEND_HZ) return
      sentAt = t
      last = voiceInputOf(state)
      if (l.ac.state === 'running') l.voice.input(last)
    },
    exit() {
      const l = live
      if (!l || l.timer) return
      // Held back, nothing would be heard and the clock stands still: stop now.
      if (l.ac.state !== 'running') { end(); return }
      const tail = l.voice.exit()
      l.timer = setTimeout(() => { if (live === l) end() }, Math.ceil(tail * 1000) + 100)
    },
    dispose() { end() },
    nodeCount() { return live ? live.voice.nodeCount() + 1 : 0 },
  }
}

/** The first ship's sound: what the flight side drives while its pilot is seated. */
export const shipSound: ShipSound = makeShipSound()
