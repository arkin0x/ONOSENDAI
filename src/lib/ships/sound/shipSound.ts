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
import { coreIn, type CoreSound } from './coreIn'
import { FIRST_SHIP_VOICE } from './firstShipVoice'
import { buildShipVoice, type ShipVoice, type ShipVoiceDef, type VoiceInput } from './shipVoice'

/** What the flight side holds: one per ship flown. */
export interface ShipSound {
  /** Someone gets in. Call from the tap that seats them, so the browser lets the sound out. */
  enter(state?: ShipFlightState): void
  /** Every frame while seated, `dt` seconds since the last (a voice that eases anything over time needs them). */
  update(state: ShipFlightState, dt?: number): void
  /** They get out: the ship winds down and then nothing is left running. */
  exit(): void
  /** Stop at once and let go of everything (the page is going, or the ship is). */
  dispose(): void
  /** The audio nodes alive now: 0 when nobody is seated. */
  nodeCount(): number
  /** How loud the voice is right now, read from the real graph (the level after its gate, 0 to about 1): for the checks. 0 with no voice. */
  meter(): number
}

/** How loud a parked ship idles: seated, the camera away in a free VIEW (store/useShip.ts shipParked). */
export const PARKED_LEVEL = 0.4
/** How long before a seated ship with no voice tries for one again, ms. */
const RETRY_MS = 1000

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
  return { speed, asked: askedShare(s), burn: clampTo(s.burn, 0, 1), turn: yaw, strain, strafe, lift, starve: s.fuelEmpty ? 1 : s.fuelLow ? 0.5 : 0 }
}

interface Live { ac: AudioContext; voice: ShipVoice; gate: GainNode; open: boolean; hushed: boolean; docked: boolean; meter: AnalyserNode | null; onState: () => void; onVisible: () => void; timer: ReturnType<typeof setTimeout> | null }

/** A ship's sound. `def` is what makes it that ship's. */
export function makeShipSound(def: ShipVoiceDef = FIRST_SHIP_VOICE): ShipSound {
  let live: Live | null = null
  let last: VoiceInput | null = null
  let sentAt = -1, gatedAt = -1, triedAt = -Infinity
  /** Parked: the voice idles quietly. */
  let hushed = false
  /** Held in a parking orbit: the engine falls silent while the orbit carries the ship (owner, 2026-12-31). */
  let docked = false

  const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

  const gate = (l: Live, force = false): void => {
    const open = shipSoundAllowed()
    if (open === l.open && hushed === l.hushed && docked === l.docked && !force) return
    const easeDock = docked !== l.docked
    l.open = open; l.hushed = hushed; l.docked = docked
    const t = l.ac.currentTime
    l.gate.gain.cancelScheduledValues(t)
    // Docked: down to silence over about a second and a half, and back as slowly when it leaves.
    l.gate.gain.setTargetAtTime(open && !docked ? (hushed ? PARKED_LEVEL : 1) : 0, t, easeDock ? 0.5 : hushed ? 0.25 : 0.04)
  }

  /** A Glowcore going in. Never on a clock standing still, where it would wait and sound later, nor on the way out. */
  const refuelling = (): CoreSound | null => {
    const l = live
    // Asked again for the lock: by then they may be out, in another ship, or muted. It is only ever this voice's.
    const heard = (): boolean => l !== null && live === l && !l.timer && shipSoundAllowed() && l.ac.state === 'running'
    // A sound that fails never fails a refuel.
    const safely = <T>(f: () => T): T | null => { try { return f() } catch { return null } }
    const core = safely(() => (l && heard() ? l.voice.refuel() : null))
    return core && { seated: () => { safely(() => (heard() ? core.seated() : core.failed())) }, failed: () => { safely(() => core.failed()) } }
  }

  const end = (): void => {
    const l = live
    if (!l) return
    live = null
    if (coreIn.start === refuelling) coreIn.start = null
    last = null
    if (l.timer) clearTimeout(l.timer)
    l.ac.removeEventListener?.('statechange', l.onState)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', l.onVisible)
    l.voice.stop()
    try { l.gate.disconnect() } catch { /* gone */ }
    try { l.meter?.disconnect() } catch { /* gone */ }
  }

  const api: ShipSound = {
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
        ac, voice, gate: g, open: false, hushed: false, docked: false, meter: null, timer: null,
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
      coreIn.start = refuelling
      sentAt = gatedAt = triedAt = now()
    },
    update(state) {
      // THE SAFETY NET (owner's bug, 2026-12-22: back from a free VIEW the ship was silent until a reload). Whoever is
      // seated has a voice: with none (let go by something else, or a first enter that failed),
      // or one on a context that is closed or no longer the app's, it comes up again. Asked at most once a second.
      hushed = state.parked === true
      docked = state.docked === true
      const ac = live ? audioContext() : null
      if (state.seated && (!live || (!live.timer && (live.ac.state === 'closed' || (ac !== null && ac !== live.ac))))) {
        const t = now()
        if (t - triedAt < RETRY_MS) return
        triedAt = t
        api.enter(state)
        if (!live) return
      }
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
    nodeCount() { return live ? live.voice.nodeCount() + 1 + (live.meter ? 1 : 0) : 0 },
    meter() {
      const l = live
      if (!l) return 0
      try {
        if (!l.meter) { l.meter = l.ac.createAnalyser(); l.meter.fftSize = 2048; l.gate.connect(l.meter) }
        const buf = new Float32Array(l.meter.fftSize)
        l.meter.getFloatTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
        return Math.sqrt(sum / buf.length)
      } catch { return 0 }
    },
  }
  return api
}

/** The first ship's sound: what the flight side drives while its pilot is seated. */
export const shipSound: ShipSound = makeShipSound()
