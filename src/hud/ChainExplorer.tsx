/**
 * ChainExplorer.tsx — walk the chain, yours or anyone's.
 *
 * Every avatar is a line of signed actions, and the scene can stand at any
 * point on that line: this is the instrument that moves you along it. Step
 * back and forward, jump to the spawn or the head, or scrub the rail, and the
 * whole scene re-anchors on that action: the avatar, the trail up to it, the
 * terrain around it, the rooms, the XOR readout showing what that hop cost.
 *
 * It rides on the scene under the XOR readout rather than in a panel, for the
 * same reason the readout does: it is something you work while looking at the
 * space, not a fact you look up. Its heading is the chip that folds it away.
 *
 * Off the head the controls are withdrawn, because nothing in history is a
 * place you can move from; LATEST brings them back.
 *
 * In BUILD mode it is not drawn (arkinox, 2026-11-02: the Nearby and Chain
 * chips hidden while building). [ ] Home End still aim the build cursor
 * along the chain there (store/useBuilder.ts walkChain): a step puts it on
 * that action's place, in its plane, and the scene stays on the build cursor
 * rather than going into history. The body below still reads the Builder's
 * `scrub` as its mark in BUILD mode, from when the chip stood there
 * (arkinox, 2026-10-08). It says LATEST, not LIVE,
 * because LIVE is the publishing setting: this is the newest action on the
 * chain, whether or not any of it has been sent to a relay.
 *
 * The chip also reports what a fold from another device did to your chain:
 * actions it brought, actions it dropped, and in its own words the case a
 * count hides, a chain replaced by a newer spawn (arkinox, 2026-10-01). A
 * fork is not reported here: it ends the whole chain (spec §8.7.3 rule 4,
 * arkinox 2026-10-08), and the broken-chain notice says so. They stay
 * here, on the chain's own chip, rather than under the LIVE/LOCAL switch:
 * they report something that already happened to the chain, while the
 * strip there reports a publishing state that is still in force.
 *
 * COMMENTS (N), with a speech-bubble icon, opens the reactions and public comments on the action
 * under the mark (ActionModal; arkinox, 2026-09-28). The count is asked for
 * once the mark rests, not per step of a scrub.
 *
 * A game's bracket is walked like any other stretch of the chain (spec
 * §8.11): its ticks on the rail are pink, its actions are labelled as the
 * game's, and the place each one has inside the game is shown apart from
 * the coord, which stays where the identity entered. An action this client
 * does not recognize is a short quiet tick, labelled SKIPPED (§8.9).
 *
 * In WALK the chip also shows how far ahead of your chain the walk is: a
 * bar of ticks in its bottom padding, on whichever face the chip has
 * (ChainAhead.tsx; arkinox, 2026-11-17). Only on your own chain at its
 * head, and the chip is the same size with it and without.
 *
 * THE STEPS (owner, 2026-12-05: "chain scrubber buttons are broken"). The
 * four buttons were 26px glyph boxes that shrank beside the rail on a phone
 * (19px at 412 wide, the |◀ wrapping into a bar over a triangle), dimmed
 * whole at the ends, and the rail's thumb hung 6px past its ends over ◀ at
 * the spawn and over ▶ at the head, so a tap there scrubbed instead. Now each
 * is a 44px chamfered plate that never shrinks, with a lucide chevron (its
 * key printed under it with a mouse: Home, [, ], End), the thumb rides a
 * track inset inside the rail so it never leaves it, and a disabled end keeps
 * its plate and dims only its icon. On a panel too narrow for the rail
 * between them the rail takes its own line above the four (styles.css
 * .explorer__scrub).
 */

// One status-row panel open at a time: the explorer's flag is wired to the others there.
import './statusPanels'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CloudOff, GitMerge, HardDrive, Link2, MessageCircle, RefreshCw, TriangleAlert, Upload, type LucideIcon } from 'lucide-react'
import { BUILDS_LINE, LiveChip, LiveSwitch, unpublishedLine, type Unpublished } from './LiveSwitch'
import { setNotice } from './NoticeLine'
import { useRevealClass } from '../newcomer/useNewcomer'
import { ItemIcon } from './ItemIcon'
import { findLcaHeight } from 'cyberspace-core'
import { keyStateForAction, useSecrets } from '../store/useSecrets'
import { keyPress, noCallout, useRepeatable } from '../hooks/useRepeatable'
import { CopyValue } from './ui/CopyValue'
import { formatAgo, formatStamp, shortHex } from '../lib/time'
import { useCyberspace, type CyberspaceState } from '../store/useCyberspace'
import { useReleaseGate } from '../lib/release'
import { unsentOf } from '../lib/unsent'
import { actionKind, actionLabel } from '../lib/events'
import { nip19 } from 'nostr-tools'
import { ConfirmModal } from './ConfirmModal'
import { useActionComments } from '../hooks/useSocial'
import { countComments } from '../lib/comments'
import { ACTION_KIND } from '../lib/social'
import { useSocialUi } from '../store/useSocialUi'
import { useEscape } from '../hooks/useEscape'
import { useChainUi } from '../store/useChainUi'
import { stepChain, useBuilder, walkChain } from '../store/useBuilder'
import { everyWhileVisible } from '../lib/whileVisible'
import { AheadChip } from './ChainAhead'
import { FluidPauseNotice } from './FluidPauseNotice'
import { hudFlags } from '../lib/hudFlags'
import { useShare } from '../store/terrainShare'

// Spectating opens the chain explorer: the chain is the thing you came to
// look at. What you had it set to is put back when the spectation ends, and
// switching from one avatar to another keeps the first setting.
// Not with ?nochip=1 (lib/hudFlags.ts): there is no chip to open.
let openBefore: boolean | null = null
if (!hudFlags().nochip) useCyberspace.subscribe((s, prev) => {
  if ((s.spectate === null) === (prev.spectate === null)) return
  const ui = useChainUi.getState()
  if (s.spectate) {
    openBefore = ui.explorerOpen
    ui.setExplorerOpen(true)
  } else if (openBefore !== null) {
    ui.setExplorerOpen(openBefore)
    openBefore = null
  }
})

/** Past this many actions the rail stops drawing a tick per action. */
const MAX_TICKS = 96

/** How long the mark rests on an action before its comments are counted. */
const COUNT_AFTER_MS = 450

/** How long an adoption stays on the chip: long enough to explain the move it caused. */
const ADOPTED_MS = 8000

/**
 * The chain's chip and its body; not while BUILD mode is on (ChainExplorerChip).
 * Not at all with ?nochip=1 (lib/hudFlags.ts): nothing below runs, the edge
 * bar's hooks included.
 */
export function ChainExplorer({ beside = null, quiet = false }: { beside?: ReactNode; quiet?: boolean }): JSX.Element | null {
  // LOCAL and LIVE stay reachable where the chain chip is not drawn: the dot alone (LiveChip).
  if (hudFlags().nochip) return <div className="statusrow"><LiveChip />{beside}</div>
  return <ChainExplorerUnlessBuilding beside={beside} quiet={quiet} />
}

function ChainExplorerUnlessBuilding({ beside, quiet }: { beside: ReactNode; quiet: boolean }): JSX.Element | null {
  const building = useBuilder((s) => s.active)
  if (building) return <div className="statusrow"><LiveChip />{beside}</div>
  return <ChainExplorerChip beside={beside} quiet={quiet} />
}

/** The closed chip's face: how full its bar is, 0 to 1, and its colour. */
export interface ChipFace {
  fill: number
  /** ok: cyan; history: amber, a place you are not at; sync: amber, the chain read or caught up; bad: red, the chain could not be checked. (Dropped work is a red notice under the row; the chip keeps its face.) */
  tone: 'ok' | 'history' | 'sync' | 'bad'
}

/**
 * The closed chip's face from the chip state (chainChipState) and the mark's
 * place on the chain (`fraction`, 0 to 1, 1 at the head): cyan and full when
 * up to date; amber while the chain is being read, checked or caught up
 * (filled as far as the catch-up has got, when the relay could count); red
 * when it could not be checked; amber and part full in history.
 */
export function chipFace(chipState: string, own: boolean, fraction: number, loadingFirst = false): ChipFace {
  if (loadingFirst) return { fill: 0.15, tone: 'sync' }
  if (own && chipState.startsWith('catching:')) {
    const [, got, total] = chipState.split(':')
    const n = Number(got), t = Number(total)
    return { fill: total && t > 0 ? Math.max(0.04, Math.min(1, n / t)) : 0.5, tone: 'sync' }
  }
  if (own && (chipState.startsWith('loading:') || chipState === 'verifying' || chipState === 'checking')) return { fill: chipState.startsWith('loading:') ? 0.15 : 1, tone: 'sync' }
  if (own && chipState === 'unchecked') return { fill: 1, tone: 'bad' }
  const f = Math.max(0, Math.min(1, fraction))
  return { fill: f, tone: f < 1 ? 'history' : 'ok' }
}

/** A notice under the status row, in the chain's words: what it says, its colour and icon, and what a tap does. */
export interface ChainNotice {
  words: string
  label: string
  tone: 'warn' | 'info' | 'bad'
  Icon: LucideIcon
  /** A tap: opens the explorer (chip), publishes what is kept (publish), or explains a fold (fork). */
  press: 'chip' | 'publish' | 'fork'
  /** What it is, for the notice line's order and to show two that say the same thing once (hud/NoticeLine.tsx). */
  kind: 'replaced' | 'dropped' | 'adopted' | 'catching' | 'loading' | 'unchecked' | 'kept' | 'stuck' | 'builds'
  /** The action a tap takes, set apart after the words (hud/NoticeLine.tsx). */
  act?: string
}

/** The notice line's order for the chain's notices: lower first (hud/NoticeLine.tsx; publishing's sit between). */
export const CHAIN_NOTICE_RANK: Record<ChainNotice['kind'], number> = { replaced: 0, dropped: 1, unchecked: 4, kept: 5, stuck: 5, builds: 6, catching: 7, loading: 8, adopted: 20 }

/**
 * How long the relay may go without taking any of your moves, while some
 * wait with the gate open, before the chip calls them not published, in
 * seconds. A draining queue takes one every fraction of a second; a minute
 * with none taken means something is keeping them here (no relay, a refusal
 * tried again and again, a deploy holding sends).
 */
export const STUCK_AFTER_S = 60

/** A gap this long between two ticks of the chip's clock (s) is the page waking (a phone, a hidden tab): the relay gets a fresh minute. */
export const WAKE_GAP_S = 30

export type { Unpublished }

/**
 * What the chip watches of the queue with the gate open: the oldest move not
 * on a relay (`head`; the publisher sends oldest first, so it changes exactly
 * when the relay takes one), since when the relay has taken none (`since`, s),
 * whether the gate was open, and the clock's last tick (s).
 */
export interface DrainWatch { head: string | null; since: number; gate: boolean; tick: number }

/**
 * The watch after one look (owner item 24, review of #1208: no false alarm
 * while the queue drains). The relay's minute starts again when it takes a
 * move (the oldest unsent changes, or none is left), when a queue starts,
 * when the gate opens (PUBLISH: moves signed long ago get their minute from
 * the press), and when the page wakes (a phone with an old move unconfirmed).
 * It never goes by a move's own age.
 */
export function watchDrain(was: DrainWatch | null, head: string | null, gate: boolean, now: number): DrainWatch {
  if (!was) return { head, since: now, gate, tick: now }
  const progressed = head !== was.head || (gate && !was.gate) || now - was.tick > WAKE_GAP_S
  return { head, since: progressed ? now : was.since, gate, tick: now }
}

/** Moves waiting with the gate open that count as not published: all of them once the relay has taken none for STUCK_AFTER_S, else none. */
export function stuckMoves(unsent: number, watch: DrainWatch, now: number): number {
  return unsent > 0 && watch.head !== null && watch.gate && now - watch.since >= STUCK_AFTER_S ? unsent : 0
}

/**
 * Your unpublished work from the chip state (chainChipState) and the rest,
 * or null with nothing to say. Never while LOCAL (a choice: the dot says
 * it), and never where `quiet` (the tutorial, whose untold moves are meant,
 * the /demo tour and TV). Moves count only while the chip has nothing more
 * pressing to say (reading, catching up, checking): `kept:n`, or with the
 * gate open the `stuck` moves.
 */
export function unpublishedOf({ live, quiet = false, chipState, stuck = 0, builds = false }: { live: boolean; quiet?: boolean; chipState: string; stuck?: number; builds?: boolean }): Unpublished | null {
  if (!live || quiet) return null
  const kept = chipState.startsWith('kept:') ? Number(chipState.slice(5)) : 0
  const moves = kept > 0 ? kept : chipState === '' ? stuck : 0
  if (moves <= 0 && !builds) return null
  return { moves: Math.max(0, moves), canPublish: kept > 0, builds }
}

/** "12 MOVES NOT PUBLISHED", "1 MOVE NOT PUBLISHED". */
export function unpublishedWords(moves: number): string {
  return `${moves.toLocaleString('en-US')} ${moves === 1 ? 'MOVE' : 'MOVES'} NOT PUBLISHED`
}

/** The notice for unpublished work: the moves first (publishing them names the key too, when it rides on them), else the blocks. */
function unpublishedNotice(u: Unpublished | null): ChainNotice | null {
  if (!u) return null
  if (u.moves > 0 && u.canPublish) return { words: unpublishedWords(u.moves), act: 'PUBLISH', label: `${unpublishedLine(u.moves)} Tap to publish ${u.moves === 1 ? 'it' : 'them'}.`, tone: 'warn', Icon: Upload, press: 'publish', kind: 'kept' }
  if (u.moves > 0) return { words: unpublishedWords(u.moves), label: `${unpublishedLine(u.moves)} The relay has not taken ${u.moves === 1 ? 'it' : 'them'} yet.`, tone: 'warn', Icon: CloudOff, press: 'chip', kind: 'stuck' }
  if (u.builds) return { words: 'BUILDS ONLY ON THIS DEVICE', label: BUILDS_LINE, tone: 'warn', Icon: HardDrive, press: 'chip', kind: 'builds' }
  return null
}

/**
 * The chain's notice, or null when there is nothing to say (owner,
 * 2026-12-03: "steady states stay quiet; what needs you shows as one notice
 * line under the row"). The same words the chip said before, each in its
 * colour: what a fold from another device did (red for dropped or replaced
 * work, cyan for an adoption, for a while), the chain being read, checked
 * or caught up (amber), a chain that could not be checked (red), and moves
 * kept while LIVE with the gate shut (amber, a tap publishes them), and the
 * rest of your unpublished work (unpublishedOf: moves a relay has not taken
 * for a minute, blocks waiting for the builder key). LOCAL's
 * kept moves are not a notice: LOCAL is a choice, the dot says it, and the
 * open chip counts them.
 */
export function chainNotice({ fork, fresh, own, chipState, unpub = null }: { fork: CyberspaceState['forkNotice']; fresh: boolean; own: boolean; chipState: string; unpub?: Unpublished | null }): ChainNotice | null {
  if (fork && fork.replaced) return { words: 'CHAIN REPLACED BY A NEW SPAWN', label: 'Your chain was replaced by a new spawn from another device. Tap to read why.', tone: 'bad', Icon: TriangleAlert, press: 'fork', kind: 'replaced' }
  if (fork && fork.dropped > 0) return { words: `${fork.dropped} ACTION${fork.dropped === 1 ? '' : 'S'} DROPPED`, label: `${fork.dropped} actions from this device were dropped. Tap to read why.`, tone: 'bad', Icon: TriangleAlert, press: 'fork', kind: 'dropped' }
  if (fork && fork.adopted > 0 && fresh) return { words: `CAUGHT UP: ${fork.adopted} ${fork.adopted === 1 ? 'MOVE' : 'MOVES'} FROM ANOTHER DEVICE`, label: `Caught up: ${fork.adopted} ${fork.adopted === 1 ? 'move' : 'moves'} from another device. Tap to read why.`, tone: 'info', Icon: GitMerge, press: 'fork', kind: 'adopted' }
  // In history the chain's progress is not yours to report, but work nobody else can see still is.
  if (!own) return unpublishedNotice(unpub)
  if (chipState.startsWith('catching:')) return { words: `CATCHING UP ${catchingUpWords(chipState)}`, label: `Catching up with another device: ${catchingUpLabel(chipState)}. A move waits until this is done.`, tone: 'warn', Icon: RefreshCw, press: 'chip', kind: 'catching' }
  if (chipState.startsWith('loading:')) return { words: loadingWords(chipState.length > 8 ? Number(chipState.slice(8)) : null), label: 'Loading the saved chain from this device. A move waits until it is here and checked.', tone: 'warn', Icon: RefreshCw, press: 'chip', kind: 'loading' }
  if (chipState === 'verifying') return { words: 'CHECKING SIGNATURES', label: "Checking the saved chain's signatures. A move waits until this is done.", tone: 'warn', Icon: RefreshCw, press: 'chip', kind: 'loading' }
  if (chipState === 'checking') return { words: 'COMPARING WITH RELAYS', label: 'Comparing the chain with the relays. A move waits until this is done.', tone: 'warn', Icon: RefreshCw, press: 'chip', kind: 'loading' }
  if (chipState === 'unchecked') return { words: 'CHAIN NOT CHECKED', label: 'The relays did not answer, so this device could not check for moves made elsewhere. Nothing is signed until they answer.', tone: 'bad', Icon: TriangleAlert, press: 'chip', kind: 'unchecked' }
  // Moves kept while LIVE with the gate shut (a tap publishes them), moves a relay has not taken for a while, blocks waiting for the builder key (unpublishedOf).
  return unpublishedNotice(unpub)
}

/**
 * The closed chip's trail: the bar (its fill as a transform, so a change
 * paints nothing), the LIVE dot and the chevron. The dot says its state by
 * shape as well as colour: green and lit for LIVE, grey with a slash for
 * LOCAL (ruled 2026-12-03), so it reads for colour-blind players too.
 */
export function ChainChipMarks({ fill, live, veil = '' }: { fill: number; live: boolean; veil?: string }): JSX.Element {
  return (
    <>
      <span className="explorer__bar" aria-hidden><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, fill))})` }} /></span>
      <span className={`livedot ${live ? 'livedot--live' : 'livedot--local'}${veil}`} role="img" aria-label={live ? 'LIVE' : 'LOCAL'} />
      <ChevronDown className="explorer__chev" size={11} strokeWidth={2} aria-hidden />
    </>
  )
}

/** Unpublished events of the chain in hand: the backlog as it is kept while the chain grows (lib/unsent.ts), not a count over the whole chain at every step. */
function keptHere(events: CyberspaceState['events'], published: CyberspaceState['published']): number {
  return unsentOf(events, published).length
}

/**
 * What the chip says about your own chain beyond its count, as one string so
 * the chip renders only when it changes (owner, 2026-11-21):
 *
 * | State | Chip |
 * |---|---|
 * | this device's saved chain is being read, an older copy drawn meanwhile (store chainLoad `reading`) | LOADING SAVED CHAIN · n |
 * | this device's saved chain is being checked as it comes in (store chainLoad `checking`) | CHECKING SIGNATURES |
 * | a stretch another device of yours published is being fetched (store chainCatchUp) | CATCHING UP got / total · 2 MIN LEFT (got alone when the relay could not count; the time once a rate is measured) |
 * | the same, after retries that brought nothing | CHAIN NOT CHECKED |
 * | the page's first look at the relays is out | COMPARING WITH RELAYS |
 * | the relays could not be asked | CHAIN NOT CHECKED |
 * | LOCAL, moves kept on this device | LOCAL: n KEPT HERE |
 * | LIVE, moves unsent and the release gate shut (made LOCAL before the flip, read back on a load or a switch) | n MOVES NOT PUBLISHED, PUBLISH (a tap publishes them; unpublishedOf) |
 * | anything else | '' (the usual CHAIN i/N) |
 *
 * A held chain or a pending choice says so under the LIVE switch instead
 * (ChainStatus.tsx), and is not repeated here. With the gate open, unsent
 * moves are on their way, and a failed send says so there too.
 */
export function chainChipState(s: Pick<CyberspaceState, 'identity' | 'chainSync' | 'events' | 'published' | 'live' | 'held' | 'chainConflict'> & Partial<Pick<CyberspaceState, 'chainCatchUp' | 'chainLoad'>>, gateOpen = false): string {
  if (s.events.length === 0 || s.held || s.chainConflict) return ''
  if (s.chainLoad?.pubkey === s.identity.pubkey) return s.chainLoad.phase === 'checking' ? 'verifying' : `loading:${s.chainLoad.total ?? ''}`
  const catching = s.chainCatchUp?.pubkey === s.identity.pubkey ? s.chainCatchUp : null
  if (catching) return catching.stuck ? 'unchecked' : `catching:${catching.got}:${catching.total ?? ''}:${catching.total !== null ? catching.eta ?? '' : ''}`
  const sync = s.chainSync?.pubkey === s.identity.pubkey ? s.chainSync.status : null
  if (sync === 'checking') return 'checking'
  if (sync === 'unreachable') return 'unchecked'
  if (s.live && gateOpen) return ''
  const kept = keptHere(s.events, s.published)
  if (kept > 0) return s.live ? `kept:${kept}` : `local:${kept}`
  return ''
}

/**
 * The chip while this device's saved chain is read, before any of it is in
 * hand (owner, 2026-11-30: a reload showed no chip for almost a minute):
 * LOADING SAVED CHAIN, and how long it is once the head record has said.
 */
export function loadingWords(total: number | null): string {
  return total === null ? 'LOADING SAVED CHAIN' : `LOADING SAVED CHAIN · ${total.toLocaleString('en-US')}`
}

/**
 * "1,500 / 3,760" from the chip state `catching:1500:3760`, "1,500 / 3,760 ·
 * 2 MIN LEFT" from `catching:1500:3760:120`, or "1,500" when the relay could
 * not count.
 */
export function catchingUpWords(state: string): string {
  const [, got, total, eta] = state.split(':')
  const n = (v: string): string => Number(v).toLocaleString('en-US')
  if (!total) return n(got)
  return eta ? `${n(got)} / ${n(total)} · ${timeLeftWords(Number(eta))}` : `${n(got)} / ${n(total)}`
}

/** What a screen reader hears of it: "1,500 / 3,760 of its moves fetched, about 2 minutes left". */
function catchingUpLabel(state: string): string {
  const [, got, total, eta] = state.split(':')
  const fetched = `${catchingUpWords(`catching:${got}:${total}`)} of its moves fetched`
  if (!total || !eta) return fetched
  const secs = Number(eta)
  if (secs > 3_600) return `${fetched}, over an hour left`
  return `${fetched}, about ${secs < 60 ? `${Math.max(5, Math.ceil(secs / 5) * 5)} seconds` : `${Math.ceil(secs / 60)} minute${Math.ceil(secs / 60) === 1 ? '' : 's'}`} left`
}

/** "40 S LEFT" under a minute, "3 MIN LEFT" from one on, "OVER 60 MIN" past an hour. */
export function timeLeftWords(seconds: number): string {
  if (seconds > 3_600) return 'OVER 60 MIN'
  return seconds < 60 ? `${Math.max(5, Math.ceil(seconds / 5) * 5)} S LEFT` : `${Math.ceil(seconds / 60)} MIN LEFT`
}

/** What a step button does when pressed: a pointer press (held to repeat for the single steps) and Enter or Space on it. */
interface StepPress {
  onPointerDown: (e: React.PointerEvent) => void
  onPointerUp?: () => void
  onPointerCancel?: () => void
  onPointerLeave?: () => void
  onClick: (e: React.MouseEvent) => void
}

/**
 * One of the scrubber's four steps: a 44px chamfered plate, its lucide
 * chevron, and with a mouse its key printed under it (styles.css
 * .explorer__stepkey). Disabled, the plate stays and only the icon dims.
 */
export function StepButton({ slot, label, title, keyName, keyShown, Icon, disabled, press }: {
  slot: 'first' | 'back' | 'fwd' | 'last'
  label: string
  title: string
  keyName: string
  keyShown: string
  Icon: LucideIcon
  disabled: boolean
  press: StepPress
}): JSX.Element {
  return (
    <button
      type="button"
      className={`explorer__step explorer__step--${slot} chamfered`}
      title={title}
      aria-label={label}
      aria-keyshortcuts={keyName}
      disabled={disabled}
      {...noCallout}
      {...press}
    >
      <Icon className="explorer__stepicon" size={16} strokeWidth={2.25} aria-hidden />
      <span className="explorer__stepkey" aria-hidden>{keyShown}</span>
    </button>
  )
}

function ChainExplorerChip({ beside, quiet }: { beside: ReactNode; quiet: boolean }): JSX.Element {
  // LOCAL or LIVE, for the dot on the chip.
  const live = useCyberspace((s) => s.live)
  const veil = useRevealClass()
  const events = useCyberspace((s) => s.events)
  const fork = useCyberspace((s) => s.forkNotice)
  const gateOpen = useReleaseGate((g) => g.open)
  const chipState = useCyberspace((s) => chainChipState(s, gateOpen))
  // Moves waiting for a relay with the gate open (counted as not published once the relay has taken none for STUCK_AFTER_S):
  // how many, and when the oldest was signed. The backlog as kept (lib/unsent.ts), not a pass over the chain.
  const waitingOpen = useCyberspace((s) => (s.live && gateOpen && !s.held && !s.chainConflict ? unsentOf(s.events, s.published).length : 0))
  const headOpen = useCyberspace((s) => (s.live && gateOpen && !s.held && !s.chainConflict ? unsentOf(s.events, s.published)[0]?.id ?? null : null))
  // Blocks here waiting only for this device's builder key to be named on the relay (store/terrainShare.ts).
  const buildsLocal = useShare((s) => s.unnamed) === useCyberspace((s) => s.identity.pubkey)
  const drainRef = useRef<DrainWatch | null>(null)
  const loading = useCyberspace((s) => (s.chainLoad?.pubkey === s.identity.pubkey && s.chainLoad.phase === 'reading' ? s.chainLoad.total ?? -1 : null))
  const [showFork, setShowFork] = useState(false)
  // An adoption explains itself and goes; a drop is work that vanished and
  // stays on the chip until somebody reads it.
  const [fresh, setFresh] = useState(true)
  useEffect(() => {
    if (!fork || fork.dropped > 0) { setFresh(true); return }
    setFresh(true)
    const t = window.setTimeout(() => setFresh(false), ADOPTED_MS)
    return () => window.clearTimeout(t)
  }, [fork])
  const spectate = useCyberspace((s) => s.spectate)
  const exploreIndex = useCyberspace((s) => s.exploreIndex)
  // In BUILD mode the mark is the action the build cursor was last aimed at.
  const building = useBuilder((s) => s.active)
  const scrub = useBuilder((s) => s.scrub)
  // Parsed once per chain change; the store caches, this just subscribes.
  const actions = useMemo(() => useCyberspace.getState().focusChain(), [events, spectate])
  const last = actions.length - 1
  const marked = building ? scrub : exploreIndex
  const index = marked === null ? last : Math.min(marked, last)
  const action = actions[index]
  const atHead = marked === null
  // How far ahead of this chain the walk is: yours, at its head, only. The
  // count itself is read inside the chip's button (ChainAhead.tsx AheadChip),
  // so a step renders the button, not all of this.
  const own = spectate === null && atHead && !building
  const secretKeys = useSecrets((s) => s.keys)
  const key = useMemo(
    () => (action ? keyStateForAction(action, actions[index - 1] ?? null, secretKeys, findLcaHeight) : { state: 'none' as const, height: null }),
    [action, actions, index, secretKeys],
  )

  // Counted only while the explorer is open, where the count is shown: closed,
  // a count asked 450 ms after every landed move was one more question to
  // every relay per WALK step, for a number nobody sees (arkinox,
  // 2026-11-21: WALK stutters on his phone).
  const shown = useChainUi((s) => s.explorerOpen)
  // The action the mark has rested on, and its comment count. Followed only
  // while the explorer is open: closed, the wait after every landed move was
  // one more render of all this per WALK step for nothing. Opening counts the
  // action under the mark at once, as it did when the wait had run closed.
  const [settled, setSettled] = useState<string | null>(null)
  const wasShown = useRef(false)
  useEffect(() => {
    if (!shown) { wasShown.current = false; return }
    const opened = !wasShown.current
    wasShown.current = true
    const t = window.setTimeout(() => setSettled(action?.id ?? null), opened ? 0 : COUNT_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [action?.id, shown])
  const counted = useActionComments(shown && action && settled === action.id ? { id: action.id, pubkey: action.pubkey, kind: ACTION_KIND } : null)
  const commentCount = shown && action && settled === action.id && !counted.loading ? countComments(counted.comments) : null
  // Counted again when the modal closes: something may have been said there.
  const modalOpen = useSocialUi((s) => s.action !== null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !modalOpen) counted.refresh()
    wasOpen.current = modalOpen
    // counted.refresh is a fresh closure each render; the transition is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen])

  // Minimized by default: the chip alone reads "CHAIN n/N", and the panel
  // opens on a tap when you actually want to walk the chain.
  // In useChainUi, so the Chain panel's ACTIONS tag can open it too.
  const open = useChainUi((s) => s.explorerOpen)
  const setOpen = (next: boolean | ((was: boolean) => boolean)): void => {
    const ui = useChainUi.getState()
    ui.setExplorerOpen(typeof next === 'function' ? next(ui.explorerOpen) : next)
  }
  // The chip's presses, made once: the chip's button (AheadChip) is memoized,
  // so a render of all this for its own reasons (a clock, a comment count)
  // leaves the button alone.
  const pressChip = useCallback((e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const ui = useChainUi.getState()
    ui.setExplorerOpen(!ui.explorerOpen)
  }, [])
  // Enter or Space on the focused chip (a press already went on pointerdown). Made once, as the presses above.
  const keyChip = useCallback((e: React.MouseEvent) => { if (e.detail === 0) { const ui = useChainUi.getState(); ui.setExplorerOpen(!ui.explorerOpen) } }, [])
  // The open body is a chip on the Escape stack (arkinox, 2026-10-01). Not
  // while there are no actions: then nothing but the chip is drawn.
  useEscape('chip', open, () => setOpen(false))
  // Spectating opens it, and what you had it set to comes back when the
  // spectation ends: kept at module scope (below the imports), so a remount
  // of the instrument stack (a deploy, the phone's menu) neither forgets nor
  // repeats it.
  // Relative times drift; refresh them on a slow clock rather than per frame.
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    return everyWhileVisible(() => setNow(Date.now() / 1000), 10_000)
  }, [])

  const bind = useRepeatable()
  const go = walkChain
  const step = (d: number) => () => stepChain(d)

  // The rail: press or drag anywhere on it to land on the nearest action.
  const rail = useRef<HTMLSpanElement>(null)
  const dragging = useRef(false)
  const scrubTo = (clientX: number): void => {
    const r = rail.current?.getBoundingClientRect()
    if (!r || r.width === 0 || last <= 0) return
    const t = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    go(Math.round(t * last))
  }

  const fraction = last <= 0 ? 1 : index / last
  const ticks = last + 1 <= MAX_TICKS ? actions.map((_, i) => (last === 0 ? 1 : i / last)) : []

  // The chip's face (owner, 2026-12-03: the status row): CHAIN, a short bar for how far along the chain the
  // mark is (cyan and full at the head; amber while the chain is being read or caught up), the LIVE dot
  // (green LIVE, grey with a slash LOCAL) and the chevron. Every other word the chip used to carry is a notice
  // under the row (chainNotice), so the row keeps one size in every state and nothing beside it moves.
  const loadingFirst = actions.length === 0 && own && loading !== null
  // Someone else's chain still being read (lib/spectator.ts): the chip stands from the first moment, amber and short as
  // your own is while it loads, and opens on what is read so far (owner, 2026-12-19: "when i spectate on prod, the
  // chain chip is missing so i cant see an avatars history"): their newest actions within a second or two, more behind
  // them as the read goes on (SpectateState `stretch`), which on a long chain can take most of a minute.
  const stretch = spectate?.stretch === true
  const readingTheirs = spectate !== null && spectate.status === 'loading' && (actions.length === 0 || stretch)
  // Your work nobody else can see (owner item 24): your own chain, in history too; not someone else's.
  // The relay's progress on the queue: derived from the last committed watch, written after commit (no state set in a render).
  const drain = watchDrain(drainRef.current, headOpen, gateOpen, now)
  useLayoutEffect(() => { drainRef.current = drain })
  const unpub = unpublishedOf({ live, quiet: quiet || spectate !== null, chipState: loadingFirst ? 'loading:' : chipState, stuck: stuckMoves(waitingOpen, drain, now), builds: buildsLocal })
  const notice = chainNotice({ fork, fresh, own, unpub, chipState: loadingFirst ? `loading:${loading < 0 ? '' : loading}` : chipState })
  const face = chipFace(chipState, own, loadingFirst || readingTheirs ? 0 : fraction, loadingFirst || readingTheirs)
  // The LIVE dot waits for the newcomer tour to reach publishing, with the switch it stands for.
  const dotVeil = veil('pad.publish')
  // What the chip used to say in words goes on the notice line under the row (hud/NoticeLine.tsx), by its words, so a
  // render of all this for its own reasons puts nothing new there.
  const nWords = notice?.words ?? null
  useEffect(() => {
    if (!notice) { setNotice('chain', null); return }
    const press = notice.press === 'fork' ? () => setShowFork(true)
      : notice.press === 'publish' ? () => useCyberspace.getState().publishNow()
      : () => { const ui = useChainUi.getState(); ui.setExplorerOpen(!ui.explorerOpen) }
    setNotice('chain', { words: notice.words, label: notice.label, tone: notice.tone, Icon: notice.Icon, press, rank: CHAIN_NOTICE_RANK[notice.kind], kind: notice.kind, act: notice.act })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nWords, notice?.label, notice?.tone, notice?.kind, notice?.act])
  useEffect(() => () => setNotice('chain', null), [])
  // A spectated pubkey with nothing on the relay has no chain to walk: the row keeps NEARBY and who is here.
  if (actions.length === 0 && !own && !readingTheirs) return <div className="statusrow">{beside}</div>
  // The words the closed chip no longer prints, for a screen reader: in history, where on the chain the mark is.
  const history = !atHead && !building && actions.length > 0 ? ` History, action ${(index + 1).toLocaleString('en-US')} of ${actions.length.toLocaleString('en-US')}.` : ''
  const base = notice ? `Chain: ${notice.label}` : readingTheirs ? 'Chain: reading their chain' : open ? 'Hide chain explorer' : 'Show chain explorer'
  const chipLabel = history ? `${base}${base.endsWith('.') ? '' : '.'}${history}` : base

  return (
    <div className="explorer">
      {/* The status row: the chain's chip, then NEARBY and who is here (App hands those in as beside). */}
      <div className="explorer__chiprow statusrow">
        <AheadChip
          own={own}
          className={`explorer__toggle explorer__toggle--compact chamfered is-${face.tone}${unpub ? ' is-unpub' : ''}${open ? ' is-open' : ''}`}
          {...noCallout}
          onPointerDown={pressChip}
          onClick={keyChip}
          label={chipLabel}
          sep={chipLabel.endsWith('.') ? '' : '.'}
          aria-pressed={open}
          aria-expanded={open}
          words="CHAIN"
          lead={<Link2 className="explorer__icon" size={13} strokeWidth={2} aria-hidden />}
          trail={<ChainChipMarks fill={face.fill} live={live} veil={dotVeil} />}
          marksKey={`${face.fill.toFixed(3)}|${live ? 1 : 0}|${dotVeil}`}
        />
        {beside}
      </div>
      {/* The fluid pause's word, laid over the space under the chip (absolutely placed, no pointer), so nothing moves when it comes and goes. */}
      <FluidPauseNotice own={own} />

      {showFork && fork && (fork.replaced ? (
        <ConfirmModal
          title="Your chain was replaced by a new spawn from another device"
          cardClassName="chainexplain"
          scroll
          body={<>
            <p><b>What happened:</b> another device signed in as you published a new spawn. A spawn is the first event of a chain: it places your identity at the coordinate your public key decodes to. The protocol places every identity by its newest spawn (spec §3.2), so the chain that new spawn starts is now your chain, for every reader and on this device. Your avatar moved to where that chain puts you.</p>
            <p><b>Why the other device did it:</b> usually one of two things. Either it respawned, which starts a new chain on purpose, or it had started a chain before it could confirm whether this identity already had one (offline, or the relays did not answer) and, when it found this chain, its user chose to keep its own chain and publish it.</p>
            <p><b>What happened to your previous chain:</b> its {fork.dropped} action{fork.dropped === 1 ? '' : 's'} on this device {fork.dropped === 1 ? 'is' : 'are'} no longer part of your chain. The ones that were published stay on the relays as history, but they no longer place you. Anything you paid HOSAKA for on that chain was spent. Region keys those moves found stay in your Secrets.</p>
            <p><b>What this device did by itself:</b> it adopted the new chain without asking, because a newer spawn from your own identity on a chain this device had already confirmed is a legitimate change made by you on another device.</p>
            <p><b>What you can do:</b> nothing is required; your next move continues the new chain. If you did not respawn or choose to keep another chain on any of your devices, someone else may be using this identity's key.</p>
          </>}
          confirmLabel="UNDERSTOOD"
          cancelLabel={null}
          danger={false}
          onConfirm={() => { setShowFork(false); useCyberspace.getState().clearForkNotice() }}
          onCancel={() => { setShowFork(false); useCyberspace.getState().clearForkNotice() }}
        />
      ) : (
        <ConfirmModal
          title={fork.dropped > 0 ? 'Some of your actions left the chain' : 'Another device moved you'}
          body={fork.dropped > 0 ? (<>
            One identity has one chain, however many devices you are signed in
            on. What another device of yours published left{' '}
            {fork.dropped} action{fork.dropped === 1 ? '' : 's'} taken on this
            device out of the chain. Anything you paid HOSAKA for on {fork.dropped === 1 ? 'it' : 'them'} was spent.
            <br /><br />
            Two devices acting from the same point would fork the chain, and a
            fork ends the whole chain for every reader, so act on one device at
            a time.
          </>) : (<>
            {fork.adopted} action{fork.adopted === 1 ? '' : 's'} arrived from
            another device signed in as you, which is why your avatar moved on
            its own. Nothing of yours was lost.
          </>)}
          confirmLabel="UNDERSTOOD"
          cancelLabel={null}
          danger={false}
          onConfirm={() => { setShowFork(false); useCyberspace.getState().clearForkNotice() }}
          onCancel={() => { setShowFork(false); useCyberspace.getState().clearForkNotice() }}
        />
      ))}

      {/* Your LIVE switch, with no chain yet; not over someone else's chain still being read. */}
      {open && !action && spectate === null && (
        <div className="explorer__body hudplate hudpanel chamfered">
          <LiveSwitch kept={chipState.startsWith('local:') ? Number(chipState.slice(6)) : 0} unpub={unpub} />
        </div>
      )}
      {open && action && (
        <div className={`explorer__body hudplate hudpanel chamfered${atHead || building ? '' : ' is-history'}`}>
          {/* The counts the closed chip no longer prints, first, as mocked. */}
          <div className="explorer__count">
            <b>{(index + 1).toLocaleString('en-US')} / {actions.length.toLocaleString('en-US')}</b> {stretch ? 'NEWEST EVENTS' : 'EVENTS'}
            {stretch ? '' : atHead || building ? (spectate ? ' THEIR CHAIN' : '') : ' HISTORY'}
          </div>
          {/* LOCAL and LIVE, in the open chip (owner, 2026-12-02), for your own chain only. */}
          {spectate === null && <LiveSwitch kept={chipState.startsWith('local:') ? Number(chipState.slice(6)) : 0} unpub={unpub} />}
          <div className="explorer__scrub">
            <StepButton slot="first" label={stretch ? 'Go to the oldest action read so far' : 'Go to spawn'} title={stretch ? 'Oldest so far (Home)' : 'Spawn (Home)'} keyName="Home" keyShown="HOME" Icon={ChevronFirst} disabled={index === 0}
              press={{ onPointerDown: (e) => { e.preventDefault(); e.stopPropagation(); go(0) }, onClick: keyPress(() => go(0)) }} />
            <StepButton slot="back" label="Back one action" title="Back (hold to repeat, [ key)" keyName="[" keyShown="[" Icon={ChevronLeft} disabled={index === 0}
              press={{ ...bind(step(-1)), onClick: keyPress(step(-1)) }} />

            <div
              className="explorer__rail"
              role="slider"
              aria-label="Chain position"
              aria-valuemin={1}
              aria-valuemax={actions.length}
              aria-valuenow={index + 1}
              {...noCallout}
              onPointerDown={(e) => {
                e.preventDefault(); e.stopPropagation()
                dragging.current = true
                ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                scrubTo(e.clientX)
              }}
              onPointerMove={(e) => { if (dragging.current) scrubTo(e.clientX) }}
              onPointerUp={() => { dragging.current = false }}
              onPointerCancel={() => { dragging.current = false }}
            >
              {/* The track, inset by half the thumb and a margin: the thumb stays inside the rail at both ends. */}
              <span className="explorer__track" ref={rail}>
                <span className="explorer__line" />
                <span className="explorer__walked" style={{ width: `${fraction * 100}%` }} />
                {ticks.map((t, i) => {
                  const role = actions[i]?.role
                  const kind = i === 0 && !stretch ? 'explorer__tick--spawn'
                    : role === 'enter' || role === 'virtual' || role === 'exit' ? 'explorer__tick--game'
                    : role === 'skipped' || role === 'broken' || actions[i]?.breaks !== undefined ? 'explorer__tick--quiet' : ''
                  return <span key={i} className={`explorer__tick ${kind}`} style={{ left: `${t * 100}%` }} />
                })}
                <span className="explorer__mark" style={{ left: `${fraction * 100}%` }} />
              </span>
            </div>

            <StepButton slot="fwd" label="Forward one action" title="Forward (hold to repeat, ] key)" keyName="]" keyShown="]" Icon={ChevronRight} disabled={index >= last}
              press={{ ...bind(step(1)), onClick: keyPress(step(1)) }} />
            <StepButton slot="last" label="Go to head" title="Head (End)" keyName="End" keyShown="END" Icon={ChevronLast} disabled={index >= last}
              press={{ onPointerDown: (e) => { e.preventDefault(); e.stopPropagation(); go(null) }, onClick: keyPress(() => go(null)) }} />
          </div>

          <div className="explorer__meta">
            <span className={`explorer__type explorer__type--${actionKind(action)}`} title={action.breaks ?? action.name}>{actionKind(action) === 'broken' && <TriangleAlert size={10} strokeWidth={2.5} aria-hidden className="chainrows__warn" />}{actionLabel(action)}</span>
            <span className="explorer__when" title={formatStamp(action.createdAt)}>{formatAgo(action.createdAt, now)}</span>
            {/* A hop computes the region's Cantor root, which is the key to what
                is hidden there; a sidestep computes no root at all. */}
            {key.state !== 'none' && (
              <span
                className={`explorer__root ${key.state === 'gone' ? 'is-gone' : ''}`}
                title={key.state === 'held'
                  ? `This hop yielded the key to its 2^${key.height} region, and you still hold it.`
                  : `This hop yielded the key to its 2^${key.height} region. It is not in your Secrets list.`}
              >
                <ItemIcon type="key" size={11} />2^{key.height}
              </span>
            )}
            {atHead ? (
              <span className="explorer__live">{spectate ? 'THEIR HEAD' : 'LATEST'}</span>
            ) : (
              <>
                {/* VIEW HERE: this action's place becomes your VIEW (arkinox, 2026-11-11), MAIN's VIEW with its hotbar and
                    BAG (store/viewToggle.ts viewHere), loaded on the press as Targets.tsx loads flareView. */}
                {!building && <button className="explorer__return" title="VIEW from here: move the cursor, pick a region; RECALL goes home" {...noCallout}
                  onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); void import('../store/viewToggle').then((m) => m.viewHere()) }}>VIEW HERE</button>}
                <button className="explorer__return" {...noCallout}
                  onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); go(null) }}>{spectate ? 'TO THEIR HEAD' : 'RETURN TO LATEST'}</button>
              </>
            )}
          </div>

          {/* One field per line, labelled in words, so the block stays narrow
              rather than running a wide C … S … row across the scene. */}
          {/* Each value a tap to copy, the whole of it however it is shown (owner, 2026-11-16). */}
          <div className="explorer__detail">
            <span className="explorer__key">coord </span><CopyValue value={action.coordHex} shown={shortHex(action.coordHex, 8, 6)} />
          </div>
          <div className="explorer__detail">
            <span className="explorer__key">sector </span><CopyValue value={action.sector} />
          </div>
          {/* Inside a game the coord above is where the identity entered from
              and still is; this is where the action puts it in the game. */}
          {(action.role === 'enter' || action.role === 'virtual') && action.declared && (
            <div className="explorer__detail explorer__detail--game">
              <span className="explorer__key">in game </span><CopyValue value={action.declared.coordHex} shown={shortHex(action.declared.coordHex, 8, 6)} />
            </div>
          )}
          {/* Not a game's: what the action itself claimed, where that is not
              where you stand. A skipped action's C, and every action from the
              first broken one on, where you are frozen at the last valid
              position (arkinox, 2026-10-07). */}
          {action.role !== 'enter' && action.role !== 'virtual' && action.declared && (
            <div className="explorer__detail explorer__detail--claimed">
              <span className="explorer__key">claimed </span><CopyValue value={action.declared.coordHex} shown={shortHex(action.declared.coordHex, 8, 6)} />
            </div>
          )}
          {action.game && (
            <div className="explorer__detail explorer__detail--game">
              <span className="explorer__key">game </span><CopyValue value={nip19.npubEncode(action.game.pubkey)} shown={shortHex(nip19.npubEncode(action.game.pubkey), 10, 6)} />
            </div>
          )}
          {action.proofHash && (
            <div className="explorer__detail">
              <span className="explorer__key">proof </span><CopyValue value={action.proofHash} shown={shortHex(action.proofHash, 8, 6)} />
            </div>
          )}
          <button className="explorer__comments" {...noCallout}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); useSocialUi.getState().openAction(action) }}
          ><MessageCircle size={11} strokeWidth={2.25} aria-hidden />Comments{commentCount === null ? '' : ` (${commentCount})`}</button>
        </div>
      )}
    </div>
  )
}
