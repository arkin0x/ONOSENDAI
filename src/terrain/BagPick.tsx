/**
 * BagPick.tsx - the line over the BAG's list (unified BAG plan, decision 1, ruled A): one line, its height kept
 * whatever it says, so nothing under it moves.
 *
 * - Opened for an empty slot, and on RESOURCES always: "Tap a shard to equip it in slot 5." (a tap equips).
 * - Opened any other way, nothing picked: "Tap a shard to place or equip it."
 * - SHARDS on FEED, where a tile's own buttons place a copy or remix it: what a tap on one does.
 * - A tile or row picked: its name, then PLACE and EQUIP n side by side. PLACE closes the bag and lines it up where
 *   its own PLACE always did (terrain/bagPlace.ts); EQUIP n puts it in the first free slot (or the one it is in), or
 *   the hotbar slot tapped under the bag (terrain/SlotStrip.tsx useSlotPick). Something that cannot be placed says why.
 * - A refusal (a tool's slot, the hotbar still loading, the tour) for a moment, in its place.
 *
 * Its words may take two lines (a refusal, the why under a name), in a height kept for two, so none is cut off.
 *
 * Esc lets go of what is picked before it closes the bag.
 */

import { MapPin } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { useEscape } from '../hooks/useEscape'
import { ToSlotButton } from './SlotStrip'
import { noteFilled, noteRefused, pickInBag, useBagOpen, type FillTab } from './bagOpen'
import { placeEntryFromBag } from './bagPlace'

/** What a tap on each tab's tiles is about, in the line's words. */
export const BAG_THING: Record<FillTab, string> = { resources: 'a block', shards: 'a shard', items: 'an item', blueprints: 'a blueprint' }

/** SHARDS' line on FEED: a tile's own buttons place a copy or remix it, and a tap opens its card. */
export const FEED_LINE = 'Tap a shard to see who made it.'

/** The line's words with nothing picked: equip into the slot (`forSlot`, or blocks), else place or equip; FEED's own. */
export function bagLine(tab: FillTab, forSlot: boolean, slot: number, feed = false): string {
  if (tab === 'shards' && feed) return FEED_LINE
  return forSlot || tab === 'resources' ? `Tap ${BAG_THING[tab]} to equip it in slot ${slot}.` : `Tap ${BAG_THING[tab]} to place or equip it.`
}

export function BagPick({ tab }: { tab: FillTab }): JSX.Element {
  const slot = useTerrain((s) => s.inventory.slot) + 1
  const forSlot = useBagOpen((s) => s.forSlot)
  const said = useBagOpen((s) => s.refusal)
  const feed = useBagOpen((s) => tab === 'shards' && s.source === 'feed')
  const pick = useBagOpen((s) => (s.pick && s.pick.tab === tab && !s.forSlot ? s.pick : null))
  useEscape('modal', pick !== null, () => pickInBag(null))
  let body: JSX.Element | string
  if (said) body = <span className="bagpick__words">{said}</span>
  else if (!pick) body = <span className="bagpick__words">{bagLine(tab, forSlot, slot, feed)}</span>
  else {
    const entry = pick.entry
    body = (
      <>
        {entry ? <span className="bagpick__name" title={pick.name}>{pick.name}</span> : (
          // Can't be placed: its name over why, in plain words, two short lines in the line's own height.
          <span className="bagpick__stack">
            <span className="bagpick__name" title={pick.name}>{pick.name}</span>
            <span className="bagpick__why">{pick.why}</span>
          </span>
        )}
        {entry && (
          <span className="bagpick__acts">
            <button
              type="button"
              className="bagpick__btn bagpick__place chamfered"
              title="Put it in the world where you aim: the cards open there"
              onClick={(ev) => { ev?.currentTarget?.blur?.(); noteRefused(placeEntryFromBag(tab, entry)) }}
            ><MapPin size={13} strokeWidth={2.25} aria-hidden />PLACE</button>
            <ToSlotButton entry={entry} className="bagpick__btn bagpick__equip" onEquipped={() => noteFilled(tab)} />
          </span>
        )}
      </>
    )
  }
  return <div className={`terrain-sheet__sub bagpick${pick ? ' is-picked' : ''}`} role="status">{body}</div>
}
