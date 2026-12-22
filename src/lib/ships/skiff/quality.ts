/**
 * quality.ts - which of the Skiff's two looks this device gets (skiff/metal.ts): the full one, or the simple one for a
 * weak phone. Asked once. A phone that says it has little memory or few cores gets the simple look; anything can be
 * told which to use from the address bar (?skiff=simple or ?skiff=full), for trying one on the other.
 */

export type SkiffQuality = 'full' | 'simple'

/** The look for a device with this much memory (GB, as the browser rounds it; undefined where it does not say) and this many cores. */
export function qualityFor(memoryGb: number | undefined, cores: number | undefined, asked?: string | null): SkiffQuality {
  if (asked === 'simple' || asked === 'full') return asked
  if (typeof memoryGb === 'number' && memoryGb > 0 && memoryGb <= 2) return 'simple'
  if (typeof cores === 'number' && cores > 0 && cores <= 4 && typeof memoryGb === 'number' && memoryGb <= 4) return 'simple'
  return 'full'
}

let picked: SkiffQuality | null = null

export function skiffQuality(): SkiffQuality {
  if (picked) return picked
  let asked: string | null = null, memory: number | undefined, cores: number | undefined
  try { asked = new URLSearchParams(window.location.search).get('skiff') } catch { /* no window */ }
  try { memory = (navigator as unknown as { deviceMemory?: number }).deviceMemory; cores = navigator.hardwareConcurrency } catch { /* no navigator */ }
  picked = qualityFor(memory, cores, asked)
  return picked
}
