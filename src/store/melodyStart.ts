/**
 * melodyStart.ts: a chest that opens to a melody, already placed where you
 * stand and its card up, so the music bar is one tap away. PREVIEW ONLY, as
 * the grants are (lib/blueprint/devGrant.ts previewHost): `?melody=1`, and on
 * production the address does nothing.
 *
 * It is an ordinary chest of yours, sealed as SEAL A CHEST does, but a preview
 * talks to the real relays and nobody asked for this one to be out there: LIVE
 * is turned off first, as the swarm's grant does (store/useTerrain.ts), so it
 * stays on this device. Asked again where one stands already, its
 * card comes up and nothing new is made. Whoever signs in later in the visit
 * gets one too, once it is known where they stand.
 */

import { previewHost } from '../lib/blueprint/devGrant'
import { MELODY_REQUIRES } from '../lib/melody/format'
import type { Position } from '../lib/space'
import { chainStand, onChainRead, savedChainLoaded, useCyberspace } from './useCyberspace'
import type { Tune } from './melodySeal'
import { positionOf, regionOf, useShards } from './useShards'
import { useToast } from './useToast'
import { tutorialStarts, useTutorial } from './useTutorial'

export const START_NAME = 'Humming Box'
/** Made up for this. No sharps, so it is easy to pick up by ear. */
export const START_TUNE: Tune = { notes: [72, 79, 77, 81, 84], gaps: [320, 320, 320, 480] }
const HEIGHT = 4
/** The longest it waits to be told where you stand before starting where the app has you, ms. */
const STAND_WAIT_MS = 12_000
const TOUR_WAIT_MS = 4_000

/** Whether an address asks for it. */
export const melodyStartIn = (search: string): boolean => new URLSearchParams(search).get('melody') === '1'

/** Whether this page was opened with it, on a page that listens: never production. */
export function melodyStartAsked(): boolean {
  try { return previewHost() && melodyStartIn(location.search) } catch { return false }
}
const asked = melodyStartAsked()

const until = (yes: () => boolean, ms: number, listen: (heard: () => void) => () => void): Promise<void> => new Promise((done) => {
  if (yes()) { done(); return }
  const finish = (): void => { clearTimeout(timer); off(); done() }
  const timer = setTimeout(finish, ms)
  const off = listen(() => { if (yes()) finish() })
})

/** Place it where `pubkey` stands, or bring up the one that is there. Resolves to its id, or null when it could not. */
export async function startAtMelodyChest(pubkey: string): Promise<string | null> {
  const mine = (): boolean => useCyberspace.getState().identity.pubkey === pubkey
  const S = useShards.getState
  await savedChainLoaded().catch(() => undefined)
  await until(() => !mine() || typeof chainStand() === 'object', STAND_WAIT_MS, (heard) => {
    const offRead = onChainRead(heard)
    const offStore = useCyberspace.subscribe(heard)
    return () => { offRead(); offStore() }
  })
  if (!mine()) return null
  // A first visit begins with the tour, which is not what was asked for.
  if (tutorialStarts(pubkey)) await until(() => useTutorial.getState().active, TOUR_WAIT_MS, (heard) => useTutorial.subscribe(heard))
  if (!mine()) return null
  if (useTutorial.getState().active) useTutorial.getState().end('skipped')
  if (S().pending || S().deployStatus === 'working') return null
  const here = (at: Position): string => regionOf(at, 0, HEIGHT)
  const standing = (): string | null => S().mine.find((d) => d.chest?.melody && d.chest.name === START_NAME && here(positionOf(d)) === here(useCyberspace.getState().cursor))?.eventId ?? null
  if (!standing()) {
    // LOCAL or not, a bag that is out there already goes out again with whatever joins it.
    if (S().mine.some((d) => d.published && d.height === HEIGHT && here(positionOf(d)) === here(useCyberspace.getState().cursor))) {
      useToast.getState().show({ label: 'NO MELODY CHEST', meta: 'You have things here on the relays. Stand somewhere else.', mark: 'build' })
      return null
    }
    if (useCyberspace.getState().live) useCyberspace.getState().setLive(false)
    S().startPlaceChest()
    S().setDeployHeight(HEIGHT)
    S().placeChest()
    await S().sealPlacedChest({ name: START_NAME, lock: { pubkey: '', label: MELODY_REQUIRES, kind: 'melody', melody: START_TUNE }, requires: MELODY_REQUIRES, contents: [{ kind: 'message', text: 'Well played.' }] })
    const why = S().deployError
    if (why && mine()) {
      S().cancelDeploy()
      useToast.getState().show({ label: 'NO MELODY CHEST', meta: why, mark: 'build' })
    }
  }
  const id = mine() ? standing() : null
  if (id) S().selectSecret(id)
  return id
}

/** Start beside a melody chest when the address asks for one (App). Returns what stops it. */
export function watchMelodyStart(): () => void {
  if (!asked) return () => {}
  let stopped = false
  const go = (pubkey: string): void => { void startAtMelodyChest(pubkey).catch(() => undefined) }
  go(useCyberspace.getState().identity.pubkey)
  const off = useCyberspace.subscribe((s, was) => { if (!stopped && s.identity.pubkey !== was.identity.pubkey) go(s.identity.pubkey) })
  return () => { stopped = true; off() }
}
