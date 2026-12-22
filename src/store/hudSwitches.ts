/**
 * hudSwitches.ts: Settings > Interface switches, and the two chunk switches
 * that live in Settings > Protocol visualization (owner, 2026-12-03: "add
 * an option to turn off the user hud pointers, and an NO HUD option that
 * hides everything while the menu is closed"; later that day: "we should
 * turn XOR BITS off by default and have a setting to turn it on").
 *
 * | Switch | Default | What it does |
 * |---|---|---|
 * | No HUD | off | On, while the menu is closed, the screen is the 3D scene alone; a key press or a tap in the menu button's corner shows the menu button for a few seconds (hud/noHud.ts). |
 * | XOR BITS | off | On, the XOR BITS chip shows under the status row where a move is pending (hud/BitReadout.tsx): the cost of the move in bits. A new record, so everyone starts with it off. |
 * | Chunk outlines | on | Off, no chunk outline is drawn (scene/ChunkOutlines.tsx): the faint mint boxes round the chunks in reach, the brighter mint box on the chunk SURVEY would fill, the blue outline (and the soft wall glow) of developed plots and the gold outlines of saved chunks. Reach, SURVEY and DEVELOP are unchanged: the block cursor still turns red out of reach, and a chunk still lights while a SURVEY or DEVELOP hold fills it. |
 * | Chunk walls up close | on | Off, the glow wall that fades in as you near the edge of the chunk you stand in is not drawn (scene/ChunkWall.tsx). The lock wall of STAY IN THIS CHUNK still shows while STAY is on, so a wall that holds you is never invisible. |
 *
 * People pointers lived here too until 2026-12-10, when the sector chip's
 * per-avatar eyes replaced it (owner, item #14; store/avatarHide.ts). Its
 * `onosendai:people-pointers:<pubkey>` records are kept and no longer read.
 *
 * The two chunk switches are the owner's item #49 (2026-12-10: "we need a
 * setting to turn off the chunk outlines and another setting for chunk walls
 * when you get near them"). Both on by default, so nothing changes until
 * someone turns one off. Item #49b (the same day: "I still see develop chunk
 * outlines, which I should not see, and there's a persistent green chunk
 * outline following me wherever I go. Also, I think the chunk visualization
 * settings should be in the visualization category") widened Chunk outlines
 * to every chunk outline and moved both rows to Protocol visualization. The
 * records are the same, so nobody's choice reset.
 *
 * Every switch here changes only what this device draws: never a move, a proof or the chain. All but one: Share live
 * movement (on; Settings > Movement) is what this device tells the people near you (store/liveState.ts), and never
 * touches a move, a proof or the chain either.
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): one record per pubkey and switch,
 * `onosendai:no-hud:<pubkey>`, `onosendai:xor-bits:<pubkey>`, `onosendai:chunk-outlines:<pubkey>` and
 * `onosendai:chunk-walls:<pubkey>`, through lib/kvStore.ts (the prefixes are in its MOVED_PREFIXES), read
 * synchronously from memory. `1` is on and `0` is off; anything else, or no
 * record, is the switch's default. Switching identity reads that identity's
 * own record and deletes nothing. The same shape as store/chainSettleSwitch.ts
 * and store/sfxSwitch.ts, made once for every switch here.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from './useCyberspace'

/** No HUD's record prefix; the pubkey follows. */
export const NO_HUD_PREFIX = 'onosendai:no-hud:'

/** XOR BITS' record prefix; the pubkey follows. */
export const XOR_BITS_PREFIX = 'onosendai:xor-bits:'

/** Chunk outlines' record prefix; the pubkey follows. */
export const CHUNK_OUTLINES_PREFIX = 'onosendai:chunk-outlines:'

/** Chunk walls up close's record prefix; the pubkey follows. */
export const CHUNK_WALLS_PREFIX = 'onosendai:chunk-walls:'

/** One switch kept per identity: its reads, its write and its hook. */
export interface IdentitySwitch {
  /** Whether `pubkey` has it on: its stored choice, the default when it has made none. */
  onFor: (pubkey: string) => boolean
  /** Whether the identity on screen has it on. */
  on: () => boolean
  /** Turn it on or off for `pubkey` (the identity on screen), kept in IndexedDB. */
  set: (on: boolean, pubkey?: string) => void
  /** The switch for the identity on screen, drawn again on every flip here or in another tab. */
  use: () => boolean
  /** For tests: forget the choices whose write was refused, as a reload does. */
  forget: () => void
}

function identity(): string {
  return useCyberspace.getState().identity.pubkey
}

/**
 * A switch kept per identity under `prefix`. `byDefault` is what an identity
 * with no record of its own gets: a value, or a function read each time (the
 * Chain trail switches fall back on this device's older choice, store/trailSwitch.ts).
 */
export function identitySwitch(prefix: string, byDefault: boolean | (() => boolean)): IdentitySwitch {
  /** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
  const unsaved = new Map<string, boolean>()
  /** Ticks when the switch is flipped, here or in another tab, so what reads it draws again. */
  const flips = create<{ n: number }>(() => ({ n: 0 }))
  const flipped = (): void => { flips.setState((s) => ({ n: s.n + 1 })) }
  // Another tab's flip: the records live in IndexedDB, and kvStore hears the
  // other tab on its BroadcastChannel, reads the record again and dispatches
  // a synthetic `storage` event for it on this window (lib/kvStore.ts heard),
  // as localStorage did; before the move, or without IndexedDB, it is
  // localStorage's own event. Either way this hears it.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(prefix)) flipped() })
  }
  const onFor = (pubkey: string): boolean => {
    const kept = unsaved.get(pubkey)
    if (kept !== undefined) return kept
    const v = kvGet(prefix + pubkey)
    return v === '1' ? true : v === '0' ? false : typeof byDefault === 'function' ? byDefault() : byDefault
  }
  return {
    onFor,
    on: () => onFor(identity()),
    set: (on, pubkey = identity()) => {
      const key = prefix + pubkey
      const value = on ? '1' : '0'
      try { kvSet(key, value) } catch { /* refused: kept below */ }
      // Kept where it reads back; where it does not (refused, or no storage at all), for this page's life.
      if (kvGet(key) === value) unsaved.delete(pubkey)
      else unsaved.set(pubkey, on)
      flipped()
    },
    use: () => {
      const pubkey = useCyberspace((s) => s.identity.pubkey)
      flips((s) => s.n)
      return onFor(pubkey)
    },
    forget: () => { unsaved.clear() },
  }
}

/** No HUD: the scene alone while the menu is closed. Off by default. */
export const noHud = identitySwitch(NO_HUD_PREFIX, false)

/** XOR BITS: the move's cost in bits under the status row. Off by default (owner, 2026-12-03). */
export const xorBits = identitySwitch(XOR_BITS_PREFIX, false)

/** The No HUD switch for the identity on screen, for the app and the Settings row. */
export const useNoHud = noHud.use

/** The XOR BITS switch for the identity on screen, for the app and the Settings row. */
export const useXorBits = xorBits.use

/** Chunk outlines: every chunk outline in the scene (scene/ChunkOutlines.tsx). On by default (owner, items #49 and #49b). */
export const chunkOutlines = identitySwitch(CHUNK_OUTLINES_PREFIX, true)

/** Chunk walls up close: the glow wall at the edge of the chunk you stand in. On by default (owner, item #49). */
export const chunkWalls = identitySwitch(CHUNK_WALLS_PREFIX, true)

/** Share live movement's record prefix; the pubkey follows. */
export const LIVE_SHARE_PREFIX = 'onosendai:live-movement:'

/**
 * Share live movement: people near you see you walk, turn, fly and hold things
 * as you do them (store/liveState.ts). On by default while you are LIVE (owner,
 * 2026-12-22). Off, nothing more is sent from that moment; you
 * still see those who are sharing with each other near you.
 */
export const liveShare = identitySwitch(LIVE_SHARE_PREFIX, true)

/** The Chunk outlines switch for the identity on screen, for the scene and the Settings row. */
export const useChunkOutlines = chunkOutlines.use

/** The Chunk walls up close switch for the identity on screen, for the scene and the Settings row. */
export const useChunkWalls = chunkWalls.use
