/**
 * FeatsPanel.tsx - FEATS, the other list in the Bag's BADGES (hud/BadgesPanel.tsx, whose two headings are the switch):
 * the badges outside the milestone ladder (lib/feats/feats.ts), with a violet frame where the ladder's have gold
 * (owner, 2026-12-21).
 *
 * | Row | It shows |
 * |---|---|
 * | a tier earned | the badge lit, its name, what counts, the number now and the next tier's, its rank, the day the tier was earned |
 * | none yet | the badge at half light in greyscale, as the ladder dims a later rung, its name and what counts dimmed, the number now and the first tier's, its rank |
 *
 * The rank (owner, 2026-12-24: "a segmented progress bar ... and have it say rank 2 of 3"; "the hardness segmented bar
 * for chunks, which I really like the shape of"): the survey card's own meter (terrain/SurveyCard.tsx HardnessRow, its
 * CSS), one segment a tier, lit in the feats' violet as tiers are earned, and the words beside it, in the row's lower
 * right corner. Every row has it, a feat not started and one with a single tier too, so no row changes shape as it is
 * earned. The list is whole, as the ladder's is, and scrolls. Device-local: nothing here is published, and there is no CLAIM (store/useFeats.ts).
 */

import { useEffect, useRef } from 'react'
import type React from 'react'
import { NO_FEATS, earnedAt, earnedTier, featsUnseen, tierOf, type Feat, type FeatFacts, type FeatProgress } from '../lib/feats/feats'
import { FEAT_LIT, FEAT_UNLIT, featArtUrl } from '../lib/feats/featArt'
import { featTable, markFeatsSeen, useFeats } from '../store/useFeats'
import { useCyberspace } from '../store/useCyberspace'

/** A day, short ("Dec 19, 2026"), as the ladder's rows write it. */
const dayWords = (unixS: number): string => new Date(unixS * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** A number as the rows show it: whole, with thousands separated. */
export const featNumber = (n: number): string => Math.floor(n).toLocaleString('en-US')

/** A feat's number now beside the tier it is on the way to ("1,240 / 10,000"), or alone once its last tier is earned. */
export function featCount(feat: Feat, value: number, tier: number): string {
  const next = feat.tiers[tier]
  return next === undefined ? featNumber(value) : `${featNumber(Math.min(value, next))} / ${featNumber(next)}`
}

/** A feat's rank in words: the tiers earned of the tiers it has. */
export const featRank = (feat: Feat, tier: number): string => `RANK ${tier} OF ${feat.tiers.length}`

/** A feat's picture at a row's 36 px. */
export function FeatMedal({ feat, tier }: { feat: Feat; tier: number }): JSX.Element {
  const url = featArtUrl(feat.id)
  return (
    <span className={`badges__medal badges__medal--row badges__medal--art feats__medal${tier > 0 ? '' : ' feats__medal--none'}`} data-tier={tier} aria-hidden>
      {url && <img src={url} width={36} height={36} className="badges__art" alt="" draggable={false} decoding="async" />}
    </span>
  )
}

/** The bar's two colours, handed to its CSS (styles.css .feats__meter). */
const METER_COLOURS = { '--feat-lit': FEAT_LIT, '--feat-unlit': FEAT_UNLIT } as React.CSSProperties

/** A feat's rank: the bar, one segment a tier (the survey card's meter, in the feats' colours), and the words. */
export function FeatRank({ feat, tier }: { feat: Feat; tier: number }): JSX.Element {
  return (
    <span className="feats__rank">
      <span className="survey-meter feats__meter" style={METER_COLOURS} aria-hidden>
        {feat.tiers.map((_, i) => <span key={i} className={`survey-meter__cell${i < tier ? ' is-on' : ''}`} />)}
      </span>
      <span className="feats__rankword">{featRank(feat, tier)}</span>
    </span>
  )
}

function Row({ feat, progress, facts }: { feat: Feat; progress: FeatProgress; facts: FeatFacts }): JSX.Element {
  const tier = earnedTier(feat, progress)
  const at = earnedAt(feat, progress)
  const value = feat.value(facts)
  // The number runs toward the tier after the ones kept: a tier once earned stays, whatever the number does later.
  const toward = Math.max(tier, tierOf(feat, value))
  return (
    <li className={`badges__row feats__row feats__row--${tier > 0 ? 'earned' : 'none'}${tier >= feat.tiers.length ? ' feats__row--complete' : ''} chamfered`} data-feat={feat.id} data-tier={tier}>
      <FeatMedal feat={feat} tier={tier} />
      <span className="badges__text">
        <span className="badges__top">
          <span className="badges__name">{feat.title}</span>
          {at !== undefined && <span className="badges__date">{dayWords(at)}</span>}
        </span>
        <span className="feats__goal">{feat.goal}</span>
        <span className="feats__foot">
          <span className="feats__count">{featCount(feat, value, toward)}</span>
          <FeatRank feat={feat} tier={tier} />
        </span>
      </span>
    </li>
  )
}

/** How long FEATS is on screen before what was new is no longer new, ms (as BADGES: hud/BadgesPanel.tsx SEEN_AFTER_MS). */
const SEEN_AFTER_MS = 2000

/** FEATS' rows, and the moment on screen that makes what was new seen. */
export function FeatsList(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useFeats((s) => s.owner)
  const mine = owner === me
  const progress = useFeats((s) => s.progress)
  const facts = useFeats((s) => s.facts)
  const feats = featTable()
  const p = mine ? progress : NO_FEATS
  const f = mine ? facts : { n: NO_FEATS.n, begun: false, stats: {}, streak: 0, rareKinds: 0 }
  const unseen = mine && featsUnseen(progress)

  // On screen for a moment: what was earned is no longer new (the dot on the FEATS heading and the Award button goes).
  const body = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = body.current
    if (!unseen || !el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | null = null
    const seen = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting)
      if (visible && !timer) timer = setTimeout(() => markFeatsSeen(), SEEN_AFTER_MS)
      if (!visible && timer) { clearTimeout(timer); timer = null }
    })
    seen.observe(el)
    return () => { seen.disconnect(); if (timer) clearTimeout(timer) }
  }, [unseen])

  return (
    <ol className="badges feats" ref={body}>
      {feats.map((x) => <Row key={x.id} feat={x} progress={p} facts={f} />)}
    </ol>
  )
}
