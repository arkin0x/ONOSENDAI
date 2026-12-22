/**
 * BagPick.tsx - EQUIP and PLACE over the BAG's list (unified BAG plan, decision 1, ruled A; owner, 2026-12-05 evening:
 * "I think the EQUIP button should be left of the PLACE button", "Just say EQUIP", "PLACE doesnt need a map pin icon").
 * One line, its height kept whatever it holds, so nothing under it moves. It stands under the tab's own sub-tabs, right
 * over the list it acts on (SHARDS, ITEMS and BLUEPRINTS draw it there); MINING has none, since a tap on a block or a
 * tool equips it.
 *
 * - Nothing picked: EQUIP and PLACE, both disabled.
 * - A tile or row picked: EQUIP puts it in the first free slot (or the one it is in), or the hotbar slot tapped under
 *   the bag (terrain/SlotStrip.tsx ToSlotButton); the slot's outline closes in on it (terrain/SlotPulse.tsx), so no
 *   words say which. PLACE closes the bag and lines it up where its own PLACE always did (terrain/bagPlace.ts).
 * - Picked but neither placeable nor equippable (found, not made by you; archived; the game's own blueprint): both
 *   disabled, the reason in their tooltip. The row already says who made it, so no words repeat it here.
 * - On FEED (SHARDS' and KEY ITEMS'), whose rows are listings with buttons of their own: no line and no space kept
 *   for one, so FEED's list starts right under its tabs and search (owner, 2026-12-05 evening: no "Tap a ___ to ..."
 *   line on any tab; review of #1156: a kept space reads as something missing). A refusal from there (a copy that
 *   could not be placed) floats over the top of the list for its moment, taking no room, so nothing moves.
 * - What is picked counts only while its row is in the list shown (`shown`): a search, a folder, a kind or a view that
 *   hides it lets go of it (the panels drop it as they change), and the buttons go off here too, so EQUIP and PLACE
 *   never act on a row that is not on screen.
 * - A refusal (the hotbar still loading, a placement already lined up, the tour) for a moment, in its place.
 * - `equip` false (SHARDS, owner, 2026-12-10): no EQUIP, since a tap on a tile equips it, as MINING's blocks go.
 * - `lead`: a button of the tab's own at the line's left, standing in the same spot whatever is picked or said (SHARDS'
 *   NEW, owner, 2026-12-10).
 *
 * Esc lets go of what is picked before it closes the bag.
 */

import type { ReactNode } from 'react'
import { useEscape } from '../hooks/useEscape'
import { ToSlotButton } from './SlotStrip'
import { noteFilled, noteRefused, pickInBag, useBagOpen, type FillTab } from './bagOpen'
import { placeEntryFromBag } from './bagPlace'

/** EQUIP's and PLACE's tooltip with nothing picked. */
export const NOTHING_PICKED = 'Choose something in the list first'

/** PLACE's tooltip when it can be pressed. */
export const PLACE_TITLE = 'Put it in the world where you aim: the cards open there'

/**
 * `shown`: whether a row is in the list on screen now (its pick key); left out, every pick counts. `feed`: the list is
 * FEED's (SHARDS works that out itself).
 */
export function BagPick({ tab, shown, feed: feedList = false, lead, equip = true }: { tab: FillTab; shown?: (key: string) => boolean; feed?: boolean; lead?: ReactNode; equip?: boolean }): JSX.Element {
  const said = useBagOpen((s) => s.refusal)
  const feed = useBagOpen((s) => feedList || (tab === 'shards' && s.source === 'feed'))
  const held = useBagOpen((s) => (s.pick && s.pick.tab === tab ? s.pick : null))
  const pick = held && (!shown || shown(held.key)) ? held : null
  useEscape('modal', pick !== null, () => pickInBag(null))
  // FEED: no line, no room kept; only a refusal, floating over the list's top for its moment.
  if (feed) return <div className="bagpick-feed" role="status">{said && <span className="bagpick-feed__words">{said}</span>}</div>
  let body: JSX.Element
  if (said) body = <span className="bagpick__words">{said}</span>
  else {
    const entry = pick?.entry ?? null
    // Why both are off: nothing picked, or what is picked cannot be either (in plain words, from bagPlace.ts).
    const why = pick ? pick.why ?? NOTHING_PICKED : NOTHING_PICKED
    body = (
      <span className="bagpick__acts">
        {!equip ? null : entry
          ? <ToSlotButton entry={entry} className="bagpick__btn bagpick__equip" onEquipped={() => noteFilled(tab)} />
          : <button type="button" className="toslot chamfered bagpick__btn bagpick__equip" disabled title={why}>EQUIP</button>}
        <button
          type="button"
          className="bagpick__btn bagpick__place chamfered"
          disabled={!entry}
          title={entry ? PLACE_TITLE : why}
          onClick={(ev) => { ev?.currentTarget?.blur?.(); if (entry) noteRefused(placeEntryFromBag(tab, entry)) }}
        >PLACE</button>
      </span>
    )
  }
  return <div className={`terrain-sheet__sub bagpick${pick ? ' is-picked' : ''}`} role="status">{lead}{body}</div>
}
