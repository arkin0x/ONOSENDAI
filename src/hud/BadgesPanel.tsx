/**
 * BadgesPanel.tsx - BADGES in the menu, right after ITEMS (MILESTONE-LADDER-2026-12-11 part 3, decision 12): the
 * milestone ladder's rungs, top to bottom in the order the NEXT chip walks them (lib/ladder/rungs.ts).
 *
 * | Row | It shows |
 * |---|---|
 * | earned | the badge lit, its name, the day it was earned |
 * | the goal now | the badge outlined in the house cyan, its name, NEXT, and one line: what counts |
 * | later | a lock, its name dimmed |
 *
 * A rung whose reward is a blueprint says so under its name (BLUEPRINT and the blueprint's name), earned or not. The
 * title carries a dot while a rung was earned since the panel was last seen; it goes once the panel has been on screen
 * a moment (store/useLadder.ts markBadgesSeen). The header's count is how many are earned.
 *
 * Device-local: nothing here is published, and there is no CLAIM yet (decisions 2 to 4 are open).
 *
 * The look: the house chamfer on every badge, white text, lucide icons, one row height per kind of row so nothing moves
 * as a rung is earned while the panel is open (drawn from the FUI achievement lists and augmented-ui's cut corners the
 * owner likes; no dependency).
 */

import { useEffect, useRef } from 'react'
import { Award, DraftingCompass, Lock } from 'lucide-react'
import { currentRung, earnedCount, hasUnseen } from '../lib/ladder/ladder'
import type { LadderRung } from '../lib/ladder/rungs'
import { giftByCard } from '../lib/blueprint/gameBlueprint'
import { ladderRungs, markBadgesSeen, useLadder } from '../store/useLadder'
import { useCyberspace } from '../store/useCyberspace'
import { Explanation } from './Explanation'

/** How long the panel is on screen before what was new is no longer new, ms: long enough for the dot to be seen. */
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

function Row({ rung, at, isGoal }: { rung: LadderRung; at: number | undefined; isGoal: boolean }): JSX.Element {
  const earned = at !== undefined
  const state = earned ? 'earned' : isGoal ? 'goal' : 'later'
  const prize = rewardName(rung)
  return (
    <li className={`badges__row badges__row--${state} chamfered`} aria-current={isGoal ? 'step' : undefined}>
      <span className="badges__medal chamfered" aria-hidden>
        {state === 'later' ? <Lock size={16} strokeWidth={2} /> : <Award size={20} strokeWidth={2} />}
      </span>
      <span className="badges__text">
        <span className="badges__name">{rung.title}</span>
        {isGoal && <span className="badges__goal">{rung.goal}</span>}
        {prize && (
          <span className="badges__prize">
            <DraftingCompass size={11} strokeWidth={2.25} aria-hidden />
            <span>BLUEPRINT: {prize.toUpperCase()}</span>
          </span>
        )}
      </span>
      <span className="badges__meta">
        {earned ? <span className="badges__date">{dayWords(at)}</span> : isGoal ? <span className="tag badges__next">NEXT</span> : null}
      </span>
    </li>
  )
}

export function BadgesPanel(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useLadder((s) => s.owner)
  const progress = useLadder((s) => s.progress)
  const rungs = ladderRungs()
  const mine = owner === me
  const goal = mine ? currentRung(rungs, progress) : rungs[0]
  const unseen = mine && hasUnseen(progress)
  const count = mine ? earnedCount(rungs, progress) : 0

  // On screen, unfolded, for a moment: what was earned is no longer new.
  const body = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = body.current
    if (!unseen || !el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | null = null
    const seen = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting)
      if (visible && !timer) timer = setTimeout(() => markBadgesSeen(), SEEN_AFTER_MS)
      if (!visible && timer) { clearTimeout(timer); timer = null }
    })
    seen.observe(el)
    return () => { seen.disconnect(); if (timer) clearTimeout(timer) }
  }, [unseen])

  return (
    <section className="panel panel--badges">
      <header className="panel__head">
        <h2 title={unseen ? 'A new badge' : undefined}>
          Badges
          {unseen && <span className="notif__dot badges__dot" role="img" aria-label="New" />}
        </h2>
        <span className="tag" aria-label={`${count} of ${rungs.length} earned`}>{count} / {rungs.length}</span>
      </header>
      <ol className="badges" ref={body}>
        {rungs.map((r) => <Row key={r.id} rung={r} at={mine ? progress.earned[r.id] : undefined} isGoal={goal?.id === r.id} />)}
      </ol>
      <Explanation>Kept on this device. Each badge counts once and stays.</Explanation>
    </section>
  )
}
