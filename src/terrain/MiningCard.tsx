/**
 * MiningCard.tsx - the card of a thing in the BAG's MINING, opened by touching and holding its tile, or by a right click
 * (terrain/holdCard.ts; owner, 2026-12-25: "I like the modal that appears when you touch a newly compiled item before
 * collecting it. thats what i want to see when you touch and hold a mining item"). It is that card (PrizePanel.tsx
 * PrizeCardView): the same look, the thing's name and picture, and what it is in the words its blueprint's card has
 * (lib/blueprint/gameCard.ts toolWhat). It has no maker line and no TAKE: it is yours already. A block of the ground has
 * no words of its own yet, so its card says only its name. Closing it changes nothing; it goes when the bag does.
 */

import { useEffect } from 'react'
import { create } from 'zustand'
import type { Prize } from '../lib/blueprint/format'
import { isBlockPrize } from '../lib/blueprint/gameCard'
import { isMade } from '../lib/terrain/blocks'
import { useTerrain } from '../store/useTerrain'
import { useModalStack } from '../hud/modalStack'
import { useFreshPress } from '../hooks/usePressGuard'
import { GAME_GLOW, PrizeCardView, prizeWhat } from './PrizePanel'

/** A thing in MINING as its card shows it: the tile's name, and the prize its blueprint makes (for its picture and words). */
export interface MiningItem { name: string; prize: Prize }

export const useMiningCard = create<{ item: MiningItem | null }>(() => ({ item: null }))
export const openMiningCard = (item: MiningItem): void => useMiningCard.setState({ item })
export const closeMiningCard = (): void => useMiningCard.setState({ item: null })

/** What the card says a thing is: its blueprint card's words; a block of the ground has none yet. */
export const miningWhat = (prize: Prize): string => (isBlockPrize(prize) && !isMade(prize.block) ? '' : prizeWhat(prize))

export function MiningCard(): JSX.Element | null {
  const item = useMiningCard((s) => s.item)
  const sheet = useTerrain((s) => s.sheet)
  useModalStack(!!item, closeMiningCard)
  // It opens under the finger still holding the tile: that finger's lift presses nothing on it (hooks/usePressGuard.ts).
  useFreshPress('.prize-card', !!item)
  // The bag gone (closed, or TERRAIN left): its card goes with it.
  useEffect(() => { if (item && !sheet) closeMiningCard() }, [item, sheet])
  if (!item || !sheet) return null
  return <PrizeCardView prize={item.prize} name={item.name} glow={GAME_GLOW} what={miningWhat(item.prize)} onClose={closeMiningCard} />
}
