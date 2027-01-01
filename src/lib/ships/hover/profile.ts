/**
 * profile.ts - the hover ride's knobs for the craft you sit in. UNDERTOW, APSIS and NOCTURNE ride the one hover ride
 * (undertow/hover.ts, undertow/pad.ts, scene/trackRide.ts); each is a PROFILE, a tune file with the same knobs as
 * UNDERTOW's (undertow/tune.ts). `HOVER` is the seated craft's, set as you get in (hover/sync.ts); UNDERTOW's until then.
 *
 * `HOVER` is a live binding: the ride's files import it once and read the seated craft's numbers every frame.
 */

import { UNDERTOW_TUNE } from '../undertow/tune'
import { APSIS_TUNE } from '../apsis/tune'
import { NOCTURNE_TUNE } from '../nocturne/tune'

/** A literal type widened to its plain kind, deeply: UNDERTOW's `as const` numbers as numbers. */
type Widen<T> = T extends number ? number : T extends string ? string : T extends boolean ? boolean
  : T extends readonly (infer U)[] ? readonly Widen<U>[] : T extends object ? { readonly [K in keyof T]: Widen<T[K]> } : T

/** Every knob UNDERTOW has (a knob added there is one here too: a profile that leaves it out takes UNDERTOW's). */
export type HoverTune = Widen<typeof UNDERTOW_TUNE>

/** The seated craft's knobs (UNDERTOW's until a hovercraft is sat in). */
export let HOVER: HoverTune = UNDERTOW_TUNE

const PROFILES = new Map<string, HoverTune>([['undertow', UNDERTOW_TUNE], ['apsis', APSIS_TUNE], ['nocturne', NOCTURNE_TUNE]])

/** A craft's profile, by its kind's id. */
export function registerHoverTune(id: string, tune: HoverTune): void {
  PROFILES.set(id, tune)
}

/** The profile of a kind (null: not a hovercraft). */
export const hoverTuneOf = (id: string | null | undefined): HoverTune | null => (id ? PROFILES.get(id) ?? null : null)

/** Sat in the kind `id`: its knobs become the ride's. Anything not a hovercraft leaves the last ones (nothing reads them then). */
export function pickHoverTune(id: string | null | undefined): void {
  const t = hoverTuneOf(id)
  if (t && t !== HOVER) HOVER = t
}

/** For tests: the knobs as given (null: UNDERTOW's). */
export function setHoverTuneForTest(t: HoverTune | null): void {
  HOVER = t ?? UNDERTOW_TUNE
}
