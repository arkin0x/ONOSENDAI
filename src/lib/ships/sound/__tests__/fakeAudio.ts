/** A recording stand-in for an audio context: every node made, what is connected, started and stopped, and each param's last target. */
import { vi } from 'vitest'

export interface FakeParam { value: number; target: number; sets: number }
export interface FakeNode { kind: string; connected: number; started: boolean; stoppedAt: boolean; disconnected: boolean; onended: (() => void) | null; [k: string]: unknown }

export function fakeContext(state: 'running' | 'suspended' | 'interrupted' = 'running') {
  const made: FakeNode[] = []
  const listeners = new Map<string, Set<() => void>>()
  const param = (v = 0): FakeParam & Record<string, unknown> => {
    const p: FakeParam & Record<string, unknown> = { value: v, target: v, sets: 0 }
    const set = (x: number): void => { p.target = x; p.sets++ }
    p.setTargetAtTime = set; p.setValueAtTime = set; p.linearRampToValueAtTime = set; p.exponentialRampToValueAtTime = set; p.cancelScheduledValues = () => undefined
    p.setValueCurveAtTime = (c: ArrayLike<number>) => set(c[c.length - 1])
    return p
  }
  const node = (kind: string, more: Record<string, unknown> = {}): FakeNode => {
    const n: FakeNode = { kind, connected: 0, started: false, stoppedAt: false, disconnected: false, onended: null, ...more }
    n.outputs = [] as unknown[]
    n.connect = (to?: unknown) => { n.connected++; (n.outputs as unknown[]).push(to) }
    n.disconnect = () => { n.disconnected = true }
    n.start = vi.fn(() => { n.started = true })
    n.stop = () => { n.stoppedAt = true }
    made.push(n)
    return n
  }
  const ctx = {
    state: state as string,
    currentTime: 10,
    sampleRate: 8000,
    destination: {},
    made,
    resume: vi.fn(async () => { ctx.state = 'running'; ctx.emit('statechange') }),
    addEventListener: (k: string, f: () => void) => { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k)!.add(f) },
    removeEventListener: (k: string, f: () => void) => { listeners.get(k)?.delete(f) },
    emit: (k: string) => { for (const f of [...(listeners.get(k) ?? [])]) f() },
    listenerCount: (k: string) => listeners.get(k)?.size ?? 0,
    createGain: () => node('gain', { gain: param(1) }),
    createOscillator: () => node('osc', { type: 'sine', frequency: param(440), detune: param(0) }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(350), Q: param(1) }),
    createStereoPanner: () => node('pan', { pan: param(0) }),
    createBufferSource: () => node('source', { buffer: null, loop: false, playbackRate: param(1) }),
    createDynamicsCompressor: () => node('comp', { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createWaveShaper: () => node('shaper', { curve: null }),
    createBuffer: (_c: number, n: number) => { const d = new Float32Array(n); return { getChannelData: () => d, length: n } },
  }
  return ctx
}
export type FakeContext = ReturnType<typeof fakeContext>
