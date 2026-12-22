/**
 * ship-voice-demo.entry.ts: each ship's voice over the same 40 second flight, rendered offline to a sound file and
 * measured (scripts/ship-voice-demo.mjs). Served by the dev server and never part of the app. Nothing is played and
 * nothing leaves the page.
 */
import { buildShipVoice, type ShipVoiceDef, type VoiceInput } from '../src/lib/ships/sound/shipVoice'
import { FIRST_SHIP_VOICE } from '../src/lib/ships/sound/firstShipVoice'
import { SAILFIN_VOICE } from '../src/lib/ships/sound/sailfinVoice'

interface Ship { def: ShipVoiceDef; steps: readonly number[]; burn: number; accel: number; decel: number; burnEase: number }
const SHIPS: Record<string, Ship> = {
  skiff: { def: FIRST_SHIP_VOICE, steps: [0, 16, 24, 32], burn: 64, accel: 48, decel: 64, burnEase: 0.35 },
  sailfin: { def: SAILFIN_VOICE, steps: [0, 14, 18, 22], burn: 36, accel: 60, decel: 72, burnEase: 0.5 },
}
/** The flight, seconds: get in, idle, the three steps up, strafe left and right, burn, let go, brake, get out. */
export const FLIGHT = { enter: 0.5, steps: [5, 9, 13], strafeLeft: [17, 19], strafeRight: [19.5, 21.5], burn: [23, 29], brake: 33, exit: 37, end: 40 } as const
const PARTS: Array<[string, number, number]> = [['idle', 2.5, 5], ['step 1', 6.5, 9], ['step 2', 10.5, 13], ['step 3', 14.5, 17], ['strafe', 17.2, 21.5], ['catch', 23, 23.6], ['burn', 24.5, 29], ['let go', 29, 31], ['brake', 33, 35]]

const RATE = 44100
async function render(name: string): Promise<{ wav: string; parts: Record<string, { db: number; centroid: number; over300: number }>; peak: number; nodes: number }> {
  const ship = SHIPS[name]
  const ac = new OfflineAudioContext(2, RATE * FLIGHT.end, RATE)
  const voice = buildShipVoice(ac, ship.def, ac.destination)
  const nodes = voice.nodeCount()
  let speed = 0, burn = 0, entered = false, left = false
  const dt = 1 / 30
  for (let t = 0; t < FLIGHT.end; t += dt) {
    if (!entered && t >= FLIGHT.enter) { entered = true; voice.enter(t) }
    if (!left && t >= FLIGHT.exit) { left = true; voice.exit(t) }
    const step = t >= FLIGHT.brake ? 0 : t >= FLIGHT.steps[2] ? 3 : t >= FLIGHT.steps[1] ? 2 : t >= FLIGHT.steps[0] ? 1 : 0
    const burning = t >= FLIGHT.burn[0] && t < FLIGHT.burn[1]
    burn += Math.max(-dt / ship.burnEase, Math.min(dt / ship.burnEase, (burning ? 1 : 0) - burn))
    const asked = burning ? ship.burn : ship.steps[step]
    speed += Math.max(-ship.decel * dt, Math.min(ship.accel * dt, asked - speed))
    const strafe = t >= FLIGHT.strafeLeft[0] && t < FLIGHT.strafeLeft[1] ? -1 : t >= FLIGHT.strafeRight[0] && t < FLIGHT.strafeRight[1] ? 1 : 0
    const v: VoiceInput = { speed: speed / ship.burn, asked: asked / ship.burn, burn, turn: 0, strain: 0, strafe, lift: 0 }
    if (entered && !left) voice.input(v, t)
  }
  const buf = await ac.startRendering()
  const L = buf.getChannelData(0), R = buf.getChannelData(1)
  let peak = 0
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
  // Measured on the two channels summed, as a phone's one speaker plays them.
  const N = 4096
  const fft = (re: Float64Array, im: Float64Array): void => {
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a } }
    for (let len = 2; len <= N; len <<= 1) { const ang = (-2 * Math.PI) / len; for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(ang * k), s = Math.sin(ang * k), x = i + k, y = x + len / 2; const tr = re[y] * c - im[y] * s, ti = re[y] * s + im[y] * c; re[y] = re[x] - tr; im[y] = im[x] - ti; re[x] += tr; im[x] += ti } }
  }
  const parts: Record<string, { db: number; centroid: number; over300: number }> = {}
  for (const [part, from, to] of PARTS) {
    let sum = 0, n = 0, e = 0, ef = 0, hi = 0
    for (let at = Math.floor(from * RATE); at + N < to * RATE; at += N) {
      const re = new Float64Array(N), im = new Float64Array(N)
      for (let i = 0; i < N; i++) { const x = (L[at + i] + R[at + i]) / 2; sum += x * x; n++; re[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)) }
      fft(re, im)
      for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k], f = (k * RATE) / N; e += p; ef += p * f; if (f > 300) hi += p }
    }
    parts[part] = { db: Math.round(10 * Math.log10(sum / Math.max(1, n) + 1e-12) * 10) / 10, centroid: Math.round(e > 0 ? ef / e : 0), over300: Math.round((e > 0 ? hi / e : 0) * 100) }
  }
  // A 16-bit sound file.
  const out = new DataView(new ArrayBuffer(44 + L.length * 4))
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); out.setUint32(4, 36 + L.length * 4, true); text(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true)
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, L.length * 4, true)
  for (let i = 0; i < L.length; i++) { out.setInt16(44 + i * 4, Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), true); out.setInt16(46 + i * 4, Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), true) }
  const bytes = new Uint8Array(out.buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  voice.stop()
  return { wav: btoa(bin), parts, peak: Math.round(peak * 1000) / 1000, nodes }
}
;(window as unknown as Record<string, unknown>).__render = render
;(window as unknown as Record<string, unknown>).__ready = true
