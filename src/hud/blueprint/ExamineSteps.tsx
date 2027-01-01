/**
 * ExamineSteps.tsx - EXAMINE from one blueprint to the next: a block on the sheet with a blueprint of its own, held
 * here, opens that one, and the arrow in the header goes back (owner, 2026-12-23: "give you a back arrow in the header
 * that looks like an undo button that lets you go back to the blueprint you were on. This stack could go deep, so make
 * sure that the undo works no matter how many layers you go"). Every place that opens a sheet opens it here.
 *
 * Each sheet on the way is only its card and its place (scroll, view, the tile it was left by, whether its layers have settled); the one in
 * sight is the only one drawn. A card is looked up as it is shown, so one changed meanwhile is shown as it is now, and
 * one no longer held is stepped over. Closing closes them all, and the next opening starts anew.
 */

import { useRef, useState } from 'react'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { isGameCard } from '../../lib/blueprint/gameCard'
import { MATERIAL_RECIPES } from '../../lib/materials/materialRecipes'
import { useBlueprints } from '../../store/useBlueprints'
import { useModalStack } from '../modalStack'
import { cardViews, useCardSheet, type CardViews } from './cardSheet'
import { ExamineSheet, type ExamineBlueprint, type ExamineMaker, type KeptScroll, type SheetSteps } from './ExamineSheet'

/** A sheet's place while another is over it. */
type Place = Pick<KeptScroll, 'at' | 'view'> & Required<Pick<KeptScroll, 'clock' | 'tile' | 'size'>>
/** A sheet stepped to. */
interface Step { n: number; rowKey: string; place: Place }

const newPlace = (keep?: KeptScroll): Place => ({ at: keep?.at ?? null, view: keep?.view, clock: { current: null }, tile: { current: -1 }, size: keep?.size ?? { current: null } })
const keepIn = (place: Place, keep?: KeptScroll): KeptScroll => ({
  ...place,
  save: (at) => { place.at = at; keep?.save(at) },
  saveView: (view) => { place.view = view; keep?.saveView?.(view) },
})

/** The card held whose blueprint makes `block`: a material's own (the smaller of Hullplate's two first), or null for a plain block and for one not held. */
export function cardOfBlock(cards: readonly BlueprintCard[], block: number): BlueprintCard | null {
  for (const r of MATERIAL_RECIPES) {
    const card = r.id === block ? cards.find((c) => isGameCard(c) && c.record.id === r.cardId) : undefined
    if (card && cardViews(card)) return card
  }
  return null
}

/** EXAMINE, and every sheet stepped to from it. `keep` is the first one's place alone (the pinned blueprint's). */
export function Examine({ bp, maker, onClose, keep }: { bp: ExamineBlueprint; maker?: ExamineMaker; onClose: () => void; keep?: KeptScroll }): JSX.Element {
  useModalStack(true, onClose)
  const cards = useBlueprints((s) => s.cards)
  const [first] = useState(() => newPlace(keep))
  const [steps, setSteps] = useState<readonly Step[]>([])
  const taken = useRef(0)
  const held = steps.flatMap((step) => {
    const card = cards.find((c) => c.rowKey === step.rowKey), views = card && cardViews(card)
    return views ? [{ step, card, views }] : []
  })
  const way: SheetSteps = {
    open: (block) => {
      const card = cardOfBlock(cards, block)
      return card && (() => setSteps([...held.map((h) => h.step), { n: ++taken.current, rowKey: card.rowKey, place: newPlace() }]))
    },
    back: held.length > 0 ? () => setSteps(held.slice(0, -1).map((h) => h.step)) : undefined,
    taken: taken.current > 0,
  }
  const top = held[held.length - 1]
  return top
    ? <CardSheet key={top.step.n} card={top.card} views={top.views} onClose={onClose} keep={keepIn(top.step.place)} steps={way} />
    : <ExamineSheet bp={bp} maker={maker} onClose={onClose} keep={keepIn(first, keep)} steps={way} />
}

function CardSheet({ card, views, ...rest }: { card: BlueprintCard; views: CardViews; onClose: () => void; keep: KeptScroll; steps: SheetSteps }): JSX.Element {
  return <ExamineSheet {...useCardSheet(card, views)} {...rest} />
}
