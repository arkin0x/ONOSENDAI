/**
 * BlueprintUnlockChip.tsx - NEW BLUEPRINT, in the instrument stack's toast group: the moment a blueprint is earned
 * (owner, 2026-12-16: "when you get a blueprint because you found a block that the blueprint uses, we need something
 * juicier. Right now you get a toast that goes away silently and tapping it does literally nothing").
 *
 * WHAT IT IS. A plate with the blueprint's own picture, the 80px chamfered model its row and tile have (orange for an
 * item blueprint, with its hammer tab), NEW BLUEPRINT, its name, and OPEN. It stays until it is opened or put away
 * with its ✕: no clock (store/blueprintUnlock.ts). Several earned at once wait their turn, one chip at a time.
 *
 * THE MOMENT, once, the first time it is on screen, about a second and a half (lib/blueprint/unlockReveal.ts): the
 * picture starts as smoke, the game's own word for a block not known yet, and its blocks come out of it layer by
 * layer; a light crosses the plate, its line flares white and a glow breathes out once; five soft ticks and a bell
 * sound with it (lib/sfx.ts NEW_BLUEPRINT, through the Sound effects gates). Then it is still: nothing animates and
 * no timer runs while it waits. Under reduced motion there is no motion at all (the picture whole, the plate at
 * rest); the sound still plays. A chip folded away and brought back, or one mounted again, is drawn at rest.
 *
 * OPEN. A tap or click anywhere on it but the ✕ opens the bag on BLUEPRINTS at that card, lit, scrolled to and picked
 * (terrain/openBag.ts openBagOn, as the menu's tile does), and the chip goes. With the mouse captured it cannot be
 * clicked, so the offer's key opens it too (hud/shardOffer.ts SHARD_OFFER_CODE, Y: "open what is offered"; a shard
 * offered at the same time has the key first), printed on OPEN as a keycap, with a mouse only. It never takes the
 * mouse, the focus or the scene's input by itself, and is on no Escape stack.
 */

import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { dialogOpen } from '../hooks/useEscape'
import { modeCardOpen } from '../hooks/useMouseLock'
import { sfx } from '../lib/sfx'
import type { BlueprintCard } from '../lib/blueprint/blueprintDb'
import { REVEAL_MS, REVEAL_START_MS, REVEAL_STEPS, REVEAL_STEP_MS, assembledView, firstStep } from '../lib/blueprint/unlockReveal'
import { dismissBlueprintUnlock, keepUnlocksOf, markUnlockPlayed, useBlueprintUnlock, type BlueprintUnlock } from '../store/blueprintUnlock'
import { customModesApply } from '../store/modeOrder'
import { useBlueprints } from '../store/useBlueprints'
import { useCyberspace } from '../store/useCyberspace'
import { openBagOn } from '../terrain/openBag'
import { BlueprintModel } from './blueprint/BlueprintModel'
import { ITEM_STYLE, ItemTab, cardViews, itemChamfer, type CardViews } from './blueprint/BlueprintsModal'
import { SHARD_OFFER_KEY } from './shardOffer'
import { Chamfer, THUMB_PX } from './ui/Chamfer'

/** The words over the name. */
export const NEW_BLUEPRINT_LABEL = 'NEW BLUEPRINT'
/** Its one action. */
export const OPEN_LABEL = 'OPEN'

/** The chip's tap: the bag on BLUEPRINTS at that card, lit and picked, and the chip gone. */
export function openBlueprintUnlock(rowKey: string): void {
  dismissBlueprintUnlock(rowKey)
  openBagOn('blueprints', { focus: rowKey })
}

/** The unlock the chip stands for now: the oldest waiting for the identity on screen whose card is still held and not archived. */
export function unlockOnScreen(queue: readonly BlueprintUnlock[], me: string, cards: readonly BlueprintCard[]): { unlock: BlueprintUnlock; card: BlueprintCard; views: CardViews } | null {
  for (const unlock of queue) {
    if (unlock.owner !== me) continue
    const card = cards.find((c) => c.rowKey === unlock.rowKey)
    const views = card && !card.archived ? cardViews(card) : null
    if (card && views) return { unlock, card, views }
  }
  return null
}

/** How many NEW BLUEPRINT chips are drawn now: the key acts only on a chip you can see (as hud/ShardOfferChip.tsx). */
let drawnChips = 0

/**
 * The offer's key pressed with no shard offered (terrain/TerrainView.tsx in MAIN, hooks/useKeyboard.ts elsewhere, both
 * past the tour): the blueprint on the chip opens in the bag, as its tap does. Left alone, false: no chip drawn, or a
 * dialog, the menu or a mode's own card up (hud/ShardOfferChip.tsx openOfferByKey, the same rule). A held key opens once.
 */
export function openUnlockByKey(repeat: boolean): boolean {
  if (drawnChips <= 0 || dialogOpen() || modeCardOpen()) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  const now = unlockOnScreen(useBlueprintUnlock.getState().queue, useCyberspace.getState().identity.pubkey, useBlueprints.getState().cards)
  if (!now) return false
  if (!repeat) openBlueprintUnlock(now.unlock.rowKey)
  return true
}

export function BlueprintUnlockChip(): JSX.Element | null {
  const me = useCyberspace((s) => s.identity.pubkey)
  const queue = useBlueprintUnlock((s) => s.queue)
  const cards = useBlueprints((s) => s.cards)
  // Another identity on screen: what waited for the last one is let go.
  useEffect(() => { keepUnlocksOf(me) }, [me])
  const now = unlockOnScreen(queue, me, cards)
  if (!now) return null
  // Keyed by its card, so the next one waiting plays its own moment.
  return <UnlockPlate key={now.unlock.rowKey} unlock={now.unlock} card={now.card} views={now.views} />
}

function UnlockPlate({ unlock, card, views }: { unlock: BlueprintUnlock; card: BlueprintCard; views: CardViews }): JSX.Element {
  const reduced = useReducedMotion()
  // Decided once, as it comes on screen: its moment plays only if it has not, and never under reduced motion.
  const [first] = useState(() => firstStep(unlock.played, reduced))
  const [step, setStep] = useState(first)
  const [revealing, setRevealing] = useState(first < REVEAL_STEPS)

  useEffect(() => {
    drawnChips += 1
    return () => { drawnChips -= 1 }
  }, [])

  useEffect(() => {
    // Read live, not from the render: a mount's effect may run twice (StrictMode), and the sound plays once.
    const waiting = useBlueprintUnlock.getState().queue.find((u) => u.rowKey === unlock.rowKey)
    if (waiting && !waiting.played) {
      markUnlockPlayed(unlock.rowKey)
      sfx.play('blueprint')
    }
    if (first >= REVEAL_STEPS) return
    let n = 0
    let stepper: ReturnType<typeof setInterval> | undefined
    setStep(0)
    const start = setTimeout(() => {
      const next = (): void => {
        n += 1
        setStep(n)
        if (n >= REVEAL_STEPS && stepper !== undefined) clearInterval(stepper)
      }
      next()
      stepper = setInterval(next, REVEAL_STEP_MS)
    }, REVEAL_START_MS)
    const end = setTimeout(() => setRevealing(false), REVEAL_MS)
    return () => { clearTimeout(start); clearTimeout(end); if (stepper !== undefined) clearInterval(stepper) }
  }, [unlock.rowKey, first])

  const name = views.record.title
  const whole = views.full ?? views.finder
  // Reduced motion asked for while it plays: whole at once.
  const at = reduced ? REVEAL_STEPS : step
  const thumb = itemChamfer(card)
  const keyed = customModesApply()
  return (
    <div className={`bp-unlock${revealing && !reduced ? ' is-revealing' : ''}`} style={ITEM_STYLE} data-unlock={unlock.rowKey} data-item={thumb.item || undefined}>
      <div className="bp-unlock__plate chamfered">
        <button type="button" className="bp-unlock__open" onClick={() => openBlueprintUnlock(unlock.rowKey)} aria-label={`${name}, a new blueprint: open it in your bag`} aria-keyshortcuts={keyed ? SHARD_OFFER_KEY : undefined}>
          <span className="bp-unlock__thumb">
            <Chamfer size={THUMB_PX} className={thumb.className || undefined}>
              {/* Still once whole: drawn once, no smoke drifting and nothing cycling while the chip waits. */}
              <BlueprintModel view={assembledView(whole, at)} size={THUMB_PX} label={name} still={at >= REVEAL_STEPS} />
              {thumb.item && <ItemTab />}
            </Chamfer>
          </span>
          <span className="bp-unlock__text">
            <span className="bp-unlock__kicker">{NEW_BLUEPRINT_LABEL}</span>
            <span className="bp-unlock__rule" aria-hidden="true" />
            <span className="bp-unlock__name">{name}</span>
            <span className="bp-unlock__act" aria-hidden="true">
              <span className="bp-unlock__go chamfered">{OPEN_LABEL}<ChevronRight size={12} strokeWidth={3} /></span>
              {keyed && <kbd className="bp-unlock__key">{SHARD_OFFER_KEY}</kbd>}
            </span>
          </span>
        </button>
        <button type="button" className="bp-unlock__close" onClick={() => dismissBlueprintUnlock(unlock.rowKey)} aria-label={`Dismiss ${name}`}>✕</button>
        <span className="bp-unlock__sheen" aria-hidden="true" />
      </div>
      <span className="sr-only" role="status">{unlock.found}</span>
    </div>
  )
}
