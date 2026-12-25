/**
 * melodyStart.ts: a chest and a door that open to a melody, already placed side by
 * side ahead of you, the chest's card up, so playing is one tap away. PREVIEW ONLY, as
 * the grants are (lib/blueprint/devGrant.ts previewHost): `?melody=1`, and on
 * production the address does nothing.
 *
 * They are ordinary ones of yours, sealed as SEAL A CHEST does, but a preview
 * talks to the real relays and nobody asked for these to be out there. So
 * they never go to one, LIVE turned on again or not (store/melodySeal.ts
 * isTestTune), and LIVE is turned off first, as the swarm's grant does
 * (store/useTerrain.ts), so that nobody waits for it out there. Asked again where they stand already, they
 * are shut again and nothing new is made. Whoever signs in later in the visit
 * gets one too, once it is known where they stand.
 */

import { previewHost } from '../lib/blueprint/devGrant'
import { voidsirenLent } from '../lib/voidsiren/item'
import { MELODY_REQUIRES } from '../lib/melody/format'
import { chainStand, onChainRead, savedChainLoaded, useCyberspace } from './useCyberspace'
import { START_DOOR_TUNE, START_TUNE } from './melodySeal'
import { forgetOpened } from './useOpenedChests'
import { positionOf, regionOf, useShards, type MyDeployment } from './useShards'
import { enterTerrainMode } from './padMode'
import { useToast } from './useToast'
import { tutorialStarts, useTutorial } from './useTutorial'

export const START_NAME = 'Singing Box'
export const START_DOOR_NAME = 'Singing Gate'
/** Side by side a few steps ahead of you: how far across, and how far ahead, gibsons. */
const ACROSS = 1n, AHEAD = 3n
/** Near enough to where you stand to be the one put down for you. */
const NEAR = 16n
const START = [
  { name: START_NAME, door: false, tune: START_TUNE, across: -ACROSS },
  { name: START_DOOR_NAME, door: true, tune: START_DOOR_TUNE, across: ACROSS },
] as const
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
  const you = useCyberspace.getState().cursor
  const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > NEAR
  const standing = (name: string): MyDeployment | undefined => S().mine.find((d) => { const at = positionOf(d); return d.chest?.melody && d.chest.name === name && !far(at.x, you.x) && !far(at.y, you.y) && !far(at.z, you.z) })
  for (const { name, door, tune, across } of START) {
    const was = standing(name)
    // Opened on an earlier visit: shut again, to be played once more.
    if (was) { forgetOpened(pubkey, was.eventId, was.chest!.lockPubkey); continue }
    const spot = { ...you, x: you.x + across, z: you.z + AHEAD }, heres = [regionOf(spot, 0, HEIGHT), regionOf(you, 0, HEIGHT)]
    // It cannot join a bag that is out there: said in its own words, before anything is placed.
    if (S().mine.some((d) => d.published && d.height === HEIGHT && heres.includes(regionOf(positionOf(d), 0, HEIGHT)))) {
      useToast.getState().show({ label: 'NO MELODY CHEST', meta: 'You have things here on the relays. Stand somewhere else.', mark: 'build' })
      return null
    }
    if (useCyberspace.getState().live) useCyberspace.getState().setLive(false)
    if (door) S().startPlaceDoor()
    else S().startPlaceChest()
    S().setDeployHeight(HEIGHT)
    // Put down ahead of you: the cursor goes there for that moment alone.
    useCyberspace.setState({ cursor: spot })
    S().placeChest()
    useCyberspace.setState({ cursor: you })
    await S().sealPlacedChest({ name, lock: { pubkey: '', label: MELODY_REQUIRES, kind: 'melody', melody: tune }, requires: MELODY_REQUIRES, contents: door ? [] : [{ kind: 'message', text: 'Well played.' }] })
    const why = S().deployError
    if (why && mine()) {
      S().cancelDeploy()
      useToast.getState().show({ label: 'NO MELODY CHEST', meta: why, mark: 'build' })
    }
    if (!mine()) return null
  }
  const id = mine() ? standing(START_NAME)?.eventId ?? null : null
  // With a Voidsiren lent for the visit (?voidsiren=1): in GO, standing in front of both.
  if (id && voidsirenLent()) enterTerrainMode({ noFall: true })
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
