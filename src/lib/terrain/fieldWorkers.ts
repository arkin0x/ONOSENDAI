/**
 * fieldWorkers.ts - how many workers make TERRAIN's blocks now (lib/terrain/blocksClient.ts).
 *
 * One, as ever; more only while a ship is flying (owner's phone: it must not get hot), because a flight over land asks
 * for more than one can make: a chunk's ground, mesh and light are about 65 ms of work on a computer, two or three times
 * that on a phone. The work is the same, only sooner done. Once the ship has stopped for REST_MS, or the page is hidden,
 * the extra ones finish the job they are at and are let go, with all they hold.
 *
 * | The device says | at most |
 * |---|---|
 * | 8 cores or more, and more than 4 GB | 3 |
 * | 4 cores or more | 2 |
 * | fewer | 1 |
 *
 * A browser that does not say how much memory there is (Safari, Firefox) counts as one with little.
 */

/** How long the ship must have stood still before the extra workers go, ms. */
export const REST_MS = 1000
/** Slower than this, blocks a second, is standing. */
export const STANDING = 1

export function workersFor(cores: number, memoryGb: number | undefined): number {
  if (cores < 4) return 1
  return cores >= 8 && memoryGb !== undefined && memoryGb > 4 ? 3 : 2
}

const device = (): number => {
  if (typeof navigator === 'undefined') return 1
  return workersFor(navigator.hardwareConcurrency || 1, (navigator as { deviceMemory?: number }).deviceMemory)
}

let now = 1
let flew = -Infinity
const heard = new Set<(n: number) => void>()

/** How many may work now. */
export const workersNow = (): number => now

export function onWorkers(f: (n: number) => void): () => void { heard.add(f); return () => { heard.delete(f) } }

function set(n: number): void {
  if (n === now) return
  now = n
  for (const f of heard) f(n)
}

/** Told every frame (scene/TerrainLayer.tsx): how fast a ship you sit in goes, blocks a second, or null on foot; the time, ms. */
export function noteFlying(speed: number | null, at: number): void {
  if (speed !== null && Math.abs(speed) >= STANDING) { flew = at; set(device()) }
  else if (at - flew >= REST_MS) set(1)
}

// A hidden page draws no frame to say so.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) { flew = -Infinity; set(1) } })
