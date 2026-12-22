/**
 * coreIn.ts - a Glowcore going into the tank: the voice in the seat, if there is one, sounds it. Set by shipSound.ts while
 * its pilot is seated, asked by store/shipFuel.ts refuel(). It imports nothing, so the fuel never pulls in a ship's sound.
 */

/** One Glowcore on its way in: its ratchet is sounding. Exactly one of the two is called, once. */
export interface CoreSound {
  /** It is in: the lock, the steam and the core waking follow the ratchet. */
  seated(): void
  /** It is not, after all: the ratchet stops, and nothing follows. */
  failed(): void
}

/** `start` at the tap that is to put one in; null while nobody is seated. */
export const coreIn = { start: null as (() => CoreSound | null) | null }
