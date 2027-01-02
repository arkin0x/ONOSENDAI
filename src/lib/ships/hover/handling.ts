/**
 * handling.ts - each hovercraft's steering and airbrake strength, one line each (owner, 2027-01-02: "some hovercraft get
 * a strong airbrake and weak steering, others the reverse"). 1 is the craft's own first tune (its tune.ts: `steer.degS`
 * and `turn.mostDeg` for the steering, `airbrakeBiteDeg` for the airbrake); 0.8 is 20% weaker, 1.2 20% stronger. The
 * steering's share scales the whole full-lock turn at every speed (the cap and its soft ceiling together); the
 * airbrake's scales one airbrake's bite. The path's turn held at 256 on the flat, degrees a second (turnSim.ts, AUTO
 * AIRBRAKE off; APSIS at its starting float, NOCTURNE's drift settled), as tuned below:
 *
 * | Craft | steer | airbrake | full lock at 256 | airbrake alone |
 * |---|---|---|---|---|
 * | UNDERTOW | 0.8 (2027-01-02: 20% weaker) | 1 | 53.1 (66.3 was) | 30.0 |
 * | APSIS | 0.8 (2027-01-02: 20% weaker) | 1 | 44.1 (55.1 was) | 14.1 (14.2 was: its soft ceiling came down) |
 * | NOCTURNE | 1 (as the owner enjoys it) | 1 | 45.1 | 31.9 |
 */

export const HANDLING = {
  undertow: { steer: 0.8, airbrake: 1 },
  apsis: { steer: 0.8, airbrake: 1 },
  nocturne: { steer: 1, airbrake: 1 },
} as const

/** One craft's line of HANDLING. */
export type Handling = { readonly steer: number; readonly airbrake: number }

type Handled = { readonly steer: { readonly degS: number }; readonly airbrakeBiteDeg: number; readonly turn?: { readonly mostDeg: number } }

/** A tune with its handling line applied: the steering (its cap and soft ceiling) and the airbrake's bite scaled. */
export function withHandling<T extends Handled>(t: T, h: Handling): T {
  return {
    ...t,
    steer: { ...t.steer, degS: t.steer.degS * h.steer },
    airbrakeBiteDeg: t.airbrakeBiteDeg * h.airbrake,
    ...(t.turn ? { turn: { ...t.turn, mostDeg: t.turn.mostDeg * h.steer } } : {}),
  }
}
