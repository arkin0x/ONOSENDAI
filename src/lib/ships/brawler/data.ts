/**
 * data.ts - the Brawler's model, fetched only when it is wanted: a page with no Brawler on it never loads it
 * (brawlerData.ts is its own chunk). Asked for once the Brawler is on your bar (ready.ts prepareShip) or its preview
 * switch is on; until it has come, nothing of the ship is drawn (ready.ts shipReady says no).
 *
 * Unpacked once: each part as its corners (in ship units) and three bytes a triangle (material, light kind, flags).
 */

import type * as Packed from './brawlerData'

export type BrawlerPacked = typeof Packed

/** One part unpacked: `pos` nine numbers a triangle, in ship units; `meta` three bytes a triangle. */
export interface BrawlerPart { tris: number; pos: Float32Array; meta: Uint8Array }
export type BrawlerPartName = keyof BrawlerPacked['PARTS']

let data: BrawlerPacked | null = null
let loading: Promise<BrawlerPacked> | null = null
const unpacked = new Map<string, BrawlerPart>()
const waiting = new Set<() => void>()

function bytes(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Fetch the model (once). Resolves with it; a failure lets a later ask try again. */
export function loadBrawler(): Promise<BrawlerPacked> {
  if (data) return Promise.resolve(data)
  if (!loading) {
    loading = import('./brawlerData').then((d) => {
      data = d
      for (const f of [...waiting]) { try { f() } catch { /* a listener that fails stops nobody */ } }
      return d
    }, (e) => { loading = null; throw e })
  }
  return loading
}

/** The model, or null until it has come. */
export const brawlerData = (): BrawlerPacked | null => data

/** Told once the model has come (at once if it has). Returns the way to stop listening. */
export function onBrawlerData(f: () => void): () => void {
  if (data) { f(); return () => undefined }
  waiting.add(f)
  return () => { waiting.delete(f) }
}

/**
 * The two bars the design study ran from the top fin out toward the launchers (owner, 2026-12-29, round 9: "the bars
 * extending from the top central fin of the ship toward each swarm pod don't actually connect ... I think those bars
 * can be removed. the swarm pods operate independently on their own bases"; "keep the central top fin tho"): each a
 * box of 12 triangles, |x| 0.18 to 1.23, y 1.89 to 2.05, z -0.38 to 0.38 ship units, left out of the hull wherever it
 * is drawn (outside, the seat, the light ship, pictures). The fin (|x| under 0.18) and everything else stay.
 */
export const POD_BAR = { x: [0.17, 1.24], y: [1.88, 2.06], z: [-0.39, 0.39] } as const

const inBar = (pos: Float32Array, t: number): boolean => {
  for (let j = 0; j < 3; j++) {
    const x = Math.abs(pos[t * 9 + j * 3]), y = pos[t * 9 + j * 3 + 1], z = pos[t * 9 + j * 3 + 2]
    if (x < POD_BAR.x[0] || x > POD_BAR.x[1] || y < POD_BAR.y[0] || y > POD_BAR.y[1] || z < POD_BAR.z[0] || z > POD_BAR.z[1]) return false
  }
  return true
}

function withoutPodBars(p: BrawlerPart): BrawlerPart {
  const keep: number[] = []
  for (let t = 0; t < p.tris; t++) if (!inBar(p.pos, t)) keep.push(t)
  if (keep.length === p.tris) return p
  const pos = new Float32Array(keep.length * 9), meta = new Uint8Array(keep.length * 3)
  keep.forEach((t, i) => { pos.set(p.pos.subarray(t * 9, t * 9 + 9), i * 9); meta.set(p.meta.subarray(t * 3, t * 3 + 3), i * 3) })
  return { tris: keep.length, pos, meta }
}

/** A part, unpacked once; null until the model has come. */
export function brawlerPart(name: BrawlerPartName): BrawlerPart | null {
  const d = data
  if (!d) return null
  let p = unpacked.get(name)
  if (!p) {
    const packed = d.PARTS[name]
    const raw = bytes(packed.pos)
    const ints = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)
    const pos = new Float32Array(ints.length)
    for (let i = 0; i < ints.length; i++) pos[i] = ints[i] / d.Q
    p = { tris: packed.tris, pos, meta: bytes(packed.meta) }
    if (name === 'hull') p = withoutPodBars(p)
    unpacked.set(name, p)
  }
  return p
}

/** For tests: the model as given (null forgets it). */
export function setBrawlerDataForTest(d: BrawlerPacked | null): void {
  data = d
  loading = d ? Promise.resolve(d) : null
  unpacked.clear()
  if (d) for (const f of [...waiting]) f()
}
