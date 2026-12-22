/**
 * ChainPanel.tsx - the movement chain so far.
 *
 * Position only ever advances when a proof completes, so the chain shown here
 * is contiguous by construction: hop N's event names hop N-1's id, and its
 * proof was bound to that id before it was signed.
 *
 * The relay line is the one thing here that is not about cost. It says how
 * much of the chain exists anywhere but this device, which while Live is the
 * difference between moving and being seen to move.
 *
 * Under it, the same question one action at a time. Each row wears the
 * compact tag, LIVE or LOCAL, and not the two-word switch the real control
 * uses, for two reasons. The switch is twice as wide and would push the type
 * and the id off a row that already has three fields in it. More than that, a
 * switch is a thing you press: putting one on every row would offer a choice
 * that does not exist, because publishing one action alone reveals nothing.
 * A reader walks the chain forward from the spawn following each event's
 * `previousId`, so an action whose parent is missing is never reached at all.
 * The rows report; the one switch under COMMIT decides.
 *
 * Not every row is a move (spec §8.9, §8.11). A game played on this identity
 * from another client puts its entry, its own moves and its exit on the
 * chain, drawn pink as GAME rows; an action this client does not recognize
 * is followed and passed over, drawn quiet as SKIPPED. While a game holds
 * the avatar nothing here moves it, and the notice under the rows says so.
 */

import { useEffect, useMemo, useRef } from 'react'
import { formatMs, formatOps } from '../lib/space'
import { expectedRidePairs } from '../lib/hyperspace/ride'
import { TriangleAlert } from 'lucide-react'
import { actionKind, actionLabel, openBracket } from '../lib/events'
import { BrokenChainNotice, RelayCeilingNote, RelayStopNotice } from './BrokenChain'
import { useChainStop } from '../hooks/useChainStop'
import { relayStopWords } from '../lib/chainBreak'
import { PUBLISH_TAG_LABEL, PUBLISH_TAG_TITLE, publishTag } from '../lib/release'
import { useCyberspace } from '../store/useCyberspace'
import { enterTutorialDungeon, gamesEnabled, useGame } from '../store/useGame'
import { choiceOffered, useTutorial } from '../store/useTutorial'
import { DUNGEON_CHOICE } from '../tutorial/dungeon'
import { TUTORIAL_GAME } from '../lib/games/tutorialGame'
import { canLeave, gameFor } from '../lib/games/registry'
import { useBuilder, walkChain } from '../store/useBuilder'
import { CYBERSPACE_RELAY } from '../lib/relay'
import { Explanation } from './Explanation'
import { useChainStatus } from './ChainStatus'
import { statusReader } from '../lib/publishMap'
import { holdReason } from '../lib/chainHold'
import { useChainUi } from '../store/useChainUi'
import { CopyValue } from './ui/CopyValue'

/**
 * The rows drawn: the newest this many. Every row is about eighteen DOM nodes,
 * and a long chain drew all of them: arkinox's ~1,300 actions were ~20,000
 * nodes in the open menu, redrawn on every publish result (?diag=1,
 * 2026-11-18). The chain explorer (the ACTIONS tag, or the line above the
 * rows) walks the rest.
 */
export const CHAIN_ROWS_SHOWN = 100

/** The index of the first row drawn, of a chain this long: the newest CHAIN_ROWS_SHOWN. */
export function firstShownRow(length: number, shown: number = CHAIN_ROWS_SHOWN): number {
  return Math.max(0, length - shown)
}

export function ChainPanel(): JSX.Element {
  const chain = useCyberspace((s) => s.chain)
  const spentMsats = useCyberspace((s) => s.spentMsats)
  const prevEventId = useCyberspace((s) => s.prevEventId)
  const genesisId = useCyberspace((s) => s.genesisId)
  const events = useCyberspace((s) => s.events)
  // Why the last ENTER GAME was refused, while no game is on screen to say it.
  const gameNote = useGame((s) => (s.session ? null : s.message))
  const entering = useGame((s) => s.busy === 'entering')
  const leaving = useGame((s) => s.busy === 'exiting')
  // While the tutorial runs and offers the dungeon (tutorial/dungeon.ts), its final card is the way in.
  const tutorialDoor = useTutorial((s) => s.active && choiceOffered({ when: DUNGEON_CHOICE }))
  const published = useCyberspace((s) => s.published)
  const publishError = useCyberspace((s) => s.publishError)
  const live = useCyberspace((s) => s.live)
  const exploreIndex = useCyberspace((s) => s.exploreIndex)
  // BUILD mode: the ACTIONS tag stands down, as the CHAIN chip does.
  const building = useBuilder((s) => s.active)
  const respawns = useCyberspace((s) => s.respawns)
  const held = useCyberspace((s) => s.held)
  const check = useCyberspace((s) => s.selfCheck)
  // The same status the strip under the LIVE/LOCAL switch shows (ChainStatus.tsx).
  const status = useChainStatus()

  // Resolved once per chain change (the store caches it): what each event is
  // to the chain is the one thing a row needs from inside it, and re-reading
  // on every publish result would walk the whole chain once per send.
  const actions = useMemo(() => useCyberspace.getState().actions(), [events])
  const byId = useMemo(() => new Map(actions.map((a) => [a.id, a])), [actions])
  // A game holds the avatar: its entry, when the chain ends inside a bracket.
  const game = useMemo(() => openBracket(actions), [actions])
  // Where the chain stops, if it does (lib/chainStop.ts): the first row a
  // verifier rejects, structurally or by its proof's form, or a hop above
  // the relay's ceiling.
  const stop = useChainStop()
  const broken = stop?.source === 'rules' ? stop.broken : null
  const relayStop = stop?.source === 'relay' ? stop.stop : null

  // The newest action is at the bottom, because that is the order the
  // publisher sends in and the order the chain is read in. Keep it in view as
  // the chain grows, the way the chat dock keeps its newest line.
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [events.length])

  const from = firstShownRow(events.length)
  const statusOf = statusReader(published)
  const statuses = events.map((e) => statusOf(e.id))
  const sent = statuses.filter((st) => st === 'ok').length
  // HELD first: whatever LIVE says, a held chain is going nowhere until the
  // relays answer. Then the two ways a LIVE queue can be stuck, which used to
  // read QUEUED as if it were merely waiting its turn.
  const relayState = held
    ? 'HELD'
    : !live
    ? 'LOCAL'
    : status?.kind === 'waiting' && status.why === 'offline'
      ? 'OFFLINE'
      : status?.kind === 'waiting'
        ? 'NO RELAY'
        : statuses.includes('failed')
      ? 'RETRYING'
      : statuses.includes('sending')
        ? 'SENDING'
        : sent === events.length ? 'SYNCED' : 'QUEUED'

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Proof chain</h2>
        {/* The whole chain, spawn included, not this session's proofs; a tap
            opens the chain explorer at the head, a second tap puts it away. */}
        {/* Not in BUILD mode: the explorer is the CHAIN chip's, which is not
            drawn while building (arkinox, 2026-11-02), and a step here would
            aim the build cursor (review of #235: it sent the build cursor
            back to your avatar). It used to open and close the explorer
            there; with the chip hidden that lit the tag, opened nothing, and
            left the explorer to spring open when the mode ended. [ ] Home
            End still walk a chain while building. */}
        <button
          className="tag tag--tap"
          disabled={building}
          onClick={() => {
            if (useBuilder.getState().active) return
            walkChain(exploreIndex === null ? Math.max(0, events.length - 1) : null)
          }}
          aria-pressed={!building && exploreIndex !== null}
          title={building ? 'Not while building: [ ] Home End aim the build cursor along the chain' : 'Open the chain explorer'}
        >
          {events.length} ACTION{events.length === 1 ? '' : 'S'}
        </button>
      </header>

      <dl className="stats">
        <div>
          <dt>Hops</dt>
          <dd>{chain.hops}</dd>
        </div>
        <div>
          <dt>Sidesteps</dt>
          <dd>{chain.sidesteps}</dd>
        </div>
        <div title="DECK-0001 rides on the block line, and the blocks they passed between them">
          <dt>Hyperjumps</dt>
          <dd>{chain.hyperjumps}{chain.blocksRidden > 0 ? ` · ${chain.blocksRidden.toLocaleString()} BLOCKS` : ''}</dd>
        </div>
        <div>
          <dt>Cantor ops</dt>
          <dd>{formatOps(chain.totalOps)}</dd>
        </div>
        <div>
          <dt>SHA-256 hashes</dt>
          <dd>{formatOps(chain.totalHashes)}</dd>
        </div>
        {chain.blocksRidden > 0 && (
          <div title="The rides' work: about 42,000 Cantor pairs per block passed (DECK-0001 v3 §5.7), which is expected, not measured">
            <dt>Ride pairs</dt>
            <dd>≈ {formatOps(expectedRidePairs(chain.blocksRidden))}</dd>
          </div>
        )}
        <div>
          <dt>Compute time</dt>
          <dd>{formatMs(chain.totalMs)}</dd>
        </div>
        <div title="What HOSAKA charged for proofs on this chain. Counted on this device only, never published.">
          <dt>Sats spent</dt>
          <dd>{spentMsats === 0 ? '0' : `${Math.ceil(spentMsats / 1000).toLocaleString()} (local)`}</dd>
        </div>
        <div title="Live publishes nothing of your chain by itself. A chain still queued here goes out whole the next time you take an action while Live.">
          <dt>Published</dt>
          <dd>
            {sent} / {events.length}{' '}
            <span className={`relay relay--${relayState.toLowerCase().replace(' ', '')}`}>{relayState}</span>
          </dd>
        </div>
        {/* Last and apart: each respawn began a new chain, so this is a fact
            about the identity, not about the chain above it. */}
        <div title="Times this identity has respawned. Each one started a new chain; counted on this device.">
          <dt>Respawns</dt>
          <dd>{respawns}</dd>
        </div>
      </dl>

      {/* The newest actions (CHAIN_ROWS_SHOWN), oldest of them first, and where
          each is. State only: there is no control on a row. */}
      <ol className="chainrows" ref={list}>
        {from > 0 && (
          <li className="chainrows__older">
            <button
              className="tag tag--tap"
              disabled={building}
              onClick={() => { if (!useBuilder.getState().active) walkChain(from - 1) }}
              title={building ? 'Not while building' : 'Open the chain explorer at the newest of these'}
            >
              {from.toLocaleString()} OLDER ACTION{from === 1 ? '' : 'S'}
            </button>
          </li>
        )}
        {events.slice(from).map((e, k) => {
          const i = from + k
          const tag = publishTag(published[e.id])
          const a = byId.get(e.id)
          // A row that breaks a rule reads BROKEN whatever its role, with the
          // warning glyph, so it is never mistaken for a game's pink row.
          const kind = a ? actionKind(a) : 'broken'
          // The row a rejected proof stops the chain at reads BROKEN too.
          const breaks = kind === 'broken' || (relayStop?.kind === 'broken' && relayStop.action.id === e.id)
          const label = a ? actionLabel(a) : 'UNREADABLE'
          return (
            <li key={e.id} className={`chainrows__row ${breaks ? 'chainrows__row--broken' : ''}`}>
              <span className="chainrows__n">{i}</span>
              <span className={`chainrows__type chainrows__type--${breaks ? 'broken' : kind}`} title={a?.breaks ?? (breaks && relayStop ? relayStopWords(relayStop).why : a?.name)}>
                {breaks && <TriangleAlert size={10} strokeWidth={2.5} aria-hidden className="chainrows__warn" />}
                {label}
              </span>
              <code className="chainrows__id"><CopyValue value={e.id} shown={`${e.id.slice(0, 8)}…`} /></code>
              <span className={`tag tag--${tag}`} title={PUBLISH_TAG_TITLE[tag]}>{PUBLISH_TAG_LABEL[tag]}</span>
            </li>
          )
        })}
      </ol>

      <div className="hash">
        <span className="hash__label">genesis</span>
        <code><CopyValue value={genesisId} /></code>
      </div>
      <div className="hash">
        <span className="hash__label">chain head{events.length <= 1 ? ' (spawn)' : ''}</span>
        <code><CopyValue value={prevEventId} /></code>
      </div>

      {publishError && <p className="notice">{CYBERSPACE_RELAY}: {publishError}</p>}
      {/* The strip under the switch is only drawn with the touch controls; the
          panel says the same for whoever reads it here. */}
      {status?.kind === 'diverged' ? (
        <p className="notice">
          BRANCHES DIVERGED: another device published moves from the same point as this device's unpublished ones. Nothing publishes until you choose.
          <button className="tag tag--tap" onClick={() => useChainUi.getState().setPromptAside(false)}>SHOW THE CHOICE</button>
        </p>
      ) : status?.kind === 'conflict' ? (
        <p className="notice">
          CHAIN CONFLICT: this identity has a chain on the relays as well as the one held here. Nothing moves until you choose.
          <button className="tag tag--tap" onClick={() => useChainUi.getState().setPromptAside(false)}>SHOW THE CHOICE</button>
        </p>
      ) : game && gameFor(game.game?.pubkey) ? (
        // A game ONOSENDAI plays (DECK-0002 §7): back into it, or leave it from here, the exit built from the chain alone.
        <p className="notice notice--game">
          IN A GAME: {gameFor(game.game?.pubkey)?.name}. You stand where you entered it until you leave it.{gameNote ? ` ${gameNote}` : ''}
          <button className="tag tag--tap" disabled={leaving} onClick={() => useGame.getState().resume()}>BACK INTO THE GAME</button>
          <button className="tag tag--tap" disabled={leaving} onClick={() => { void useGame.getState().exit() }}>{leaving ? 'LEAVING' : 'LEAVE THE GAME'}</button>
        </p>
      ) : game && canLeave(game.game?.pubkey) ? (
        // A game ONOSENDAI once played, not here now: it can still be left (registry canLeave).
        <p className="notice notice--game">
          IN A GAME that ONOSENDAI played. You stand where you entered it until you leave it.{gameNote ? ` ${gameNote}` : ''}
          <button className="tag tag--tap" onClick={() => { void useGame.getState().exit() }}>LEAVE THE GAME</button>
        </p>
      ) : game ? (
        // Below the publishing states, which are choices waiting on you; this
        // one waits on the game's client (store GAME_HOLDS_MESSAGE).
        <p className="notice notice--game">
          IN A GAME: this identity entered a game from another client, so a game holds your avatar where it entered. Nothing here moves you until that client publishes an exit, or until you respawn, which also leaves the game and is the only way out if that client is gone.
          <button className="tag tag--tap" onClick={() => walkChain(actions.indexOf(game))}>SHOW THE GAME</button>
        </p>
      ) : held ? (
        <p className="notice notice--held">
          HELD on this device: {holdReason(check)}. Nothing publishes until the relays confirm whether this identity already has a chain.
          <button className="tag tag--tap" onClick={() => useChainUi.getState().setExplaining(true)}>WHY</button>
        </p>
      ) : null}

      {/* With this device's games switch on (lib/games/flag.ts gamesEnabled,
          never on the production host, even once the game is live: there the
          tutorial's final card is the door), a way into the tutorial dungeon
          except while the first-arrival tutorial runs and its final card
          offers it instead (DECK-0002 §2): one door at a time. */}
      {gamesEnabled() && !tutorialDoor && !game && events.length > 0 && (
        <p className="notice notice--game">
          {TUTORIAL_GAME.name}{entering ? ': ENTERING' : gameNote ? `: ${gameNote}` : ''}
          <button className="tag tag--tap" onClick={() => { void enterTutorialDungeon() }}>ENTER GAME</button>
        </p>
      )}

      {/* Apart from the states above: a broken row is a fact about the chain
          itself, and it can stand alongside any of them. You stand frozen at
          the last valid position until you respawn (arkinox, 2026-10-07). */}
      {broken && (
        <BrokenChainNotice broken={broken} actions={(
          <>
            <button className="tag tag--tap" onClick={() => walkChain(broken.index)}>SHOW THE ROW</button>
            <button className="brokenchain__respawn" onClick={() => useChainUi.getState().setBrokenView('confirm')}>RESPAWN</button>
          </>
        )} />
      )}
      {relayStop?.kind === 'broken' && (
        <RelayStopNotice stop={relayStop} actions={(
          <>
            <button className="tag tag--tap" onClick={() => walkChain(relayStop.index)}>SHOW THE ROW</button>
            <button className="brokenchain__respawn" onClick={() => useChainUi.getState().setBrokenView('confirm')}>RESPAWN</button>
          </>
        )} />
      )}
      {relayStop?.kind === 'tall' && <RelayCeilingNote stop={relayStop} />}

      <Explanation>
        To alter your position in cyberspace, you must compute the cantor root for
        the region containing your origin and destination, and publish a root proof
        naming the proof that came before it. This forms a personal "hash chain" for
        your identity that mathematically proves a valid history of your actions
        without relying on a central authority to enforce movement rules.
        <br /><br />
        Not every row is a move. A pink row is a game. Another client can take
        this identity into a game by publishing an ENTER GAME action on this
        same chain; every action after it, shown as GAME and the game's own name
        for it, belongs to the game, until an EXIT GAME action closes it. None of
        those actions moves you through cyberspace: your position stays where
        you entered, and the exit puts you back there. While a game holds your
        avatar, ONOSENDAI will not sign a hop, a sidestep or a ride, because any
        of them inside a game would make your whole chain invalid from that
        point for every verifier. Leave the game in the client you entered it
        with, and you can move again from where you entered.
        <br /><br />
        Inside a game only two things are checked by the chain rules: that
        the game's actions link one to the next, and that none of them is a
        move through cyberspace (a hop, a sidestep, a boarding or a ride). Where
        a game action says you are inside the game is the game's own business:
        it may name any place, or none, and nothing here marks it for that.
        Entering a game must start where you stood and must not move you, and
        the exit must put you back exactly where you entered.
        <br /><br />
        A grey SKIPPED row is an action this client does not recognize, from an
        extension it does not implement. The chain is followed through it and
        it is passed over: it does not move you, and your next move continues
        after it from where your last recognized action put you. A red BROKEN
        row is an action that breaks a chain rule: out of place or malformed,
        such as a hop signed inside a game; starting somewhere other than where
        the chain stood; or a ride whose destination is the block it starts
        from. A verifier says the chain stops being valid at the first one, and
        from there on you stand frozen at your last valid position until you
        respawn: the red notice above names the row, says why, apologizes when
        the break is not your doing, and has RESPAWN.
        <br /><br />
        A game holds your avatar until the client you entered it with publishes
        an exit. If that client is gone, a respawn also leaves the game: it
        starts a new chain at your spawn point, and the game decides what
        leaving without an exit means.
        <br /><br />
        On the chain explorer's rail, every action is a tick. A full-height
        tick is your spawn or one of your moves. A pink tick is one of a game's
        actions, its entry and exit included; none of them moves you through
        cyberspace. A short grey tick is an action no verifier counts as a
        move: a SKIPPED action, which leaves you where you were, or a BROKEN
        action. From the first BROKEN action on, every tick stands at your last
        valid position, wherever the actions claim to go; the explorer shows
        what each one claimed on a line of its own.
      </Explanation>
    </section>
  )
}
