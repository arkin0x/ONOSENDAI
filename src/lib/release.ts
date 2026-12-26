/**
 * release.ts — when the chain is allowed to leave this device, and what the
 * chain panel calls an action that has or has not left it.
 *
 * Two rules in one file because they are the same fact from two sides: the
 * gate decides what reaches the relay, the tag reports what reached it.
 *
 * ## The gate
 *
 * LIVE and LOCAL is one switch for the whole identity (`useCyberspace.live`,
 * the two-word switch under COMMIT in TouchControls). It used to be that
 * flipping it to LIVE drained everything signed so far onto the relay at
 * once, which made the flip itself an act of publication: someone who had
 * been moving privately for an hour and wanted only the NEXT hop seen had no
 * way to ask for that, because the flip took the hour with it before they
 * could act.
 *
 * So the flip publishes nothing. The gate opens only when a new action is
 * appended to the chain while LIVE, and then the whole backlog goes with it.
 * All of it, because a hop whose ancestors are missing is a hop no reader
 * ever reaches: reading a chain means walking forward from the spawn
 * following each event's `previousId`, and stopping at the first link that
 * does not resolve. One action published alone reveals nothing and proves
 * nothing, so there is no such thing as publishing only the newest one.
 *
 * Going back to LOCAL shuts the gate again, so the next visit to LIVE starts
 * from the same quiet place.
 *
 * The gate is state, not a setting, and is never persisted. A reload with
 * LIVE remembered starts shut for the same reason the flip does: nothing
 * leaves this device except as the consequence of an action taken here, on
 * purpose, while LIVE. A move signed while LIVE whose send never landed was
 * such an action: after a reload it opens the gate again by itself, behind
 * the publisher's look at the relays (publisher.ts headReleases; owner,
 * 2026-11-22). A move made LOCAL never does.
 *
 * What the gate deliberately does not touch is order. The publisher still
 * drains oldest first, so every prefix the relay holds is itself a valid
 * chain; the gate only decides whether it drains at all.
 */

import { create } from 'zustand'
import type { PublishStatus } from '../store/useCyberspace'
import { wildSandbox } from './wildWells/switch'

/**
 * The release gate as the publisher last set it (publisher.ts), for the HUD:
 * the CHAIN chip says "n KEPT HERE: PUBLISH" while LIVE with it shut and moves
 * unsent (ChainExplorer chainChipState). Written only when it changes.
 */
export const useReleaseGate = create<{ open: boolean }>(() => ({ open: false }))

/** The three things about the store the gate rule reads. */
export interface ChainFacts {
  /** The identity's publishing switch. */
  live: boolean
  /** Id of the chain head, which is the newest action. */
  headId: string
  /**
   * The head is already on the relay. True for a head this device adopted
   * from the relay (`adoptChain`), which is somebody else's copy of our own
   * chain arriving, not an action taken here, and must not open the gate.
   */
  headSent: boolean
  /**
   * Bumped by a deliberate request to publish now that is not itself an
   * action: answering the held-chain prompt with "Keep the local chain"
   * (arkinox, 2026-10-01). The answer is the action taken on purpose, so it
   * opens the gate the way a new head would. Absent reads as unchanged.
   */
  release?: number
  /**
   * Whose chain it is. A switch to another identity shuts the gate: what
   * that identity kept on this device goes out on its next action here,
   * never because the identity before it was LIVE with the gate open
   * (review of the per-identity LIVE switch, 2026-11-21). Absent reads as
   * unchanged.
   */
  who?: string
  /**
   * The head is an action this page just signed, arriving as the head for
   * the first time (useCyberspace takeFreshHead). A head that is new and
   * unsent but came from storage (the saved chain read on a load, or after a
   * switch back to an identity, moves another tab of this browser signed, a
   * move of this page's own read back after a switch) is no action taken
   * here, so it never opens the gate:
   * moves kept while LOCAL go out on this device's next action, or on PUBLISH
   * (owner, 2026-11-21, after his phone sent 458 kept moves on its own).
   * Absent reads as signed here.
   */
  headSignedHere?: boolean
}

/** Read the facts out of the store, or out of anything shaped like it. */
export function chainFacts(s: {
  live: boolean
  prevEventId: string
  published: Record<string, PublishStatus>
  publishRequest?: number
  identity?: { pubkey: string }
}, signedHere?: (id: string) => boolean): ChainFacts {
  return {
    live: s.live, headId: s.prevEventId, headSent: s.published[s.prevEventId] === 'ok', release: s.publishRequest, who: s.identity?.pubkey,
    ...(signedHere ? { headSignedHere: signedHere(s.prevEventId) } : {}),
  }
}

/**
 * The gate after one store change. Pure: `open` in, the next `open` out.
 *
 * | Change | Gate |
 * |---|---|
 * | anything, ending LOCAL | shut |
 * | a switch to another identity | shut: its kept moves wait for its own next action |
 * | LIVE, a new head read from storage (a load, a switch back, another tab's save) | unchanged: not an action taken here |
 * | LIVE, a head read from storage that was signed while LIVE and never landed (a blip, then a reload) | open: it was meant to go out (publisher.ts headReleases) |
 * | LOCAL to LIVE | shut: the flip publishes nothing |
 * | LIVE, a new head this device signed | open: and the backlog goes with it |
 * | LIVE, a head adopted from the relay | unchanged: not an action of ours |
 * | LIVE, a deliberate publish request (`release` bumped) | open |
 * | anything else | unchanged |
 *
 * A respawn while LIVE counts as a new action, because that is what it is:
 * §3.2 signs a new spawn event, it becomes the head, and it is queued rather
 * than sent. The chain it retired is gone from the store, so the drain that
 * follows carries the new spawn and nothing else.
 */
export function gateAfter(open: boolean, prev: ChainFacts, next: ChainFacts): boolean {
  if (!next.live) return false
  if (!prev.live) return false
  if (prev.who !== undefined && next.who !== undefined && prev.who !== next.who) return false
  if (next.headId !== prev.headId && !next.headSent && next.headSignedHere !== false) return true
  if ((next.release ?? 0) !== (prev.release ?? 0)) return true
  return open
}

/**
 * Whether the publisher may send now. The gate above says whether the chain
 * has been released by an action; a HELD chain is a second, independent
 * stop: a chain started before the relays could say whether this identity
 * already had one stays on this device whatever LIVE says, until they answer
 * (chainHold.ts; arkinox, 2026-10-01). Holding does not touch the gate, so an
 * action taken while LIVE and held still opens it, and the moment the hold is
 * lifted the chain goes out exactly as if it had never been held.
 *
 * A pending choice between two versions of the chain (a held chain that met
 * a relay chain, or unpublished moves that fork against another device's
 * published ones) stops it the same way: whichever version the person picks
 * decides what goes out, so nothing goes out before they pick.
 *
 * | LIVE | gate | held | choice pending | sends |
 * |---|---|---|---|---|
 * | no | any | any | any | no |
 * | yes | shut | any | any | no |
 * | yes | open | yes | any | no |
 * | yes | open | no | yes | no |
 * | yes | open | no | no | yes |
 */
export function maySend(s: { live: boolean; held: boolean; chainConflict?: unknown }, open: boolean): boolean {
  // A wild wells sandbox (lib/wildWells/switch.ts wildSandbox) sends nothing: the chain waits as it does LOCAL, so
  // nothing is tried and failed over and over, and the send beneath refuses anyway.
  return s.live && open && !s.held && !s.chainConflict && !wildSandbox()
}

/**
 * ## The tag
 *
 * What one action's row in the chain panel says about itself. LIVE is the
 * only one of the four that means the relay has it; the other three are all
 * still here, told apart so that a refusal does not read as a choice.
 */
export type PublishTag = 'live' | 'local' | 'sending' | 'failed'

/** Per event id, from `useCyberspace.published`. An id with no entry is local. */
export function publishTag(status: PublishStatus | undefined): PublishTag {
  switch (status) {
    case 'ok': return 'live'
    case 'sending': return 'sending'
    case 'failed': return 'failed'
    // 'queued', and an id the map has never heard of: signed, still here.
    default: return 'local'
  }
}

export const PUBLISH_TAG_LABEL: Record<PublishTag, string> = {
  live: 'LIVE',
  local: 'LOCAL',
  sending: 'SENDING',
  failed: 'FAILED',
}

export const PUBLISH_TAG_TITLE: Record<PublishTag, string> = {
  live: 'On the relay: anyone reading this chain can see this action.',
  local: 'Signed and held on this device. It goes out with the whole chain the next time you act while LIVE.',
  sending: 'On its way to the relay now.',
  failed: 'The relay would not take it. The publisher keeps retrying while LIVE.',
}
