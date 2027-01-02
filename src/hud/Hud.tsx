/**
 * Hud.tsx - the overlay: who you are, where you are, what the pending hop
 * would cost, and what the chain has cost so far.
 */

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useViewDraft } from '../store/viewDraft'
import { formatBig, formatStep } from '../lib/space'
import { formatCellSizeLong } from 'sno-core/scale'
import { geocode } from '../lib/geocode'
import { canonicalViewAt, forgetView, namesCity, parseBlock, parseViewAt, readRecentViews, rememberView, whyNoBlock, whyNoPlace, RECENT_VIEWS_EVENT, RECENT_VIEWS_SHOWN, saveRecentViews, type RecentView, type ViewTarget } from '../lib/viewAt'
import { coordLink, placeHex, typedCoordRoute } from '../lib/coordRoute'
import { openCoordLink } from '../store/useCoordRoute'
import { parseGlyphHex } from '../lib/cairn'
import { openGlyphLookup } from '../store/useCairns'
import { StationLine } from './StationLine'
import { CairnRow } from './CairnRow'
import { GlyphLookup } from './GlyphLookup'
import { useCyberspace, type CyberspaceState } from '../store/useCyberspace'
import { sectorTag, terrainK, xyzToSectorId, type Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { useBuilder } from '../store/useBuilder'
import { padMode, type PadMode } from '../store/padMode'
import { useFollowView } from '../store/followView'
import { useTerrain } from '../store/useTerrain'
import { useScan } from '../store/useScan'
import { useShip } from '../store/useShip'
import { useShards } from '../store/useShards'
import { shortHex } from '../lib/time'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { AskBubble } from './AskBubble'
import { TvButton } from './TvScreen'
import { useProfile } from '../hooks/useProfile'
import { useMenuInset } from '../hooks/useMenuInset'
import { profileLabel } from '../store/useProfiles'
import { LoginModal } from './LoginModal'
import { LogoutButton, SignerStatus } from './SignerControls'
import { NotificationsButton } from './Notifications'
import { useProfileView } from '../store/useProfileView'
import { AvatarsPanel } from './AvatarsPanel'
import { AgentsPanel } from './AgentsPanel'
import { DiscoveredPanel, HiddenPanel } from './DiscoveredPanel'
import { InventoryPanel } from './InventoryPanel'
import { ChainPanel } from './ChainPanel'
import { DerezzPanel } from './DerezzPanel'
import { HyperspacePanel, stopPlane, stopPosition, viewStop } from './HyperspacePanel'
import { getStopByHeight, useHyperspace } from '../store/useHyperspace'
import { CITY_COORD, CITY_HEIGHT, CITY_LABEL, CITY_SCALE_EXP, cityPort, isCityLook, isCityPort } from '../lib/hyperspace/city'
import { viewCity } from '../store/cityView'
import { RelaysPanel } from './RelaysPanel'
import { TutorialPanel } from './TutorialPanel'
import { GamesPanel } from './GamesPanel'
import { TargetsPanel } from './TargetsPanel'
import { ShardsPanel } from './ShardsPanel'
import { Legend } from './Legend'
import { ViewPanel } from './ViewPanel'
import { MAIN_VIEW_MODES, useEffectiveModes, useModeRoles } from '../store/modeOrder'
import { ScaleLadder } from './ScaleLadder'
import { ProofPanel } from './ProofPanel'
import { CloudPanel } from './CloudPanel'
import { Explanation } from './Explanation'
import { LinksPanel } from './LinksPanel'
import { StarredPlaces } from './StarredPlaces'
import { PanelSlot } from './PanelSlot'
import { usePanelLayout, type Column, type PanelId } from '../store/usePanelLayout'
import { jobInProgress } from '../lib/cloud'
import { useMutes } from '../store/useMutes'
import { MuteListModal } from './MuteListModal'
import { useCover } from '../hooks/useCover'
import { SpeakeasyLine } from './SpeakeasyLine'
import { appVersion } from '../lib/tv/upgradeAnnounce'
import { CopyValue } from './ui/CopyValue'
import { copyText } from '../lib/copyText'
import { randomCoordHex } from '../lib/randomCoord'
import { Dices } from 'lucide-react'
import { useNewcomerView, useRevealClass } from '../newcomer/useNewcomer'
import { say } from '../newcomer/names'
import { SHARD_OFFER_KEY } from './shardOffer'

/** The menu footer's version: VERSION 2.1, or the build stamp for a build with no simple version. */
const SHOWN_VERSION = ((v) => (v ? `VERSION ${v}` : __ONOSENDAI_VERSION__))(appVersion())

const AXIS_LABEL: Record<string, string> = { x: 'X', y: 'Y', z: 'Z' }

function signed(axis: string, dir: number): string {
  return `${dir === 1 ? '+' : '-'}${AXIS_LABEL[axis]}`
}

function Brand(): JSX.Element {
  return (
    <header className="brand">
      {/* Intrinsic dimensions reserve the box before the file arrives, so
          even a cold cache cannot shift the layout under the pointer. */}
      <img src="/logo.png" alt="ONOSENDAI" width={1969} height={354} decoding="async" />
      <p>Cyberspace Protocol v2 spatial explorer</p>
      <div className="ask-row">
        <AskBubble />
        <TvButton />
      </div>
    </header>
  )
}

const SIGNER_LABEL: Record<string, string> = {
  local: 'LOCAL KEY',
  nip07: 'EXTENSION',
  nip46: 'BUNKER',
}

/** How long a tapped readout says COPIED before its label returns. */
const COPIED_MS = 1200

/** Tap to copy: which key was copied last, and the copier. The clipboard gets the raw text. */
function useCopied(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (key: string, text: string): void => {
    // The clipboard, or the old copy command where it is refused (lib/copyText).
    void copyText(text).then((ok) => {
      if (ok) { setCopied(key); window.setTimeout(() => setCopied((c) => (c === key ? null : c)), COPIED_MS) }
      // Neither worked: the value stays selectable.
    })
  }
  return [copied, copy]
}

function IdentityPanel(): JSX.Element {
  const identity = useCyberspace((s) => s.identity)
  const signerKind = useCyberspace((s) => s.signerKind)
  const live = useCyberspace((s) => s.live)
  const plain = useNewcomerView()
  const profile = useProfile(identity.pubkey)
  const [loginOpen, setLoginOpen] = useState(false)
  const [mutesOpen, setMutesOpen] = useState(false)
  const blocked = useMutes((s) => s.muted.pubkeys.size)

  const name = profileLabel(profile, identity.npub)

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Identity</h2>
        <span className={`tag ${live ? 'tag--live' : 'tag--local'}`}>{say(live ? 'LIVE' : 'LOCAL', plain)}</span>
      </header>

      <div className="identity__who">
        <ProfileTap pubkey={identity.pubkey}><ProfilePic pubkey={identity.pubkey} size={38} /></ProfileTap>
        <div className="identity__who-text">
          <span className="identity__name">{name}</span>
          <span className="identity__signer">{SIGNER_LABEL[signerKind] ?? signerKind}</span>
          <CopyValue className="secret__npub" value={identity.npub} shown={shortHex(identity.npub, 14, 8)} />
        </div>
        <div className="identity__acts">
          <button className="identity__change" onClick={() => useProfileView.getState().edit()}>PROFILE</button>
          <button className="identity__change" onClick={() => setLoginOpen(true)}>CHANGE</button>
          <LogoutButton />
        </div>
      </div>
      <SignerStatus />
      <div className="identity__row">
        <NotificationsButton />
        <button className="identity__change identity__blocked" onClick={() => setMutesOpen(true)} title="Who you blocked and what you muted, on your nostr mute list">
          BLOCKED{blocked > 0 ? ` (${blocked})` : ''}
        </button>
      </div>

      <Explanation>
        Your spawn location is equal to your public key. Use the generated key or
        sign in with your nostr keypair. LIVE indicates your proofs are being
        published so other identities can see your movements. LOCAL means proofs
        are stored on this device until you switch to LIVE. LOG OUT leaves the
        signer in use and goes back to this device's own key; everything stays
        here, and logging in again picks up where you left off. With a remote
        signer, SIGNER says when it last answered, TEST SIGNER asks it now, and
        PAIR AGAIN pairs it with a fresh QR code.
      </Explanation>

      {loginOpen && <LoginModal onClose={() => setLoginOpen(false)} />}
      {mutesOpen && <MuteListModal onClose={() => setMutesOpen(false)} />}
    </section>
  )
}

// Every pinned place (an End of Chain) and three others (viewAt readRecentViews),
// the identity signed in's own (store/recentViewsList.ts).
const loadRecent = readRecentViews
const saveRecent = saveRecentViews

// What is typed into the View panel's VIEW field (store/viewDraft.ts), still exported from here for its callers.
export { useViewDraft }

/**
 * The place's K (spec 5.2): the terrain height a hop to it pays on the
 * temporal axis, 0 to 16, from the coordinate and its plane alone. The same
 * figure the move label under the cursor quoted as k (scene/CoveringBox.tsx,
 * estimateHopCost's terrainK), one per place, not per axis.
 */
export function placeK(position: Position, plane: Plane): number {
  return terrainK(position.x, position.y, position.z, plane)
}

/**
 * A place as Position and View both show it: X, Y, Z, the sector and K, each
 * copied raw on a tap (the grouping commas are for reading, not for pasting
 * into a filter or a script), then its coordinate and its /C/ link.
 * K (arkinox, 2026-12-13: "at the very least the POSITION and VIEW panel
 * should show the k value of the coord") is at most two digits, in the grid's
 * fifth cell, so nothing moves as it changes.
 */
function PlaceReadout({ position, plane, sector, coordHex, linkHex }: { position: Position; plane: Plane; sector: string; coordHex: string; linkHex: string }): JSX.Element {
  const [copied, copy] = useCopied()
  // Four SHA-256 for a place, once per place (lib/terrainCache.ts measures it near 54 us).
  const k = useMemo(() => placeK(position, plane), [position, plane])
  const readout = (key: string, label: string, shown: string, raw: string): JSX.Element => (
    <div key={key}>
      <dt className={copied === key ? 'is-copied' : ''}>{copied === key ? 'Copied' : label}</dt>
      <dd><button className="copy" onClick={() => copy(key, raw)} title="Tap to copy">{shown}</button></dd>
    </div>
  )
  return (
    <>
      <dl className="stats stats--axes">
        {readout('x', 'X', formatBig(position.x), position.x.toString())}
        {readout('y', 'Y', formatBig(position.y), position.y.toString())}
        {readout('z', 'Z', formatBig(position.z), position.z.toString())}
        {readout('sector', 'Sector', sector, sector)}
        {readout('k', 'K', String(k), String(k))}
      </dl>

      <button className="hash copy" onClick={() => copy('coord', coordHex)} title="Tap to copy">
        <span className={`hash__label ${copied === 'coord' ? 'is-copied' : ''}`}>{copied === 'coord' ? 'copied' : 'coord'}</span>
        <code>{coordHex}</code>
      </button>
      <button className="hash copy" onClick={() => copy('link', coordLink(window.location.origin, linkHex))} title="Copy a link that opens ONOSENDAI looking at this place">
        <span className={`hash__label ${copied === 'link' ? 'is-copied' : ''}`}>{copied === 'link' ? 'copied' : 'link'}</span>
        <code>/C/{linkHex}</code>
      </button>
    </>
  )
}

function PlaneTag({ plane }: { plane: Plane }): JSX.Element {
  return <span className={`plane plane--${plane}`}>{plane === 0 ? 'DATASPACE' : 'IDEASPACE'}</span>
}

/**
 * Where your avatar is. Its link is your chain head's place, always (arkinox,
 * 2026-11-02): it used to follow a view, and that link now lives in the View
 * panel. Looking somewhere else is the View panel's too.
 */
export function PositionPanel(): JSX.Element {
  const position = useCyberspace((s) => s.position)
  const plane = useCyberspace((s) => s.plane)
  const coordHex = useCyberspace((s) => s.coordHex())
  const sector = useCyberspace((s) => s.sector())

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Position</h2>
        <PlaneTag plane={plane} />
      </header>
      <PlaceReadout position={position} plane={plane} sector={sector} coordHex={coordHex} linkHex={coordHex} />
      <SpeakeasyLine />
      <Explanation>
        Where your avatar stands: its X, Y and Z, the sector they fall in, and
        the coordinate of your chain head. K is the place's terrain height,
        0 to 16: the higher it is, the more work a hop there takes. Tap any
        figure to copy it. LINK copies a link that opens ONOSENDAI looking at your avatar. To look
        somewhere else without moving, use the View panel. While LIVE,
        SPEAKEASY shows up when you are inside one: a private relay for that
        region. ADD RELAY adds it to your relays. The relay goes by the last
        point of your chain it accepts, so if your chain stops before your
        head, it shows where, with RESPAWN when only a respawn gets you in.
      </Explanation>
    </section>
  )
}

/**
 * The place the View panel reads: the place a /C/ link shares
 * (lib/coordRoute.ts), which is what Position's link was until the two
 * panels split. Yours at your head; in a free view, the view's cursor, which
 * is what the pad and the fly move (and BUILD's build cursor); in any other
 * look (a block, a spectated avatar, your history), what it looks at.
 */
export function viewedPlace(s: Pick<CyberspaceState, 'position' | 'plane' | 'cursor' | 'anchor' | 'anchorPlane' | 'focus' | 'atHead'>): { position: Position; plane: Plane } {
  if (s.atHead()) return { position: s.position, plane: s.plane }
  return { position: s.focus?.drive ? s.cursor : s.anchor, plane: s.anchorPlane }
}

/**
 * The View panel (arkinox, 2026-11-02): exactly like Position, but its
 * figures are the view's (viewedPlace), and it holds the ways to look
 * somewhere: VIEW A COORDINATE, RECENT and STARRED PLACES, which were in
 * Position. Its layout id is `viewat` (store/usePanelLayout.ts). It leads the
 * menu while a free view or BUILD is up (Hud below).
 */
export function ViewAtPanel(): JSX.Element {
  // Each a stable reference out of the store, so no selector makes a fresh object.
  const position = useCyberspace((s) => viewedPlace(s).position)
  const plane = useCyberspace((s) => viewedPlace(s).plane)
  // At your head the coordinate is the chain's own, plane bit included (coordHex).
  const coordHex = useCyberspace((s) => (s.atHead() ? s.coordHex() : placeHex(viewedPlace(s).position, viewedPlace(s).plane)))
  // The city's view looks above its port (lib/hyperspace/city.ts cityPlace): its link is the port's own, block 500,000's.
  // A cursor moved off that spot links its own place.
  const cityUp = useHyperspace((s) => s.viewOwned && s.viewedStop === CITY_HEIGHT)
  const linkHex = cityUp && isCityLook(position, plane) ? CITY_COORD : coordHex
  const sector = sectorTag(xyzToSectorId(position.x, position.y, position.z))
  // Decimals go to the plane on show: yours at your head, the view's in a view.
  const lookedPlane = useCyberspace((s) => (s.atHead() ? s.plane : s.anchorPlane))
  const viewText = useViewDraft((s) => s.text)
  const setViewText = useViewDraft((s) => s.setText)
  const [viewBad, setViewBad] = useState(false)
  const [recent, setRecent] = useState<RecentView[]>(() => loadRecent())
  const [recentOpen, setRecentOpen] = useState(false)
  // A place added from elsewhere (the End of Chain a respawn leaves, viewAt
  // addRecentView): shown at once, with the list open so it is seen.
  useEffect(() => {
    const reload = (): void => { setRecent(loadRecent()); setRecentOpen(true) }
    // Another identity's list, or this one's read back: shown, the panel as it was.
    const shown = (): void => { setRecent(loadRecent()) }
    window.addEventListener(RECENT_VIEWS_EVENT, reload)
    window.addEventListener(RECENT_VIEWS_SHOWN, shown)
    return () => { window.removeEventListener(RECENT_VIEWS_EVENT, reload); window.removeEventListener(RECENT_VIEWS_SHOWN, shown) }
  }, [])
  const [finding, setFinding] = useState(false)
  const [viewNote, setViewNote] = useState<string | null>(null)
  const look = (typed: string, target: ViewTarget): void => {
    // The Cyber City's port, typed, linked or from RECENT, or the spot its view looks at: the city, whole
    // (store/cityView.ts). That spot starred at a zoom of the player's own keeps it.
    const city = isCityPort(target.position, target.plane)
      || (isCityLook(target.position, target.plane) && (target.scaleExp === undefined || target.scaleExp === CITY_SCALE_EXP))
    // Named when the label is more than the words its coordinate reads as:
    // a place found by name, a star's name, a recent place's name. VIEWING
    // then says it (FocusBar viewingLabel).
    const named = target.label !== parseViewAt(typed, target.plane)?.label
    // VIEW there. No pin: the cross marker is off (arkinox, 2026-11-11);
    // the star marks a place.
    if (city) viewCity()
    else useCyberspace.getState().viewAt(target.position, target.plane, target.label, target.scaleExp, { named })
    const next = rememberView(recent, { input: canonicalViewAt(typed), label: target.label, plane: target.plane })
    setRecent(next)
    saveRecent(next)
  }
  const refuse = (why: string): void => { setViewBad(true); setViewNote(why) }
  /** A block by its number, viewed as the line scrubber views it, and kept in RECENT by its coordinate under its name. */
  const viewBlock = (height: number): void => {
    const { tipHeight, sync } = useHyperspace.getState()
    // The Cyber City's place is known, so it never waits for the block list.
    if (height === CITY_HEIGHT) { setViewBad(false); setViewNote(null); look(CITY_COORD, { ...cityPort(), label: CITY_LABEL }); return }
    const stop = getStopByHeight(height)
    const why = whyNoBlock(height, tipHeight, !!stop, sync.status)
    if (why !== null || !stop) { refuse(why ?? ''); return }
    setViewBad(false)
    setViewNote(null)
    viewStop(stop)
    const next = rememberView(recent, { input: placeHex(stopPosition(stop), stopPlane(stop)), label: useCyberspace.getState().focus?.label ?? `BLOCK ${height}`, plane: stopPlane(stop) })
    setRecent(next)
    saveRecent(next)
  }
  /** A place in RECENT looked at again: a block as a block, at a block's zoom; anything else at the zoom you have. */
  const again = (r: RecentView): void => {
    const target = parseViewAt(r.input, r.plane)
    if (!target) return
    setViewText(r.input)
    setViewBad(false)
    setViewNote(null)
    const block = /^BLOCK (\d+) · (?:PORT|LANDFALL)$/.exec(r.label)
    if (block && getStopByHeight(Number(block[1]))) viewBlock(Number(block[1]))
    else look(r.input, { ...target, label: r.label })
  }
  // What is typed is read as it stands: axes, a coordinate, or a latitude and
  // longitude. Anything else is taken as a place by name and looked up once
  // (geocode.ts); what comes back is a latitude and longitude, remembered as
  // such under the place's own name, so the recent entry never needs the
  // lookup again. The dice hands its roll straight in, as if it were typed.
  const view = async (text: string = viewText): Promise<void> => {
    const typed = text.trim()
    if (!typed) return
    const target = parseViewAt(typed, lookedPlane)
    if (target) { setViewBad(false); setViewNote(null); look(typed, target); return }
    // A cairn's /G/ link, or G/ and its hex: GLYPHS below looks it up
    // (hud/GlyphLookup.tsx). Bare hex stays a /C/ region, as before.
    if (/^([a-z][a-z0-9+.-]*:\/\/[^/\s]+)?\/?g\//i.test(typed)) {
      const glyphs = parseGlyphHex(typed)
      if (glyphs) { setViewBad(false); setViewNote(null); openGlyphLookup(glyphs); return }
      setViewBad(true); setViewNote('A /G/ link is 6 to 32 bytes, as 12 to 64 hex characters.'); return
    }
    // A /C/ link, or its hex: a region opens as the link does, the address
    // and all (openCoordLink); a whole coordinate is the point, as typed hex is.
    // A link that names no coordinate is refused here, never sent to the lookup.
    const link = typedCoordRoute(typed)
    if (link?.kind === 'prefix') { setViewBad(false); setViewNote(null); openCoordLink(link.hex); return }
    const point = link?.kind === 'full' ? parseViewAt(link.hex, lookedPlane) : null
    if (link?.kind === 'full' && point) { setViewBad(false); setViewNote(null); look(link.hex, point); return }
    if (link) { setViewBad(true); setViewNote(`No place found for "${typed}".`); return }
    // A block by its number, or the Cyber City by its name: only what nothing above has taken (lib/viewAt.ts parseBlock).
    const block = namesCity(typed) ? CITY_HEIGHT : parseBlock(typed)
    if (block !== null) { viewBlock(block); return }
    if (!/[a-z]/i.test(typed)) { refuse(whyNoPlace(typed)); return }
    setFinding(true)
    setViewNote(null)
    try {
      const place = await geocode(typed)
      if (!place) { setViewBad(true); setViewNote(`No place found for "${typed}".`); return }
      const input = `${place.lat}, ${place.lon}`
      const found = parseViewAt(input, 0)
      if (!found) { refuse(`No place found for "${typed}".`); return }
      setViewBad(false)
      setViewText(input)
      look(input, { ...found, label: place.name.toUpperCase() })
    } catch (err) {
      setViewBad(true)
      setViewNote(`Could not look that up: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setFinding(false)
    }
  }
  // The dice (arkinox, 2026-11-18): a completely random coordinate, written
  // into the box so it can be seen and changed, then viewed exactly as if it
  // had been typed and VIEW pressed. Every 256-bit number is a place
  // (lib/randomCoord), so a roll never comes back refused.
  const roll = (): void => {
    const hex = randomCoordHex()
    setViewText(hex)
    setViewBad(false)
    setViewNote(null)
    void view(hex)
  }

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>View</h2>
        <PlaneTag plane={plane} />
      </header>
      {/* The block to ride to for this place, and whether the trip can be made (hud/StationLine.tsx). */}
      <StationLine position={position} plane={plane} />
      <PlaceReadout position={position} plane={plane} sector={sector} coordHex={coordHex} linkHex={linkHex} />
      {/* The place's link in a cairn, as 6 glyphs (hud/CairnRow.tsx). */}
      <CairnRow coordHex={linkHex} />

      {/* The free view: look at any place without walking there. Three axis
          values, or a coordinate as the tags carry it; the cursor comes along,
          so the pad drives from there and RETURN on the bar brings the view
          home. The last three places typed wait under RECENT. */}
      <div className="viewat">
        <span className="legend__label">View a coordinate</span>
        <form
          className="avatars__find viewat__find"
          onSubmit={(e) => { e.preventDefault(); void view() }}
        >
          <input
            className={`avatars__input ${viewBad ? 'is-bad' : ''}`}
            value={viewText}
            onChange={(e) => { setViewText(e.target.value); setViewBad(false); setViewNote(null) }}
            placeholder="x, y, z · a coordinate · a place on Earth"
            spellCheck={false}
            autoComplete="off"
            aria-label="A place to view"
            aria-invalid={viewBad}
          />
          <button className="avatars__go" type="submit" disabled={!viewText.trim() || finding} title="Look at this place without moving">{finding ? 'FINDING' : 'VIEW'}</button>
          <button
            className="avatars__go viewat__dice"
            type="button"
            onClick={roll}
            disabled={finding}
            title="Look at a completely random place"
            aria-label="Random coordinate"
          >
            <Dices aria-hidden="true" />
          </button>
        </form>
        {viewNote && <p className="notice">{viewNote}</p>}
        {/* Six glyphs to the cairns that start with them (hud/GlyphLookup.tsx). */}
        <GlyphLookup />
        {recent.length > 0 && (
          <div className="viewat__recent">
            <button className="viewat__toggle" onClick={() => setRecentOpen((o) => !o)} aria-expanded={recentOpen}>
              RECENT <span className="viewat__caret" aria-hidden="true">{recentOpen ? '▴' : '▾'}</span>
            </button>
            {recentOpen && (
              <ul className="viewat__list">
                {recent.map((r) => (
                  <li key={`${r.plane}:${r.input}`}>
                    <button className="viewat__item" onClick={() => again(r)} title={r.input}><span className={`plane plane--${r.plane} viewat__plane`}>{r.plane === 0 ? 'D' : 'I'}</span>{r.label}{r.pinned && <span className="viewat__kept" title="Kept in RECENT until you remove it with the × beside it, however many places you look at after it">KEPT</span>}</button>
                    {/* The shard list's delete, in the same place and the same
                        shape: the mark on the right of the row it removes. No
                        confirmation, unlike a shard, because a place is one
                        line of text that typing it again brings straight back. */}
                    <button
                      className="viewat__forget"
                      title={`Forget ${r.label}`}
                      aria-label={`Forget ${r.label}`}
                      onClick={() => { const next = forgetView(recent, r); setRecent(next); saveRecent(next) }}
                    >×</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {/* Starred Places, under RECENT: a tap goes there the way a recent
            place does, under its nickname or the name it was starred with,
            and at the zoom it was starred at. */}
        <StarredPlaces onGo={(p, target) => { setViewText(p.input); look(p.input, { ...target, scaleExp: p.scaleExp ?? target.scaleExp }) }} />
      </div>
    </section>
  )
}

function ScalePanel(): JSX.Element {
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const axes = useCyberspace((s) => s.axes())

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Scale</h2>
        <span className="scale-exp">2^{scaleExp}</span>
      </header>

      {/* Two columns: the axis key and the view facts on the left, the whole
          scale range on the right, so the ladder's height is not empty space
          beside three lines of text. */}
      <div className="scale__cols">
        <div className="scale__facts">
          <div className="axis-legend">
            <div className="axis-legend-item">
              <span className="axis-dot axis-dot--x"></span>
              <span className="axis-name">X axis</span>
            </div>
            <div className="axis-legend-item">
              <span className="axis-dot axis-dot--y"></span>
              <span className="axis-name">Y axis</span>
            </div>
            <div className="axis-legend-item">
              <span className="axis-dot axis-dot--z"></span>
              <span className="axis-name">Z axis (forward)</span>
            </div>
          </div>
          <dl className="stats stats--stack">
            <div>
              <dt>Step</dt>
              <dd>{formatStep(scaleExp)}</dd>
            </div>
            <div>
              <dt>Cursor</dt>
              <dd>{formatCellSizeLong(scaleExp)}</dd>
            </div>
            <div>
              <dt>Screen up</dt>
              <dd>{signed(axes.up.axis, axes.up.dir)}</dd>
            </div>
            <div>
              <dt>Screen right</dt>
              <dd>{signed(axes.right.axis, axes.right.dir)}</dd>
            </div>
            <div>
              <dt>Looking along</dt>
              <dd>{signed(axes.out.axis, -axes.out.dir)}</dd>
            </div>
          </dl>
        </div>
        <ScaleLadder />
      </div>

      <Explanation>
        2^0 is the atomic-scale view of cyberspace; things don't get any smaller.
        Your view can scale up exponentially until 2^85, which is the full size of
        cyberspace (along each axis). The cursor represents a cubic meter at 2^33.
        Earth is visible around 2^50.
      </Explanation>
    </section>
  )
}

/**
 * The keys for the mode the pad is in (arkinox, 2026-11-11: the Controls panel
 * always showed HOP's; it shows the current mode's now). HOP lines up a move,
 * VIEW is a free look that flies, WALK is first person, BUILD places things.
 * Shared keys (H, V, Y, M, Tab, Esc, P, L, the chain explorer) sit under every mode.
 */
const SHARED_ROWS: Array<[string, string]> = [
  ['Enter (VIEW)', 'hold: HOP HERE, to the cursor; Shift+Enter hops at once'],
  ['N', 'SCAN on / off, in VIEW'],
  ['M', 'menu open / closed'],
  ['V / Tab', 'VIEW from behind you; again, back to GO; while the camera is away, behind you (elsewhere Tab: previous view)'],
  ['C', 'canonical view (facing the black sun)'],
  ['0', 'center the view on the cursor again after a pan'],
  ['P', 'toggle plane'],
  ['L', 'hyperspace line scrubber'],
  ['[ / ]', 'chain explorer: back / forward one action'],
  ['Home / End', 'chain explorer: spawn / live head'],
  ['Esc', 'close: dialog, then menu, then the latest chip'],
]

const MODE_ROWS: Record<PadMode, { title: string; rows: Array<[string, string]>; hint: string }> = {
  terrain: {
    title: 'Controls · TERRAIN',
    rows: [
      ['W A S D', 'walk: forward, left, back, right'],
      ['Shift', 'run (hold)'],
      ['Space', 'jump (you climb a block one higher by walking into it)'],
      ['Click / Q', 'mine'],
      ['Right click / E', 'place'],
      ['F', 'smash (hold)'],
      ['K', 'take every prize here (TAKE ALL)'],
      ['T (recording)', 'back to the blueprint tool'],
      ['Wheel click', 'air placement on or off'],
      ['1 to 9', 'choose a block'],
      ['I', 'inventory'],
      ['G', 'survey the chunk here or ahead; open or close its survey card'],
      ['T or G + Space', 'SAVED: your saved chunks and places'],
      ['J', 'unlock the chunk you stay in (UNLOCK on CHUNK LOCK), also with the mouse captured'],
      [SHARD_OFFER_KEY, 'open the shard or sprite you clicked or a new blueprint (OPEN on its chip), or go through the portal you stand in (USE), also with the mouse captured'],
      ['Z', 'gravity on / off'],
      ['C', 'down, with gravity off'],
      ['V / Tab', 'VIEW'],
      ['G held + Shift', 'DEVELOP instead of SURVEY, where offered'],
      ['T / Esc', 'back (on the tour); Esc also closes the bag, a card or a dialog'],
      ['Compass', 'click or tap, then ROT: rotate the world 90°'],
    ],
    hint: 'TERRAIN walks the blocks of the chunks you surveyed: every step goes to your chain, as in WALK. Mine and place within 16 blocks of your avatar.',
  },
  hop: {
    title: 'Controls · HOP',
    rows: [
      ['W A S D', 'move cursor one step'],
      ['R / F', 'cursor FAR / NEAR along the depth axis'],
      ['Space', 'commit hop or sidestep (compute proof)'],
      ['X', 'cancel proof / recall cursor'],
      ['Q / E', 'scale step out / in (zoom)'],
      ['↑ ← ↓ →', 'rotate view 90° (the compass ROT arrows)'],
      ['B', 'build mode in / out'],
      ['N', 'scan mode in / out'],
    ],
    hint: 'HOP lines up a move with the cursor and commits it with Space, which computes its proof and signs it. W A S D move the cursor, R and F move it FAR and NEAR along the depth axis, and Q and E zoom. X recalls the cursor to your avatar. B goes into build mode. On the pad, WALK beside the mode button goes into WALK when the cursor is on your avatar and nothing is under way.',
  },
  view: {
    title: 'Controls · VIEW',
    rows: [
      ['W A S D', 'fly the view forward, left, back, right (hold)'],
      ['R / F or C', 'fly the view up / down (hold)'],
      ['NUDGE open', 'the same keys step the cursor one cell instead: W up, A left, S or C down, D right, R into the screen, F out of it'],
      ['Arrow keys', 'move the cursor one cell on screen'],
      ['Space', 'hold: HOP HERE, a full bar hops to the cursor'],
      ['Shift + Space', 'HOP HERE at once'],
      ['X', 'recall: the cursor back to your avatar; there already, the camera back behind you (region mode: reset the cursor, collapse the region)'],
      ['X (NUDGE open)', 'scale back to 2^0 (RESET ZOOM); at 2^0, recall'],
      ['Q / E', 'scale step out / in (zoom)'],
      ['N', 'SCAN on / off'],
      ['T', 'SAVED: your saved chunks and places'],
      [SHARD_OFFER_KEY, 'open the shard or sprite you clicked or a new blueprint (OPEN on its chip), or go through the portal you stand in (USE)'],
    ],
    hint: 'VIEW is a free look from your head. W A S D fly the view level, the way the camera faces, R flies it up and F or C down; the cursor waits, and comes to the middle of the view once you stop. Open NUDGE and the same keys step the cursor a cell at a time, W and S up and down, R and F into the screen and out of it; the arrow keys always do. Hold Space (or HOP HERE) to hop to the cursor: let go before the bar is full and nothing happens, and Shift+Space hops at once. Enter opens the CHAT. X, or RECALL on the pad, brings the cursor home and VIEW stays; Esc, V or Tab go back to MAIN. The Region button picks a region for a private speakeasy.',
  },
  walk: {
    title: 'Controls · WALK',
    rows: [
      ['W A S D', 'walk: forward, left, back, right'],
      ['Shift', 'run (hold)'],
      ['Space', 'jump (gravity on) or up a cell'],
      ['C', 'down a cell, or absorb a bounce'],
      ['Z', 'gravity on / off'],
      ['X', 'stop the walk, or leave WALK for the mode you came from'],
      ['Compass', 'click or tap, then ROT: rotate the world 90° (gravity follows)'],
    ],
    hint: 'WALK is first person: every press is a step, proved behind you. W A S D walk, hold Shift to run, Space jumps, C goes down, and Z switches gravity. On a touch screen, push the stick to its edge to run. X stops the steps still to prove, or leaves WALK for HOP, VIEW, BUILD or SCAN, whichever you came from; on the pad, so do WALK and the dim mode button.',
  },
  build: {
    title: 'Controls · BUILD',
    rows: [
      ['W A S D', 'move the build cursor'],
      ['R / F', 'build cursor FAR / NEAR'],
      [', / .', 'build step finer / coarser'],
      ['Space', 'place what is lined up, or press the option in the focus ring'],
      ['Z', 'turn what is lined up a quarter about Y'],
      ['PageUp / PageDown', 'placing cards: card before / after'],
      ['- / =', 'placing cards: focus ring to the option before / after'],
      ['Ctrl + Enter', 'placing cards: HIDE (their main button)'],
      ['X', 'recall the build cursor to your avatar'],
      ['B', 'leave build mode'],
      ['N', 'scan mode, where the build cursor is'],
      ['T', 'TERRAIN: mine and place blocks near your avatar'],
    ],
    hint: 'BUILD places things at a build cursor and never moves you. The movement keys and zoom move that cursor; , and . change the step it places at; Space places. With something lined up, Z turns it about Y, PageUp and PageDown flip the placing cards, - and = move a focus ring over the options on the card, Space presses the option in the ring, and Ctrl+Enter is HIDE. X, or RECALL on the pad, brings the build cursor home and BUILD stays; B leaves. T opens TERRAIN, where you walk, mine and place blocks near your avatar; T or Esc comes back.',
  },
  scan: {
    title: 'Controls · SCAN',
    rows: [
      ['W A S D', 'move cursor one step'],
      ['R / F', 'cursor FAR / NEAR along the depth axis'],
      [', / .', 'scan height down / up'],
      ['Space', 'scan the purple cube'],
      ['X', 'cancel the scan, or recall the cursor'],
      ['Q / E', 'scale step out / in (zoom)'],
      ['↑ ← ↓ →', 'rotate view 90° (the compass ROT arrows)'],
      ['N', 'scan mode out, back to HOP'],
    ],
    hint: 'SCAN looks for things hidden at the scan height in the purple cube at the cursor. Up to your device limit it is free; above it HOSAKA computes it for the price shown, and only the SCAN button pays.',
  },
}

/** SCAN's keys past the tour: VIEW's, with Space kept for the scan (review of #1118). */
const SCAN_PAST_ROWS: { title: string; rows: Array<[string, string]>; hint: string } = {
  title: 'Controls · SCAN',
  rows: [
    ['W A S D', 'fly the view forward, left, back, right (hold)'],
    ['R / F or C', 'fly the view up / down (hold)'],
    ['NUDGE open', 'the same keys step the cursor one cell instead: W up, A left, S or C down, D right, R into the screen, F out of it'],
    ['Arrow keys', 'move the cursor one cell on screen'],
    [', / .', 'scan height down / up'],
    ['Space', 'scan the purple cube'],
    ['X', 'cancel the scan, or recall the cursor'],
    ['X (NUDGE open)', 'cancel the scan, or the scale back to 2^0 (RESET ZOOM); at 2^0, recall'],
    ['Q / E', 'scale step out / in (zoom)'],
    ['N', 'SCAN off, back to VIEW'],
  ],
  hint: 'SCAN looks for things hidden at the scan height in the purple cube at the cursor, with VIEW\'s keys to move about. Up to your device limit it is free; above it HOSAKA computes it for the price shown, and only the SCAN button pays.',
}

/** The keys while something is being placed in VIEW past the tour: they step it, and the zoom and X keep their own (hooks/useKeyboard.ts placingInView). */
const PLACE_ROWS: { title: string; rows: Array<[string, string]>; hint: string } = {
  title: 'Controls · PLACE',
  rows: [
    ['W A S D', 'move it one step: into the screen, left, out of it, right, NUDGE open or shut'],
    ['R / F or C', 'move it one step up / down'],
    ['Arrow keys', 'move it one step on screen'],
    ['Q / E', 'scale step out / in (zoom)'],
    [', / .', 'step finer / coarser'],
    ['Space', 'place it, or press the option in the focus ring'],
    ['Ctrl + Enter', 'place it (the main button)'],
    ['Z', 'turn it a quarter about Y'],
    ['PageUp / PageDown', 'placing cards: card before / after'],
    ['- / =', 'placing cards: focus ring to the option before / after'],
    ['X', 'bring it back to your avatar, still placing'],
  ],
  hint: 'Placing in VIEW, the movement keys move what you are placing, never the camera, and Q and E zoom. Space places it. X, or RECALL on the pad, brings it back to your avatar; Esc is CANCEL.',
}

/** VIEW's keys in the tour and /demo, which keep the cursor keys and the Space and Shift flies they taught. */
const VIEW_TOUR_ROWS: { title: string; rows: Array<[string, string]>; hint: string } = {
  title: 'Controls · VIEW',
  rows: [
    ['W A S D', 'move cursor one step'],
    ['R / F', 'cursor FAR / NEAR along the depth axis'],
    ['Enter', 'hold: HOP HERE, a full bar hops to the cursor'],
    ['Shift + Enter', 'HOP HERE at once'],
    ['Space', 'fly the view forward (hold)'],
    ['Shift', 'fly the view back (hold)'],
    ['X', 'recall cursor and view to your avatar, still in VIEW (region mode: reset the cursor, collapse the region)'],
    ['Q / E', 'scale step out / in (zoom)'],
    ['↑ ← ↓ →', 'rotate view 90° (the compass ROT arrows)'],
    ['N', 'SCAN on / off'],
  ],
  hint: 'VIEW is a free look from your head: the cursor moves without lining up a hop. Hold Enter (or HOP HERE) to hop to the cursor: let go before the bar is full and nothing happens, and Shift+Enter hops at once. Space and the fly buttons fly the view forward the way the camera faces, and Shift flies it back; R and F are FAR and NEAR, a cell at a time. X, or RECALL on the pad, brings the cursor home and VIEW stays; Esc, V or Tab go back to MAIN. The Region button picks a region for a private speakeasy.',
}

/** VIEW behind you (store/followView.ts): GO's walking keys, and what leaves you. */
const BEHIND_ROWS: { title: string; rows: Array<[string, string]>; hint: string } = {
  title: 'Controls · VIEW',
  rows: [
    ['W A S D', 'walk: forward, left, back, right'],
    ['Shift', 'run (hold)'],
    ['Space', 'jump'],
    ['C', 'down, with gravity off; a quick double press switches gravity'],
    ['Z', 'gravity on / off'],
    ['Wheel', 'camera nearer or farther'],
    ['Drag', 'the camera lets go of you; X brings it back'],
    ['Arrow keys', 'the camera lets go of you and the cursor moves one cell'],
    ['N', 'SCAN'],
    ['X', 'stop the walk'],
    ['1 to 9', 'choose a slot'],
    ['I', 'inventory'],
    ['T', 'SAVED: your saved chunks and places'],
  ],
  hint: 'VIEW from behind you: the same walk as GO, every step on your chain. Mining, placing, SMASH and SURVEY work in GO. V goes back.',
}

/**
 * A hovercraft's seat (UNDERTOW, APSIS, NOCTURNE: lib/ships/shipDef.ts keys): its own keys in the list, in the kind's
 * order, each said here; MAIN's walking keys are not what they do there.
 */
const HOVER_KEY_SAYS: Record<string, string> = {
  THROTTLE: 'drive; held at full a moment, it locks at full',
  STEER: 'steer left / right',
  AIRBRAKE: 'left / right airbrake',
  BRAKE: 'both airbrakes, the full brake; lets a locked drive go',
  FLOAT: 'float height up / down',
  'AUTO AIRBRAKE': 'AUTO AIRBRAKE on / off',
}

export function Controls(): JSX.Element {
  const walking = useCyberspace((s) => s.walking)
  const viewing = useCyberspace((s) => s.viewing())
  // A placing session past the tour shows VIEW's keys (store/placeSession.ts).
  const building = useBuilder((s) => s.active && !s.quiet)
  const scanning = useScan((s) => s.active)
  const terrain = useTerrain((s) => s.active)
  const mode = padMode(walking, building, viewing, scanning, terrain)
  // VIEW's keys past the tour and in /demo (owner, 2026-12-04); a tour run and the newcomer view keep the ones they teach.
  const pastTour = useEffectiveModes() === MAIN_VIEW_MODES
  const behind = useFollowView((s) => s.on)
  // Something lined up in VIEW has its own keys, and SCAN's N does nothing there (review of #1379).
  const placing = useShards((s) => s.pending !== null) && pastTour && mode === 'view'
  const { title, rows: modeRows, hint } = behind && terrain ? BEHIND_ROWS : placing ? PLACE_ROWS : mode === 'view' && !pastTour ? VIEW_TOUR_ROWS : mode === 'scan' && pastTour ? SCAN_PAST_ROWS : MODE_ROWS[mode]
  // Past the tour Enter opens the CHAT in MAIN and VIEW alike and Space held is HOP HERE (owner, 2026-12-15: "Enter should
  // be Chat"; the VIEW rows say Space); C is down there (each mode's rows), so the canonical view is C's on the tour only.
  const shared = pastTour
    ? SHARED_ROWS.filter((r) => r[0] !== 'C' && !(placing && r[0] === 'N')).map((r): [string, string] => (r[0] === 'Enter (VIEW)' ? ['Enter', 'open the CHAT'] : r))
    : SHARED_ROWS
  // MODES can put WALK in the mode button's ring (store/modeOrder.ts): X then only stops the walk.
  const walkInRing = useModeRoles().ring.includes('walk')
  const ringRows = mode === 'walk' && walkInRing ? modeRows.map((r): [string, string] => (r[0] === 'X' ? ['X', 'stop the walk'] : r)) : modeRows
  // Past the tour C is down in MAIN, a quick double C switching gravity (owner, 2026-12-15: "C should be down"; the double
  // press was F's from 2026-12-12).
  const mainRows = pastTour && mode === 'terrain' && !behind ? ringRows.map((r): [string, string] => (r[0] === 'C' ? ['C', 'down, with gravity off; a quick double press switches gravity'] : r)) : ringRows
  // In a hovercraft's seat its own keys (HOVER_KEY_SAYS), under its name.
  const hoverSeat = useShip((s) => (s.seated?.ground?.hover ? s.seated : null))
  const rows = hoverSeat ? (hoverSeat.keys ?? []).map((k): [string, string] => [k.keys.join(' / '), HOVER_KEY_SAYS[k.label] ?? k.label.toLowerCase()]) : mainRows
  const heading = hoverSeat ? hoverSeat.name : title

  return (
    <section className="panel panel--controls">
      <header className="panel__head">
        <h2>{heading}</h2>
      </header>
      <dl className="keys">
        {/* Keyed by place: a mode's own row and the shared one may name the same key (N in VIEW), and a list keyed by it
            left the old N behind as the rows changed. */}
        {[...rows, ...shared].map(([key, description], i) => (
          <div key={i}>
            <dt>
              <kbd>{key}</kbd>
            </dt>
            <dd>{description}</dd>
          </div>
        ))}
      </dl>
      <Explanation>
        These are the keys for the mode you are in; the pad and its buttons do
        the same on a touch screen. {hint} P switches the plane, and L opens
        the hyperspace line scrubber. [ and ] step through your chain, Home and End jump to its
        spawn and live head. A pan (two fingers, or a right or Shift drag)
        stays while you move; 0, or the crosshair button by the compass (under
        it, or beside it on a phone held sideways), centers the view again. Esc closes the topmost thing: a dialog, then the
        menu, then the latest chip.
      </Explanation>
    </section>
  )
}

/**
 * Every panel under its layout id (usePanelLayout). The default order there
 * is the menu as it was before the order could change: the left column held
 * Identity, then Agents (added 2026-10-10, ruling 4 of the agents track:
 * beside IDENTITY and LINKS), then the three bag panels (Keys and Chests B1,
 * ruling 14) in a bag's order of life (HIDDEN BAGS, on the relay and not yet
 * opened by your keys; DISCOVERED BAGS, opened where it stands; ITEMS, what
 * you hold), then Create, Avatars, Targets and the Official links; the right
 * column Scale, Position, Movement proof, Cloud compute, Proof chain,
 * Hyperspace, View (what the scene draws, just above the Legend that decodes
 * it), Legend, Controls, Derezz and Relays.
 */
const PANELS: Record<PanelId, () => JSX.Element | null> = {
  identity: IdentityPanel,
  agents: AgentsPanel,
  hidden: HiddenPanel,
  discovered: DiscoveredPanel,
  items: InventoryPanel,
  games: GamesPanel,
  create: ShardsPanel,
  avatars: AvatarsPanel,
  targets: TargetsPanel,
  links: LinksPanel,
  scale: ScalePanel,
  position: PositionPanel,
  viewat: ViewAtPanel,
  proof: ProofPanel,
  cloud: CloudPanel,
  chain: ChainPanel,
  hyperspace: HyperspacePanel,
  view: ViewPanel,
  legend: Legend,
  controls: Controls,
  derezz: DerezzPanel,
  relays: RelaysPanel,
  tutorial: TutorialPanel,
}

/**
 * Where a lifted panel lands for a pointer at (x, y): in the column under
 * the point (or nearest it, when the point is in the gap between the
 * columns), before the first panel there whose middle is below the point,
 * last when none is. The lifted panel is skipped, and so is a leading
 * panel: it is drawn at the top of the left column, not at its saved place,
 * and the saved order is what a drag edits.
 */
function dropTarget(hud: HTMLElement, lifting: PanelId, leads: readonly PanelId[], x: number, y: number): { column: Column; before: PanelId | null } | null {
  let column: HTMLElement | null = null
  let nearest = Infinity
  for (const col of hud.querySelectorAll<HTMLElement>('.hud__col')) {
    const r = col.getBoundingClientRect()
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
    if (d < nearest) { nearest = d; column = col }
  }
  if (!column) return null
  const name = column.dataset.column as Column
  for (const slot of column.querySelectorAll<HTMLElement>(':scope > [data-panel-id]')) {
    const id = slot.dataset.panelId as PanelId
    if (id === lifting || leads.includes(id)) continue
    const r = slot.getBoundingClientRect()
    if (y < r.top + r.height / 2) return { column: name, before: id }
  }
  return { column: name, before: null }
}

export function Hud({ menuOpen = false }: { menuOpen?: boolean }): JSX.Element {
  // With a destination picked, the ride is the thing you are doing: the
  // Hyperspace panel leads the left column until the destination is cleared.
  const rideSet = useHyperspace((s) => s.destination !== null)
  // HOSAKA outranks even that: while a payment is awaited or a job is under
  // way the cloud panel takes the first panel position, under the brand.
  const cloudLeads = useCyberspace((s) => s.cloud.status === 'awaiting_payment' || jobInProgress(s.cloud.status))
  // A move being computed does not move the proof panel: it stays in its own
  // place while it works (owner, 2026-11-24: "currently when a proof is in
  // progress the movement proof panel is promoted to the top of the menu.
  // this was a mistake").
  // A free view puts the View panel first (arkinox, 2026-11-02: "rises to
  // position 1 while VIEW mode is active"):
  // its figures are the view's cursor. BUILD mode does too: it put the
  // Position panel first (arkinox, 2026-10-08) because VIEW, RECENT and the
  // starred places there are how the build cursor jumps, and those moved to
  // the View panel, whose figures are the build cursor. The left column
  // comes first on a phone too, where the columns stack, so it is the first
  // panel on both. Back in its own place when the view or the mode ends.
  const building = useBuilder((s) => s.active)
  const freeView = useCyberspace((s) => s.focus?.drive === true && s.exploreIndex === null)
  // The saved layout (arkinox, 2026-10-10): read before the first render, so
  // a refresh shows the menu as it was left, and written on every fold and
  // move. A priority state above only rearranges what is drawn; it writes
  // nothing here, so when it ends the saved order applies again untouched.
  const order = usePanelLayout((s) => s.order)
  const [lifting, setLifting] = useState<PanelId | null>(null)
  const drag = useRef<{ id: PanelId; pointerId: number } | null>(null)
  const hudRef = useRef<HTMLDivElement>(null)
  const grabRef = useRef<HTMLDivElement>(null)
  // Beside the scene on a desktop the columns cover its sides, and BUILD
  // frames the cursor between them (hooks/useCover). Not as the phone's menu,
  // which covers the whole scene while it is open.
  const leftRef = useCover('left', !menuOpen)
  const rightRef = useCover('right', !menuOpen)
  // Beside the scene the columns also cover the screen's edges, where the
  // controls stand on a wide screen: the controls slide inboard of them
  // while they are open (hooks/useMenuInset; owner, 2026-11-22).
  useMenuInset(hudRef, !menuOpen)

  // The tutorial's front panel (usePanelLayout front) outranks them all while
  // it asks: the Earth route's HYPERSPACE, BOARD and RIDE at the very top.
  const front = usePanelLayout((s) => s.front)
  const leads: PanelId[] = front ? [front] : []
  const lead = (id: PanelId): void => { if (!leads.includes(id)) leads.push(id) }
  if (building || freeView) lead('viewat')
  if (cloudLeads) lead('cloud')
  if (rideSet) lead('hyperspace')
  // AGENTS is drawn for everyone, as a BETA (arkinox, 2026-10-13: "ship it
  // so that we can make the agent panel public"). From 2026-10-10 it was
  // drawn only for someone a bot profile named as operator, while TALK and
  // the follow rule were missing; both have shipped. It sits in its saved
  // place, which the hidden days kept.
  // The TUTORIAL panel (feedback item 17) is drawn for everyone, switched off
  // too: its switch lives in it (owner, 2026-11-13), so it can be turned back on.
  // The newcomer view draws only the panels the tour has reached
  // (newcomer/reveal.ts), leading ones too; a panel arriving fades in.
  const veil = useRevealClass()
  const shown = (id: PanelId): boolean => veil(`panel.${id}`) !== ' nc-veiled'
  const hidden = (id: PanelId): boolean => leads.includes(id) || !shown(id)
  const left = [...leads.filter(shown), ...order.left.filter((id) => !hidden(id))]
  const right = order.right.filter((id) => !hidden(id))

  // The drag. The pointer is captured by the drag surface (the .hud__grab
  // div), not by the grip it started on: a lifted panel moves in the DOM as
  // the pointer passes other panels, and a column change mounts it afresh,
  // and either would end a capture held by the grip (a removed element
  // loses its capture, and a touch's events then go to the node it began
  // on). The surface never moves, so the gesture outlives every reorder.
  const grab = (id: PanelId, e: ReactPointerEvent<HTMLButtonElement>): void => {
    const surface = grabRef.current
    if (!surface || drag.current || e.button !== 0) return
    try { surface.setPointerCapture(e.pointerId) } catch { return }
    e.preventDefault()
    drag.current = { id, pointerId: e.pointerId }
    setLifting(id)
  }
  const over = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId || !hudRef.current) return
    const target = dropTarget(hudRef.current, d.id, leads, e.clientX, e.clientY)
    if (target) usePanelLayout.getState().move(d.id, target.before, target.column)
  }
  // Up, cancel and a lost capture all end it; the order is already saved.
  const drop = (): void => {
    if (!drag.current) return
    drag.current = null
    setLifting(null)
  }

  const slot = (id: PanelId): JSX.Element => {
    const Panel = PANELS[id]
    return (
      <PanelSlot key={id} id={id} lead={leads.includes(id)} lifting={lifting === id} onGrab={grab} arriving={veil(`panel.${id}`) === ' nc-arrive'}>
        <Panel />
      </PanelSlot>
    )
  }

  const cls = ['hud', menuOpen && 'hud--menu', lifting && 'hud--dragging'].filter(Boolean).join(' ')
  return (
    <div ref={hudRef} className={cls}>
      <div ref={leftRef} className="hud__col hud__col--left" data-column="left">
        <Brand />
        {left.map(slot)}
      </div>
      <div ref={rightRef} className="hud__col hud__col--right" data-column="right">
        {right.map(slot)}
        {/* The licenses, just above the build: the code is CC BY-SA, the
            logo is arkinox's under CC BY-NC-ND, and the name is covered by
            neither (NOTICE.md). Under them, the terms (public/terms.html). */}
        <div className="hud__license">
          <div>CODE <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="license noopener noreferrer">CC BY-SA 4.0</a></div>
          <div>LOGO © 2023-2026 ARKINOX <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/" target="_blank" rel="license noopener noreferrer">CC BY-NC-ND 4.0</a></div>
          <div><a href="/terms" target="_blank" rel="noopener">TERMS AND DISCLAIMER</a></div>
        </div>
        {/* The version, last thing in the menu: the simple one people see
            (2.1, 2.2, ...; owner, 2026-11-12), the build this page runs. The
            build stamp (2, the day it was merged, how many PRs had merged
            that day, and which PR this is) is in its title, for debugging. */}
        <div className="hud__version" title={`build ${__ONOSENDAI_VERSION__} (2 . day merged . PRs merged that day . this PR)`}>
          {SHOWN_VERSION}
        </div>
      </div>
      <div ref={grabRef} className="hud__grab" onPointerMove={over} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop} aria-hidden="true" />
    </div>
  )
}
