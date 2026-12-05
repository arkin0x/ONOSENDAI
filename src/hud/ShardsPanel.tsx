/**
 * ShardsPanel.tsx: the Create panel, your shards and hidden messages, in kinds.
 *
 * A MODEL is a named shard design that lives on this device; you open it in the
 * workshop and deploy copies. A DEPLOYED instance is one such copy, or a hidden
 * message, placed at a coordinate and published. Deleting a model and deleting
 * an instance are different acts with different warnings, so they live in
 * different sections. Tapping a deployment flies the scene to it and opens its
 * record. Placing anything (an object, a message, audio, an item, a chest or
 * a door) is BUILD mode's (BuildBar), not this panel's (arkinox, 2026-11-11:
 * the panel's own place buttons removed, BUILD has them all).
 */

import { useCyberspace } from '../store/useCyberspace'
import { copyLinedUp, useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { useBuilder } from '../store/useBuilder'
import { Explanation } from './Explanation'
import { PackagePlus, Rss, Wrench } from 'lucide-react'
import { MAIN_VIEW_MODES, useEffectiveModes } from '../store/modeOrder'
import { togglePlacing } from '../store/placeSession'
import { bagsOf, useStash } from './stash'
import { BagRow } from './StashModals'

/** How many bags the panel shows before VIEW ALL. */
const RECENT_BAGS = 3

/**
 * The BUILD bar's CHEST: a chest on the hide bar at once, to place first
 * (R18). One that BUILD mode ended under comes back with what was in it.
 */
export function sealAChest(): void {
  useStash.getState().close()
  const kept = useBuilder.getState().takeItemDraft('chest')
  useShards.getState().startPlaceChest(kept?.type === 'chest' ? { name: kept.name, lock: kept.lock, requires: kept.requires, contents: kept.contents } : null)
}

/** The BUILD bar's DOOR: a door on the hide bar at once, to place first (4.2). */
export function sealADoor(): void {
  useStash.getState().close()
  useShards.getState().startPlaceDoor()
}

export function ShardsPanel(): JSX.Element {
  const mine = useShards((s) => s.mine)
  const scanning = useShards((s) => s.scanning)
  const building = useBuilder((s) => s.active)
  const retired = useEffectiveModes() === MAIN_VIEW_MODES
  // EXIT BUILD waits for a lined-up deploy to be hidden or canceled, as B
  // and the bar's EXIT do (useBuilder `exit`).
  // A copy lined up after a placement does not hold it: EXIT stands it down.
  const deploying = useShards((s) => s.pending !== null && !copyLinedUp(s))

  const hiddenCount = mine.length
  const live = useCyberspace((s) => s.live)
  const broadcastError = useShards((s) => s.broadcastError)
  const localCount = mine.filter((d) => !d.published).length
  const bags = bagsOf(mine)

  return (
    <section className="panel panel--shards">
      <header className="panel__head">
        {/* CREATE (arkinox, 2026-10-10): the panel is where things are made and
            placed; the bags themselves are listed under VIEW ALL STASHED BAGS. */}
        <h2>Create</h2>
        <span className={`tag ${scanning ? 'tag--scan' : ''}`} title="What you have placed in cyberspace from this stash">{scanning ? 'SCANNING' : hiddenCount === 0 ? 'NOTHING PLACED' : `${hiddenCount} PLACED`}</span>
      </header>

      {/* The models themselves live in the workshop, which is where they are
          made, named and deleted. Listing them here grew a second scrolling
          box inside a scrolling panel, and the panel could not be scrolled
          past it. What the stash is for is what is hidden. */}
      <div className="shards__section">
        <div className="shards__modes">
          <button className="avatars__go shards__compose-open" onClick={() => useWorkshop.getState().openWorkshop()}>OPEN WORKSHOP</button>
          {/* Everyone's published objects, beside the workshop where yours are made (the Shard Feed). */}
          <button className="avatars__go shards__compose-open shards__feed" onClick={() => useStash.getState().openFeed()} title="Browse everyone's published objects: place one, or remix it as your own">
            <Rss className="shards__build-icon" size={13} strokeWidth={2.5} aria-hidden /> SHARD FEED
          </button>
          {/* BUILD mode, beside the workshop it is the other half of: the
              workshop makes objects, the Builder places them (useBuilder). */}
          {retired ? (
            // Past the tour BUILD is no mode (owner, 2026-12-03): BUILD opens VIEW (at MAIN's crosshair from MAIN) with
            // what can be placed at its cursor (store/placeSession.ts). Its word stayed BUILD (owner, 2026-12-05).
            <button
              className={`avatars__go shards__compose-open shards__build ${building ? 'is-on' : ''}`}
              aria-pressed={building}
              disabled={building && deploying}
              onClick={() => { togglePlacing() }}
              title={building && deploying ? 'Place or cancel what is lined up first' : building ? 'Close BUILD: VIEW stays' : 'Build: place objects and messages at the view\'s cursor, or where you are looking in MAIN'}
            ><PackagePlus className="shards__build-icon" size={13} strokeWidth={2.5} aria-hidden /> {building ? 'DONE PLACING' : 'BUILD'}</button>
          ) : <button
            className={`avatars__go shards__compose-open shards__build ${building ? 'is-on' : ''}`}
            aria-pressed={building}
            disabled={building && deploying}
            onClick={() => useBuilder.getState().toggle()}
            title={building && deploying ? 'Hide or cancel the placement first; leaving build mode would cancel it' : building ? 'Leave build mode, back to HOP at your avatar (B)' : 'Place objects and messages anywhere, without moving your avatar (B)'}
          >{building ? 'EXIT BUILD' : <><Wrench className="shards__build-icon" size={13} strokeWidth={2.5} aria-hidden /> BUILD</>}</button>}
        </div>
      </div>

      {mine.length > 0 && (
        <div className="shards__section">
          <span className="legend__label">Placed: hidden in cyberspace</span>
          {/* Anything deployed while LOCAL was signed and kept but never sent.
              It stays that way until it is broadcast, which needs LIVE. */}
          {localCount > 0 && (
            <span className="shards__note">
              {localCount === 1 ? 'One thing is' : `${localCount} things are`} on this device only.{' '}
              {live ? 'BROADCAST sends the region it is hidden in.' : 'Switch to LIVE to send them.'}
            </span>
          )}
          {broadcastError && <span className="shards__note shards__note--warn">{broadcastError}</span>}
          <ul className="avatars__list">
            {bags.slice(0, RECENT_BAGS).map((b) => (
              <BagRow key={b.lookupId} bag={b} onOpen={() => useStash.getState().openBag(b.lookupId)} />
            ))}
          </ul>
          <button className="avatars__go shards__compose-open" onClick={() => useStash.getState().openBags()}>VIEW ALL STASHED BAGS ({bags.length})</button>
        </div>
      )}

      <Explanation>
        Make 3D objects in the workshop. BUILD places objects, messages, audio,
        items, chests and doors, encrypted at a location in cyberspace for
        others to find. Everything you hide at one place travels together as
        one bag. Your list of hidden things is saved to the relay, encrypted so
        only you can read it. Any device signed in as you shows the same list.
        Nothing is saved while you are LOCAL, or if your signer has no NIP-44
        to encrypt it with. Settings has the switch to keep it on this device.
      </Explanation>
    </section>
  )
}
