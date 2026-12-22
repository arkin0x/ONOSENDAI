/**
 * BadgesPanel.tsx - BADGES, in the Bag (owner, 2026-12-19: "badges should go in the bag modal as a badge icon button
 * next to the codex button. i dont think they should be in the menu"): the milestone ladder's rungs, top to bottom in
 * the order the NEXT chip walks them (lib/ladder/rungs.ts). The Bag's Award button on its title line shows it
 * (terrain/TerrainView.tsx BAG_ICON_TABS), and so does the NEXT card's OPEN BADGES (openBagOn('badges')).
 *
 * | Row | It shows |
 * |---|---|
 * | earned | the badge lit, its name, its directions, the day it was earned |
 * | the goal now | the badge outlined in the house cyan, its name, its directions, NEXT |
 * | later | a lock, its name and directions dimmed |
 *
 * Every row says what counts, earned or not (owner, 2026-12-19: "each badge should show its hint/instructions even after
 * being earned"). A rung whose reward is a blueprint says so under its directions (BLUEPRINT and the blueprint's name).
 * While a rung was earned since BADGES was last seen, the Bag's Award button carries a dot; it goes once the list has been
 * on screen a moment (store/useLadder.ts markBadgesSeen). The heading's count is how many are earned.
 *
 * Device-local: nothing here is published, and there is no CLAIM yet (decisions 2 to 4 are open).
 *
 * FEATS, the badges outside the ladder, follow the rungs under their own heading (hud/FeatsPanel.tsx); a tier earned
 * there puts the same dot on the Award button, and is seen with the rest.
 *
 * The look: the house chamfer on every badge, white text, lucide icons, the bag's own section heading (drawn from the
 * FUI achievement lists and augmented-ui's cut corners the owner likes; no dependency).
 */

import { useEffect, useRef } from 'react'
import { DraftingCompass } from 'lucide-react'
import { currentRung, earnedCount, hasUnseen } from '../lib/ladder/ladder'
import type { LadderRung } from '../lib/ladder/rungs'
import { giftByCard } from '../lib/blueprint/gameBlueprint'
import { ladderRungs, markBadgesSeen, useLadder } from '../store/useLadder'
import { featsUnseen } from '../lib/feats/feats'
import { markFeatsSeen, useFeats } from '../store/useFeats'
import { FeatsList } from './FeatsPanel'
import { useCyberspace } from '../store/useCyberspace'
import { Explanation } from './Explanation'
import { BadgeMedal } from './BadgeMedal'

/** How long the list is on screen before what was new is no longer new, ms: long enough for the dot to be seen. */
export const SEEN_AFTER_MS = 2000

/** A day, short ("Dec 19, 2026"). */
export function dayWords(unixS: number): string {
  return new Date(unixS * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** The blueprint a rung rewards, by name, or null. */
export function rewardName(rung: LadderRung): string | null {
  if (!rung.reward) return null
  return giftByCard(rung.reward.card)?.title.replace(/^The /, '') ?? null
}

/** Whether a badge was earned that BADGES has not shown yet: the Bag's Award button's dot. */
export function useBadgesUnseen(): boolean {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const featsOwner = useFeats((s) => s.owner)
  const feats = useFeats((s) => s.progress)
  return (!!owner && owner === me && hasUnseen(progress)) || (!!featsOwner && featsOwner === me && featsUnseen(feats))
}

function Row({ rung, at, isGoal }: { rung: LadderRung; at: number | undefined; isGoal: boolean }): JSX.Element {
  const earned = at !== undefined
  const state = earned ? 'earned' : isGoal ? 'goal' : 'later'
  const prize = rewardName(rung)
  return (
    <li className={`badges__row badges__row--${state} chamfered`} aria-current={isGoal ? 'step' : undefined}>
      <BadgeMedal rung={rung} state={state} />
      <span className="badges__text">
        <span className="badges__top">
          <span className="badges__name">{rung.title}</span>
          {earned ? <span className="badges__date">{dayWords(at)}</span> : isGoal ? <span className="tag badges__next">NEXT</span> : null}
        </span>
        <span className="badges__goal">{rung.goal}</span>
        {prize && (
          <span className="badges__prize">
            <DraftingCompass size={11} strokeWidth={2.25} aria-hidden />
            <span>BLUEPRINT: {prize.toUpperCase()}</span>
          </span>
        )}
      </span>
    </li>
  )
}

/** The rungs as rows, and the moment on screen that makes what was new seen. */
export function BadgesList(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const rungs = ladderRungs()
  const mine = owner === me
  const goal = mine ? currentRung(rungs, progress) : rungs[0]
  // A feat's tier earned since (hud/FeatsPanel.tsx, the group under these rows) is new too, and seen with them.
  const featsOwner = useFeats((s) => s.owner)
  const feats = useFeats((s) => s.progress)
  const unseen = (mine && hasUnseen(progress)) || (featsOwner === me && featsUnseen(feats))

  // On screen for a moment: what was earned is no longer new.
  const body = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = body.current
    if (!unseen || !el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | null = null
    const seen = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting)
      if (visible && !timer) timer = setTimeout(() => { markBadgesSeen(); markFeatsSeen() }, SEEN_AFTER_MS)
      if (!visible && timer) { clearTimeout(timer); timer = null }
    })
    seen.observe(el)
    return () => { seen.disconnect(); if (timer) clearTimeout(timer) }
  }, [unseen])

  return (
    <ol className="badges" ref={body}>
      {rungs.map((r) => <Row key={r.id} rung={r} at={mine ? progress.earned[r.id] : undefined} isGoal={goal?.id === r.id} />)}
    </ol>
  )
}

/** BADGES in the Bag: the heading and its count, the rows scrolling under it, what it is folded behind EXPLAIN. */
export function BagBadges(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const rungs = ladderRungs()
  const count = owner === me ? earnedCount(rungs, progress) : 0
  return (
    <div className="bagbadges">
      <h3 className="bagsection bagbadges__head">
        <span className="bagsection__word">BADGES</span>
        <span className="bagsection__rule" aria-hidden="true" />
        <span className="codex__count" aria-label={`${count} of ${rungs.length} earned`}>{count} / {rungs.length}</span>
      </h3>
      <div className="bagbadges__scroll">
        <BadgesList />
        <FeatsList />
        <Explanation pillClassName="chamfered">Kept on this device. Each badge counts once and stays.</Explanation>
      </div>
    </div>
  )
}
