/**
 * ItemRows.tsx: the key line and the chest block, wherever found things are
 * listed (Keys and Chests B1 §3.2).
 *
 * A keypair item found says its name and who forged it, with TAKE, which
 * puts it in your ITEMS (arkinox, 2026-10-10: "keys ARE items"; the
 * TypeScript names keep saying key). Found is not held (arkinox, 2026-10-26:
 * "I dont want items to automatically be added to my inventory the moment i
 * decrypt them from a bag. i want to TAKE them"), so an item opens chests
 * only once it is taken. A chest says its name and what opens it; when
 * something you hold does (an item whose public key is the lock, or the lock
 * is your own identity), OPEN decrypts it where it stands and lists what is
 * inside, each row with TAKE, which copies the thing into ITEMS, and TAKE
 * ALL under the list (arkinox, 2026-10-26: "TAKE on each row. make the take
 * button bigger. add a TAKE ALL at the bottom of the list."). An item inside
 * is taken like anything else. A chest inside a chest is a chest block of
 * its own, so chaining reads as nesting.
 *
 * Used by the bag record (LootDetail), the nearby list (NearbyLootModal), the
 * item modal (SecretModal) and the ITEMS panel's taken chests, so a chest
 * opens the same way from every door. Opening is a local act: nothing is
 * published. An opened door has CLOSE instead (arkinox, 2026-11-01), local
 * too: the door shuts and its room dissolves (store/rooms closeDoor), and its
 * OPEN then needs no key, its secret being kept here. TAKE and OPEN answer
 * only where the thing is, your own anywhere (store/onSite.ts); elsewhere they
 * stand in their place, dimmed. An item's picture stands where its kind's icon would, in every
 * row that draws one (ItemFace); the key line itself is the words.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { DraftingCompass } from 'lucide-react'
import { useProfile } from '../hooks/useProfile'
import { nameLabel } from '../lib/nameLabel'
import { isGuideAuthor } from '../tutorial/guideBags'
import { cashuLabel, readCashuToken } from '../lib/cashu'
import { BIG_CHEST_SIGNER_WORDS, chestSealer, rhythmWithSecret, openWithSecret, usesExtendedLength, openWithSigner, openerFor, readContents, requiresLabel, revealedIn, type ChestEntry, type Opener } from '../lib/chests'
import { positionOf, useShards } from '../store/useShards'
import { wearOf } from '../lib/itemModel'
import { BagLeftOut, BagUnreadable, hiddenLabel, itemLineage, keyItemOf, type ChestItem, type Hidden } from '../lib/hidden'
import { ItemThumb } from './ItemThumb'
import { OpensWith } from './KeyListingRow'
import { holdsEntry, holdsItem, openingKeys, type HeldFrom, type HeldItem, type HeldPlace } from '../lib/inventory'
import { carriedLabel } from '../lib/keyringLocks'
import { useKeyringLookup } from '../store/useKeyring'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { onSite, useReach, type Reach, type TakenFrom } from '../store/onSite'
import { useMelody } from '../store/useMelody'
import { isMelodyKey, keptMelody, useMelodyKept } from '../store/melodyKept'
import { isTestTune } from '../store/melodySeal'
import { recoverMelodies } from '../store/melodySync'
import { useMelodyPlayable } from '../store/voidsirenRule'
import { VOIDSIREN_NAME } from '../lib/voidsiren/item'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { usePlayback, playbackTimes } from './melody/usePlayback'
import { playTine, useTines } from './melody/tines'
import { useInventory } from '../store/useInventory'
import { forgetRefusal, openedByHand, openedContents, openedKey, readRefused, refuseRead, rememberOpened, useOpenedChests } from '../store/useOpenedChests'
import { celebrateClose, celebrateOpen, celebrateReopen, takeAndVanish, yieldToWorld } from '../store/useOpenCeremony'
import { useCeremony } from '../store/useCeremony'
import { isDoor, lookOf } from '../lib/looks'
import { doorSecretWithKey, doorSecretWithSigner } from '../lib/doors'
import { closeDoor, doorAsFound, doorSecret, fillRoom, ownOpenOwed, openDoorNow, reopenClosedDoor } from '../store/rooms'
import { commitDoorSecret } from '../store/doorSecrets'
import { breatheDoorRoom } from '../store/useRoomOutline'
import { useToast } from '../store/useToast'
import { closedByMe } from '../store/closedDoors'
import { hiddenDecided, hiddenVersion, onHiddenChange, storageMode } from '../store/hiddenStorage'
import { chestLoot } from '../lib/lootObjects'
import { landedAt } from '../lib/ceremony'
import { resumeAudio } from '../lib/audioContext'
import { prefersReducedMotion } from '../hooks/useReducedMotion'
import { useMutes } from '../store/useMutes'
import { hidesThing, type Muted } from '../lib/muteList'
import { isGuideKey, subjectOfHidden } from '../lib/commentSubjects'
import { KeyInfo, type KeyInfoSource } from './KeyItemInfo'
import { useBlueprints } from '../store/useBlueprints'
import { batchBlueprintUnlocks } from '../store/blueprintUnlock'
import { finderView, readRecord } from '../lib/blueprint/format'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { BlueprintModel } from './blueprint/BlueprintModel'
import { PrizeCorner, useRecordFace } from '../terrain/PrizeIcon'
import { Chamfer, THUMB_PX } from './ui/Chamfer'
import { OrTooFar, titleAt } from './ui/TooFar'
import { ItemIcon } from './ItemIcon'

/** Whether this identity holds a copy of this blueprint record, in BLUEPRINTS. */
export function useHoldsCard(recordId: string | undefined): boolean {
  return useBlueprints((s) => !!recordId && s.cards.some((c) => c.record.id === recordId))
}

/** A card's picture in the chamfered frame: the shape as smoke with its revealed blocks, as a finder sees it, and its prize in its slot, or the question mark. */
export function BlueprintThumb({ record, size = THUMB_PX }: { record: NostrEvent; size?: number }): JSX.Element {
  const read = useMemo(() => { const r = readRecord(record); return r ? { record: r, view: finderView(r) } : null }, [record])
  const face = useRecordFace(record, read?.record ?? null)
  return (
    <Chamfer className="itemthumb bp-place__thumb" size={size}>
      {read ? <BlueprintModel view={read.view} size={size} /> : <ItemIcon type="blueprint" size={36} />}
      <PrizeCorner face={face} size={size} />
    </Chamfer>
  )
}

/**
 * What a blueprint row says it is, before who made it: "BLUEPRINT · by you"
 * (arkinox, 2026-12-04: "this should show that these are blueprints but it
 * doesnst say anything about it"). The drafting compass the BLUEPRINT tool
 * wears, and the word.
 */
export function BlueprintKind(): JSX.Element {
  return <span className="bp-kind"><DraftingCompass size={11} strokeWidth={2.25} aria-hidden="true" />BLUEPRINT</span>
}

/**
 * The drafting grid under a blueprint's row: cyanotype blue with a fine and a
 * strong grid and a ruler's ticks along its top, strongest under the picture
 * and fading out toward the buttons so the words stay easy to read (arkinox,
 * 2026-12-04: "maybe their background row in the modal is the blueprint grid
 * too witha slight fade out on one end"). Behind everything in the row, out
 * of its layout, so the row is laid out exactly as any other.
 */
export function BlueprintGrid(): JSX.Element {
  return <span className="bp-row__grid chamfer-clip" aria-hidden="true" />
}

/**
 * A card's words: its title, BLUEPRINT, who made it, and who left it here when that is someone else (DECK-0010 §7.2).
 * `from`, beside a TAKE A COPY: why that does not answer from where you are stands in place of who, until it is held.
 */
export function BlueprintLine({ title, maker, placer, from }: { title?: string; maker: string; placer?: string | null; from?: TakenFrom & { record: string } }): JSX.Element {
  const at = useReach(from?.id ?? '', from?.place ?? null)
  const held = useHoldsCard(from?.record)
  const by = useWho(maker)
  const left = useWho(placer ?? '')
  const who = <><BlueprintKind />{' · '}by {by}{placer && placer !== maker && <> · left here by {left}</>}</>
  return (
    <span className="item__line">
      {title && <span className="item__name" title={title}>{title}</span>}
      <span className="item__meta">{from && !held ? <OrTooFar at={at} why={(words) => <><BlueprintKind />{' · '}{words}</>}>{who}</OrTooFar> : who}</span>
    </span>
  )
}

/**
 * TAKE A COPY on a card: its record into BLUEPRINTS, with who left it here
 * (DECK-0010 §7.4). Nothing leaves the world; IN BLUEPRINTS once held.
 */
export function TakeCopy({ record, placer, from }: { record: NostrEvent; placer?: string | null; from: TakenFrom }): JSX.Element {
  const held = useHoldsCard(record.id)
  const at = useReach(from.id, from.place)
  const take = (): void => { useBlueprints.getState().addFound(record, placer ?? undefined, from) }
  return (
    <button className={`chest__act chest__act--take bp-place__take${held ? ' is-on' : ''}`} onClick={take} disabled={held || at !== 'here'} title={held ? 'It is in your BLUEPRINTS' : titleAt(at, 'Copy it into your BLUEPRINTS')}>
      {held ? 'IN BLUEPRINTS' : 'TAKE A COPY'}
    </button>
  )
}

/** Who left a card in a chest: the card's own signer when its signature checked out, else the chest's place's author. */
/** Who left a card found in a chest: the chest's signer (DECK-0010 §7.2), falling back to the card's own signer. */
function cardPlacer(entry: ChestEntry, place: HeldPlace | null): string | undefined {
  return place?.author ?? (entry.verified ? entry.event.pubkey : undefined)
}

/** A chest's contents taken: cards into BLUEPRINTS, everything else into ITEMS (useInventory take). */
export function takeContents(entries: ChestEntry[], from: HeldFrom, place: HeldPlace | null): void {
  const rest: ChestEntry[] = []
  // Cards taken together are one NEW BLUEPRINT notice (store/blueprintUnlock.ts).
  const endBatch = batchBlueprintUnlocks()
  try {
    for (const e of entries) {
      if (e.body.type === 'blueprint') { if (e.body.blueprint) useBlueprints.getState().addFound(e.body.blueprint.record, cardPlacer(e, place), { id: from.chestId, place }) }
      else rest.push(e)
    }
  } finally { endBatch() }
  if (rest.length > 0) useInventory.getState().take(rest, from, place)
}

/** The mark on an item that carries no signature: its author is a claim, never a fact (spec §7.6). */
export function Unsigned(): JSX.Element {
  return <span className="item__meta" title="This item carries no signature, so its author is a claim">UNSIGNED</span>
}

/** "you", or the hider's name. */
export function useWho(pubkey: string): string {
  const me = useCyberspace((s) => s.identity.pubkey)
  const profile = useProfile(pubkey || null)
  if (isGuideAuthor(pubkey)) return 'the tutorial'
  return nameLabel(pubkey, me, profile?.name)
}

/**
 * A keypair item where it was found: its name, who forged it, and TAKE, or
 * IN YOUR ITEMS once it is held. `id` is the find's event id; without one,
 * or for a thing that is neither among this device's finds nor one of your
 * own (deleted from ITEMS, it is yours to take again), there is nothing to
 * take. TAKE closes the list and the item fades out where it stands.
 */
export function KeyLine({ id, name, author, actionsIn }: { id?: string; name: string; author: string; actionsIn?: HTMLElement | null }): JSX.Element {
  const who = useWho(author)
  // Held by its own id, by the lineage a version its hider moved shares
  // with the one held, or by its keypair, as another instance of a key held
  // (lib/inventory.ts holdsItem): never TAKE twice.
  const inner = useShards((s) => (id ? s.discovered[id]?.inner ?? s.mine.find((d) => d.eventId === id)?.inner : undefined))
  const held = useInventory((s) => (id ? holdsItem(s.items, id, itemLineage(inner), inner?.pubkey, undefined, inner ? keyItemOf(inner)?.itemPubkey : null) : false))
  const found = useShards((s) => (id ? !!s.discovered[id] || s.mine.some((d) => d.eventId === id && !!d.key && !!d.inner) : false))
  const at = useReach(id ?? '', null)
  const offerTake = !!id && found && !held
  return (
    <span className="keyline">
      <span className="item__line">
        <span className="item__name" title={name}>{name}</span>
        <span className="item__meta">{offerTake ? <OrTooFar at={at}>forged by {who}</OrTooFar> : <>forged by {who}</>}{held && <> · <span className="item__held" title="It is in your ITEMS">IN YOUR ITEMS</span></>}</span>
      </span>
      {/* In a DISCOVERED NEARBY row, TAKE is drawn beside VIEW (actionsIn), not beside the name. */}
      {id && offerTake && (() => {
        const take = <button className="chest__act chest__act--take" onClick={() => takeAndVanish(id, prefersReducedMotion())} disabled={at !== 'here'} title={titleAt(at, 'Put it in your ITEMS')}>TAKE</button>
        return actionsIn !== undefined ? actionsIn && createPortal(take, actionsIn) : take
      })()}
    </span>
  )
}

/**
 * Whether this identity has a chest open here, by its id, under the lock it
 * has now (the chest as found or deployed): its contents are listed under it.
 */
export function useChestOpen(): (chestId: string | undefined) => boolean {
  const me = useCyberspace((s) => s.identity.pubkey)
  const opened = useOpenedChests((s) => s.opened)
  const discovered = useShards((s) => s.discovered)
  const mine = useShards((s) => s.mine)
  return useCallback((chestId: string | undefined) => {
    if (!chestId) return false
    const lock = (discovered[chestId] ?? mine.find((d) => d.eventId === chestId))?.chest?.lockPubkey
    return !!lock && !!openedContents(opened, me, chestId, lock)
  }, [me, opened, discovered, mine])
}

/**
 * A list with each thing once: a thing that came out of a chest that is in
 * the same list and open there is left to that chest's rows, where it has
 * its TAKE (review of #519: it was listed twice, and held two ways).
 */
export function listedOnce<T extends { type: string; chestId?: string }>(items: T[], idOf: (t: T) => string, open: (chestId: string) => boolean): T[] {
  const chests = new Set(items.filter((i) => i.type === 'chest').map(idOf))
  return items.filter((i) => !(i.chestId && chests.has(i.chestId) && open(i.chestId)))
}

/**
 * OPEN: decrypt a chest where it stands and read what is inside. With a
 * place, its contents are found in place too, as a scan's finds are. Holds
 * nothing: what is inside waits for TAKE (arkinox, 2026-10-26). Null when
 * the identity changed while the signer decrypted: what one identity's
 * signer opened is never filed or found under another (re-review of #519),
 * and null when you are not where it is (store/onSite.ts), unless this
 * identity opened it by hand before: that one stays open, read from anywhere.
 */
export async function openChestHere(c: { id: string; chest: ChestItem; author: string; place: HeldPlace | null; sealer: string | undefined; door?: boolean }, opener: Exclude<Opener, null>): Promise<ChestEntry[] | null> {
  const me = useCyberspace.getState().identity.pubkey
  if (!openedByHand(me, c.id, c.chest.lockPubkey) && !onSite(c.id, c.place)) return null
  const raw = opener.by === 'key' ? openWithSecret(c.chest, opener.key.secretHex) : await openWithSigner(c.chest, useCyberspace.getState().decryptSealed)
  if (useCyberspace.getState().identity.pubkey !== me) return null
  const contents = readContents(raw, c.sealer)
  if (c.place) {
    // The room behind the door is drawn where the door stands.
    // Its contents are in the bag the place names, by that bag's author when the place says it, even out of a chest inside a chest (lib/commentSubjects).
    const door = { eventId: c.id, bagId: c.place.bagId, lookupId: c.place.lookupId, author: c.place.author ?? c.author, at: positionOf(c.place), plane: c.place.plane, height: c.place.height }
    const revealed = revealedIn(door, contents)
    useShards.getState().addDiscovered(revealed)
    // Behind a door, what is there appears as a scan's finds do, each settling
    // out of static where it stands (arkinox, 2026-10-30, door A). A chest's
    // contents float out of it instead (scene/ChestLoot).
    if (c.door) useCeremony.getState().mark(revealed)
  }
  // Opened by hand: it stays opened, and a reload opens it again (store/useOpenedChests).
  rememberOpened(me, c.id, c.chest.lockPubkey, contents)
  return contents
}

/** What is being read again, by openedKey, so two cards of one chest ask its signer once. */
const readingAgain = new Map<string, Promise<ChestEntry[] | null>>()

/**
 * A chest this identity opened by hand before, under the lock it has now,
 * whose contents this session has not read (a signer's chest after a reload:
 * the scan asks no signer), read again as OPEN read it. No ceremony: it is
 * open already, and drawn so.
 */
export function readAgain(c: Parameters<typeof openChestHere>[0], opener: Exclude<Opener, null>): Promise<ChestEntry[] | null> {
  const me = useCyberspace.getState().identity.pubkey
  const k = openedKey(me, c.id)
  const running = readingAgain.get(k)
  if (running) return running
  // Refused, a signer saying no: remembered for the session, so the card does not ask again until OPEN.
  const reading = openChestHere({ ...c, door: false }, opener)
    .catch((err: unknown) => { refuseRead(me, c.id, c.chest.lockPubkey); throw err })
    .finally(() => readingAgain.delete(k))
  readingAgain.set(k, reading)
  return reading
}

/** The row label of a content: a coin's amount, else the item's label. */
export function entryLabel(entry: ChestEntry): { label: string; coin: boolean } {
  if (entry.body.type === 'message') {
    const { raw, token } = readCashuToken(entry.body.text)
    if (raw) return { label: token ? `${cashuLabel(token)} (cashu)` : 'cashu token', coin: true }
  }
  return { label: hiddenLabel(entry.body, 48), coin: false }
}

/**
 * A chest: its name, what opens it, OPEN when you hold it, and its contents
 * once open. `id` is the chest's event id, `author` its hider (a claim unless
 * `verified`), `place` where it was found (null for a chest held in ITEMS
 * with no place of its own). `sealer` is the chest event's own pubkey when
 * its author is a fact, which vouches for the rumors inside (lib/chests.ts
 * readContents); without it, the chest is looked up among this device's
 * finds and deployments by `id`, and rumors read as claims if it is not
 * there. Never the bag's author: a chest inside a chest may be another's.
 * `actionsIn`, a door row of DISCOVERED NEARBY: OPEN or CLOSE is drawn there,
 * beside VIEW, nothing until it is mounted (arkinox, 2026-11-12: "For doors, we
 * should have an OPEN / CLOSE button here as well"), and a door with nothing
 * held to open it shows OPEN disabled, what it requires as its title. A
 * chest row of DISCOVERED NEARBY draws its OPEN there too, beside VIEW and
 * the same size (tutorial feedback 2026-11-12, item 2).
 * `actsBelow`, the chest's card: OPEN or CLOSE across the card's width,
 * under what opens it (tutorial feedback 2026-11-12, item 3).
 */
export function ChestBlock({ id, chest, author, verified, place, sealer: given, named = true, inChest = false, actionsIn, contentsIn, actsBelow = false }: { id: string; chest: ChestItem; author: string; verified: boolean; place: HeldPlace | null; sealer?: string; named?: boolean; inChest?: boolean; actionsIn?: HTMLElement | null; contentsIn?: HTMLElement | null; actsBelow?: boolean }): JSX.Element {
  const items = useInventory((s) => s.items)
  const me = useCyberspace((s) => s.identity.pubkey)
  const keys = useMemo(() => openingKeys(items), [items])
  // A region or room key you carry opens it too (DECK-0004 §3.8): one lookup, on this device.
  const keyring = useKeyringLookup()
  // A melody this identity made or played open is on that keyring too (store/melodyKept.ts).
  const melodies = useMelodyKept((s) => s.version)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const opener = useMemo(() => openerFor(chest, keys, me, keyring), [chest, keys, me, keyring, melodies])
  const found = useShards((s) => s.discovered[id])
  const ownInner = useShards((s) => s.mine.find((d) => d.eventId === id)?.inner)
  const sealer = chestSealer(given, found, ownInner)
  const opened = useOpenedChests((s) => s.opened)
  const entries = openedContents(opened, me, id, chest.lockPubkey)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const who = useWho(author)
  const from: HeldFrom = { chestId: id, chestName: chest.name }
  // What is taken out of it keeps who OPEN names as its contents' author
  // (openChestHere: the bag's author), so a key item taken from it
  // opens the same comment thread in ITEMS as here (lib/commentSubjects).
  // The bag's author when the place says it (a chest inside a chest is still in that bag; its own signer may be a claim), else this chest's hider.
  const contentPlace = useMemo(() => (place ? { ...place, author: place.author ?? author } : null), [place, author])
  // What the mute list hides is neither listed nor held (store/useMutes); never in a chest of yours.
  const muted = useMutes((s) => s.muted)
  const shownOf = (list: ChestEntry[], m: Muted): ChestEntry[] => list.filter((e) => !hidesThing(m, { authors: [author, e.event.pubkey], ids: [e.id] }, me))
  const shown = entries ? shownOf(entries, muted) : null
  // A door locks a room where it stands (DECK-0004 §3.7): OPEN reads its
  // secret and opens the room. One found inside a chest never opens its room
  // (§3.7.1: a chest's contents are taken, not placed), whichever list or card it is opened from.
  const door = isDoor((found?.inner ?? ownInner)?.tags) && !inChest && !found?.chestId && !!place
  // Opened by hand before, under this lock: never OPEN again. What is inside
  // is read again once, as OPEN read it (readAgain); OPEN comes back only if
  // that fails, a signer refusing, and the refusal holds for the session
  // until OPEN is tapped (store/useOpenedChests readRefused).
  const handOpened = openedByHand(me, id, chest.lockPubkey)
  // It opens to a melody: until it was opened by hand, OPEN brings the notes up and the melody opens it, your own
  // too. Opened before, it asks again when nothing here opens it: its key was not kept (hud/melody/MelodyBar.tsx).
  // Anything else you hold or are that opens it comes first: a melody tag left beside another lock asks for nothing.
  // Only where it stands: one inside a chest, or taken, has no place for its key to be made with.
  const mineOwn = (found?.inner ?? ownInner)?.pubkey === me
  const byItsTune = opener === null || (!handOpened && opener.by === 'key' && isMelodyKey(opener.key))
  const asksMelody = !!chest.melody && byItsTune && !entries && !inChest && (!!found || !!ownInner) && !found?.chestId
  // It is played on a Voidsiren of your own (store/voidsirenRule.ts).
  const playable = useMelodyPlayable(), lacksIt = asksMelody && !playable
  const melody = mineOwn && chest.melody ? keptMelody(me, chest.lockPubkey) : null
  // Yours, made on another device: its notes come from there once, while this is on screen.
  const wanted = mineOwn && !!chest.melody && !!place && !melody?.notes
  useEffect(() => { if (wanted) void recoverMelodies(me) }, [wanted, me])
  const playback = usePlayback()
  useTines(!!melody?.notes)
  // Open only because another door of its room was, and its own key is here now (§3.7.5).
  const owed = door && handOpened && ownOpenOwed(me, id, chest, opener)
  // The door secrets and closes are read from the hidden store, which may still be loading: drawn again when it is.
  useSyncExternalStore(onHiddenChange, hiddenVersion, hiddenVersion)
  // CLOSE (arkinox, 2026-11-01): a door open here, its secret kept, so OPEN can open it again with no key.
  // One open only because another door of its room was ("owed") closes too, and closes the whole room.
  const secretKept = door && !!doorSecret(me, id)
  const canClose = secretKept && handOpened
  // Closed with CLOSE: OPEN with no key, from the kept secret, and nothing else opens it.
  // While the store is still loading, OPEN waits for it rather than guessing.
  const closedRec = door && closedByMe(me, id, chest.lockPubkey)
  const closedHere = closedRec && (secretKept || storageMode() === 'pending')
  const readKey = `${openedKey(me, id)}:${chest.lockPubkey}`
  const tried = useRef<string | null>(null)
  const [, setRefusals] = useState(0)
  // Not a door: it holds no list to read again, and its room opens again from the kept secret (store/rooms reopenRoom).
  const rereading = !door && handOpened && !entries && !!opener && !readRefused(me, id, chest.lockPubkey)
  useEffect(() => {
    if (!rereading || !opener || tried.current === readKey) return
    tried.current = readKey
    readAgain({ id, chest, author, place, sealer }, opener)
      .then((contents) => { if (contents && contents.length === 0) setStatus('Opened: nothing inside this client can read.') })
      .catch((err: unknown) => { setRefusals((n) => n + 1); setStatus(err instanceof Error ? err.message : String(err)) })
    // Once per chest, lock and identity: the props it reads are those of that chest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rereading, readKey])

  const openDoor = async (first: boolean, opener: Exclude<Opener, null>): Promise<void> => {
    const secret = opener.by === 'key' ? doorSecretWithKey(chest, opener.key.secretHex) : await doorSecretWithSigner(chest, useCyberspace.getState().decryptSealed)
    if (useCyberspace.getState().identity.pubkey !== me) return
    if (!secret) { setStatus('This door holds nothing this client can read.'); return }
    const at = doorAsFound(id)
    if (!at) { setStatus('This door is no longer here.'); return }
    // Open at once, before any relay is asked (his ruling: "OPEN closes the
    // modal", WALK passes at once): remembered, the card yielding, the slab going.
    if (!openDoorNow(at, secret)) return
    celebrateOpen({ me, chestId: id, kind: 'door', first, calm: prefersReducedMotion() })
    // Its room's outline breathes once, so you see where the room is (owner, 2026-12-02).
    breatheDoorRoom(at)
    // Then the room: what is behind it settles out of static where it stands
    // (door A), the first time only.
    await enterTheRoom(at, secret, first ? (items) => useCeremony.getState().mark(items) : undefined)
  }

  /**
   * The room behind a door just opened, fetched as it is now. The card has gone by
   * now, so what went wrong is said where it can be seen (§3.7.3: not found is not
   * the same as empty).
   */
  const enterTheRoom = async (at: Hidden, secret: string, mark?: (items: Hidden[]) => void): Promise<void> => {
    let unreadable = false
    // No room for it here (lib/placeRoom.ts): the list of what is here says so (NearbyLootModal), and it is not missing.
    let leftOut = false
    const opened = await fillRoom(at, secret, mark).catch((err: unknown) => { unreadable = err instanceof BagUnreadable; leftOut = err instanceof BagLeftOut; return undefined })
    if (opened === null || leftOut) return
    // The relays have the room, but its bag does not open with its key: not missing, so not "may only be missing".
    if (unreadable) { useToast.getState().show({ label: 'THE ROOM WILL NOT OPEN', meta: `${chest.name} is open. The room behind it is unreadable.`, mark: 'build' }); return }
    // The preview's test door has nothing behind it (store/melodyStart.ts).
    if (!opened?.found && !isTestTune(melody?.notes)) useToast.getState().show({ label: 'THE ROOM COULD NOT BE RETRIEVED', meta: `${chest.name} is open, but what is behind it did not come back from your relays. It may only be missing from them.`, mark: 'build' })
  }

  // OPEN on a door closed with CLOSE: no key (its secret is kept), at once, and the short reveal.
  const reopenDoor = async (): Promise<void> => {
    const at = doorAsFound(id)
    if (!at) { setStatus('This door is no longer here.'); return }
    const secret = reopenClosedDoor(at)
    if (!secret) return
    celebrateReopen({ me, chestId: id })
    breatheDoorRoom(at)
    await enterTheRoom(at, secret)
  }

  // CLOSE: here only, nothing published. The door shuts and its room dissolves, sub doors with it.
  // Kept before the world redraws it; a close not kept says so (store/closedDoors).
  const shut = async (): Promise<void> => {
    if (busy) return
    const at = doorAsFound(id)
    if (!at) { setStatus('This door is no longer here.'); return }
    // Inside the tap, so a phone lets the close's tick out (lib/audioContext).
    resumeAudio()
    setStatus(null)
    setBusy(true)
    try {
      await closeDoor(at)
      celebrateClose({ me, chestId: id })
    } finally { setBusy(false) }
  }

  const open = async (): Promise<void> => {
    if (busy) return
    if (closedRec) {
      // Closed with CLOSE: the kept secret opens it, once the store has been read. Only a
      // secret truly gone falls back to a first OPEN, with what opens it.
      setBusy(true)
      setStatus(null)
      let reopened = false
      try {
        await hiddenDecided()
        if (doorSecret(me, id)) { await reopenDoor(); reopened = true }
      } finally { setBusy(false) }
      if (reopened) return
    }
    // Inside the tap, so a phone lets the ceremony's sound out (lib/audioContext), and the notes'.
    resumeAudio()
    if (lacksIt) return
    if (asksMelody && chest.melody) { playMelody(chest.melody); return }
    if (opener) await openWith(opener)
  }

  // OPEN on a lock that asks for a melody: the card steps aside for the music bar (hud/melody/MelodyBar.tsx), and what
  // is played there opens it as any key would. Nothing played is sent.
  const playMelody = (ask: NonNullable<ChestItem['melody']>): void => {
    if (!onSite(id, place)) return
    const back = useShards.getState().selectedSecret
    yieldToWorld()
    useMelody.getState().play({
      id, name: chest.name, ask, mine: mineOwn,
      // The region's key, never a room's (DECK-0004 §3.8.7): the bag's own, unless it stands behind a door.
      locationKey: async () => {
        const s = useShards.getState()
        const at = s.discovered[id] ?? s.mine.find((d) => d.eventId === id)
        if (!at) throw new Error('It is no longer here.')
        if (!at.room && at.keyHex) return hexToBytes(at.keyHex)
        return (await regionKeyOffThread({ x: BigInt(at.at.x), y: BigInt(at.at.y), z: BigInt(at.at.z) }, at.height, MAX_COMPUTE_HEIGHT)).key
      },
      here: () => onSite(id, place),
      rhythm: (secret) => rhythmWithSecret(chest, secret),
      ...(door ? { keep: async (secret: string) => { const room = doorSecretWithKey(chest, secret); if (!room) throw new Error('It holds no room.'); await commitDoorSecret(me, id, room) } } : {}),
      open: async (key) => { const why = await openWith({ by: 'key', key }); if (why) throw new Error(why) },
      ...(back ? { back: () => useShards.getState().selectSecret(back) } : {}),
    })
  }

  /** Open it with this, or why it did not. */
  const openWith = async (opener: Exclude<Opener, null>): Promise<string | null> => {
    // Once per chest, per identity, per device: a chest opened by hand before plays nothing.
    const first = !openedByHand(me, id, chest.lockPubkey) || owed
    forgetRefusal(me, id, chest.lockPubkey)
    setBusy(true)
    setStatus(null)
    try {
      if (door) { await openDoor(first, opener); return null }
      const look = lookOf({ type: 'chest', event: found?.inner ?? ownInner })
      const contents = await openChestHere({ id, chest, author, place, sealer, door: look?.kind === 'door' && first }, opener)
      if (contents) {
        // The card yields and the chest or door opens where it stands (store/useOpenCeremony).
        if (look?.kind === 'door') celebrateOpen({ me, chestId: id, kind: 'door', first, calm: prefersReducedMotion() })
        else if (look?.kind === 'chest') {
          // The chime sounds as the last loot object lands over the chest.
          // The same loot the world draws over it (scene/ChestLooks), so the chime lands with the last of it.
          const loot = place ? chestLoot({ look: 'chest', entries: shownOf(contents, useMutes.getState().muted), held: (e) => holdsEntry(useInventory.getState().items, e), itemsReady: true }) : []
          celebrateOpen({ me, chestId: id, kind: 'chest', first, calm: prefersReducedMotion(), landMs: loot.length > 0 ? landedAt(loot.length) : undefined })
        }
      }
      if (contents && contents.length === 0) setStatus('Opened: nothing inside this client can read.')
      return null
    } catch (err) {
      // Refused again: OPEN stays, and the card does not ask by itself.
      refuseRead(me, id, chest.lockPubkey)
      // A signer's raw error on a big chest names a payload length; say what it means instead.
      const why = opener.by === 'self' && usesExtendedLength(chest.payload) ? BIG_CHEST_SIGNER_WORDS : err instanceof Error ? err.message : String(err)
      setStatus(why)
      return why
    } finally {
      setBusy(false)
    }
  }

  const carried = opener?.by === 'key' ? opener.key.carried : undefined
  const opensWith = asksMelody || (opener?.by === 'key' && isMelodyKey(opener.key)) ? 'its melody' : opener === null ? null : opener.by === 'self' ? 'your identity' : carried ? 'a key you carry' : items[opener.key.id]?.name ?? 'an item you hold'
  // Neither open here nor closed with CLOSE: what it needs still stands in the way.
  const locked = !closedHere && !(entries || rereading || canClose)
  const offerOpen = closedHere || ((opener || asksMelody) && (!entries || owed) && (!canClose || owed))
  // Opened before and only to be read again: from anywhere. Any other OPEN answers where the chest is.
  const reached = useReach(id, place)
  const at: Reach = handOpened && !owed && !asksMelody ? 'here' : reached
  const notOpen = closedHere || locked
  // Open, with something in it still to take: that answers where the chest is, and the line above the list says so for all of it.
  useBlueprints((s) => s.cards)
  const takes = !!shown && takeableOf(shown, items).length > 0
  const acts = (
    <>
      {canClose && (
        <button className="chest__act" onClick={() => void shut()} disabled={busy} title="Close it here. Nothing is sent.">CLOSE</button>
      )}
      {offerOpen && (
        <button className="chest__act" onClick={() => void open()} disabled={busy || rereading || at !== 'here' || (lacksIt && !closedHere)} title={titleAt(at, closedHere ? 'Open it again here. Its secret is kept on this device.' : lacksIt ? `Requires ${VOIDSIREN_NAME}` : asksMelody ? 'Play its melody' : `Decrypt it here with ${opensWith}`)}>{busy || rereading ? 'OPENING' : 'OPEN'}</button>
      )}
      {actionsIn !== undefined && door && !opener && !asksMelody && !handOpened && !closedHere && (
        <button className="chest__act" disabled title={`Requires ${requiresLabel(chest)}`}>OPEN</button>
      )}
    </>
  )
  const line = (words: string): JSX.Element => <>{words} · hidden by {who}{!verified && <> · <Unsigned /></>}</>
  const says = closedHere ? 'CLOSED' : !locked ? 'OPEN' : `REQUIRES: ${lacksIt ? VOIDSIREN_NAME : requiresLabel(chest)}`
  return (
    <div className="chest">
      <div className="chest__head">
        <span className="item__line">
          {/* The card names it above its look (SecretModal); every list names it here. */}
          {named && <span className="item__name" title={chest.name}>{chest.name}</span>}
          <span className="item__meta" title={opensWith ? `Opens with ${opensWith}` : 'The hider’s label of what opens it'}>
            {/* What opens it is in hand and only the distance is in the way: the line says that instead. */}
            {(offerOpen && notOpen) || takes ? <OrTooFar at={takes ? reached : at} why={line}>{line(says)}</OrTooFar> : line(says)}
          </span>
        </span>
        {actionsIn !== undefined ? actionsIn && createPortal(acts, actionsIn) : !actsBelow && acts}
      </div>
      {/* Locked: the listed key item its lock is sealed to, if anyone listed it (KeyListingRow OpensWith).
          Across a DISCOVERED NEARBY or OTHER LOOT row's whole width (contentsIn), where an open one lists its contents. */}
      {locked && (contentsIn !== undefined
        ? contentsIn && createPortal(<OpensWith lock={chest.lockPubkey} opens={!!opener} />, contentsIn)
        : <OpensWith lock={chest.lockPubkey} opens={!!opener} size={inChest || !actsBelow ? CHEST_INLINE_PX : undefined} />)}
      {offerOpen && !closedHere && carried && <span className="chest__fits">A key you carry fits: {carriedLabel(carried, useCyberspace.getState().position)}</span>}
      {status && <span className="chest__status" role="status">{status}</span>}
      {actsBelow && (offerOpen || canClose || melody?.notes) && (
        <div className="chest__below">
          {acts}
          {melody?.notes && <button className="chest__act" onClick={() => { resumeAudio(); playback.start(melody.notes!, playbackTimes(melody.notes!.length, melody.gaps ?? (opener?.by === 'key' && isMelodyKey(opener.key) ? rhythmWithSecret(chest, opener.key.secretHex) : null)), playTine) }} title="Your own melody, for you only">HEAR IT</button>}
        </div>
      )}
      {/* A DISCOVERED NEARBY row draws what is inside across its whole width, under its words and VIEW (contentsIn). */}
      {/* Inline in a narrow column (a bag's list, a chest inside a chest) its rows' pictures are smaller, so the names keep their room. */}
      {shown && shown.length > 0 && (contentsIn !== undefined
        ? contentsIn && createPortal(<ChestContents entries={shown} from={from} place={contentPlace} />, contentsIn)
        : <ChestContents entries={shown} from={from} place={contentPlace} size={inChest || !actsBelow ? CHEST_INLINE_PX : undefined} />)}
    </div>
  )
}

/** What TAKE ALL takes: every content here not in ITEMS now (lib/inventory.ts holdsEntry). */
export function takeableOf(entries: ChestEntry[], items: Record<string, HeldItem>): ChestEntry[] {
  return entries.filter((e) => !holdsEntry(items, e))
}

/**
 * An opened chest's contents not yet held: a row each with TAKE, and TAKE
 * ALL under the last. What is held is not listed (arkinox, 2026-10-30: "if
 * an item is in your inventory and in the chest, hide it on the chest so it
 * feels like you took it"), so a row leaves the list as it is taken, and its
 * loot leaves the chest in the world (scene/ChestLoot). Checked against ITEMS
 * as it is now (arkinox, 2026-11-09: "anything missing should appear
 * again"): a row deleted from ITEMS, or cleared off TAKEN, comes back with
 * TAKE, after a reload too. With everything held, the list says so.
 */
/** A chest's contents' pictures where they share a narrow column with other things: a bag's list (LootDetail), a chest inside a chest. */
export const CHEST_INLINE_PX = 48

export function ChestContents({ entries, from, place, size }: { entries: ChestEntry[]; from: HeldFrom; place: HeldPlace | null; size?: number }): JSX.Element {
  const items = useInventory((s) => s.items)
  // A card taken is held in BLUEPRINTS: the list follows that store too.
  const cards = useBlueprints((s) => s.cards)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const takeable = useMemo(() => takeableOf(entries, items), [entries, items, cards])
  const at = useReach(from.chestId, place)
  if (takeable.length === 0) return <span className="chest__status" role="status">Everything here is in your ITEMS</span>
  return (
    <ul className="chest__contents">
      {takeable.map((e) => <ContentRow key={e.id} entry={e} from={from} place={place} size={size} at={at} />)}
      <li className="chest__all">
        <button className="chest__act chest__act--take" onClick={() => takeContents(takeable, from, place)} disabled={at !== 'here'} title={titleAt(at, 'Copy everything here into your ITEMS, and any blueprints into your BLUEPRINTS')}>TAKE ALL</button>
      </li>
    </ul>
  )
}

// A blueprint card (DECK-0010 §7) is taken with TAKE A COPY, into BLUEPRINTS and never into ITEMS: its
// creator's record, with who left it here (the chest's or bag's signer) when that is someone else. Taking
// removes nothing, so the row says IN BLUEPRINTS after and the card stays for the next finder.
/**
 * One thing inside an opened chest, with TAKE: laid out as a row of ITEMS
 * (owner, 2026-11-15), the chamfered picture at the Shard Feed's size, the
 * name on one line, UNSIGNED as a chip, TAKE under the words on the right.
 */
function ContentRow({ entry, from, place, size, at }: { entry: ChestEntry; from: HeldFrom; place: HeldPlace | null; size?: number; at: Reach }): JSX.Element {
  // One shard per model (arkinox, 2026-10-11): a model already held, under any name, reads TAKEN too.
  const held = useInventory((s) => holdsEntry(s.items, entry))
  const { label, coin } = entryLabel(entry)
  const type = entry.body.type
  const take = (): void => { useInventory.getState().take([entry], from, place) }
  // A key item's INFO: its thread as its card names it once OPEN revealed it here (lib/commentSubjects), and who hid it.
  const found = useShards((s) => (type === 'key' ? s.discovered[entry.id] : undefined))
  const info = useMemo((): KeyInfoSource | null => {
    const key = entry.body.key
    if (type !== 'key' || !key) return null
    const hider = found?.author ?? place?.author ?? null
    return { id: entry.id, event: entry.event, key, forger: entry.event.pubkey, verified: entry.verified, hider, guide: !!place?.guide || isGuideKey(hider), subject: found ? subjectOfHidden(found) : null, ...(place?.keyHex ? { keyHex: place.keyHex } : {}) }
  }, [type, entry, found, place])
  const card = type === 'blueprint' ? entry.body.blueprint : undefined
  if (card) {
    return (
      <li className="chest__row chest__row--thumb bp-row" style={size ? ({ '--chamfer-size': `${size}px` } as CSSProperties) : undefined}>
        <BlueprintThumb record={card.record} size={size} />
        <span className="held__line"><BlueprintLine title={card.title} maker={card.record.pubkey} placer={cardPlacer(entry, place)} /></span>
        <span className="chest__row-acts"><TakeCopy record={card.record} placer={cardPlacer(entry, place)} from={{ id: from.chestId, place }} /></span>
        <BlueprintGrid />
      </li>
    )
  }
  return (
    <li className="chest__row chest__row--thumb" style={size ? ({ '--chamfer-size': `${size}px` } as CSSProperties) : undefined}>
      <ItemThumb type={type} coin={coin} shard={type === 'shard' ? entry.body.shard : undefined} image={entry.body.key?.image} model={wearOf(entry.body.key, entry.verified ? entry.event.pubkey : null, place?.keyHex)} size={size} audio={type === 'audio' ? entry.body.audio : undefined} picture />
      {type === 'chest' && entry.body.chest
        ? <ChestBlock id={entry.id} chest={entry.body.chest} author={entry.event.pubkey} verified={entry.verified} place={place} sealer={entry.verified ? entry.event.pubkey : undefined} inChest />
        : (
          <span className="item__line held__line">
            <span className="item__name" title={label}>{label}</span>
            {!entry.verified && <span className="held__chips"><Unsigned /></span>}
          </span>
        )}
      <span className="chest__row-acts">
        {info && <KeyInfo info={info} />}
        <button className={`chest__act chest__act--take ${held ? 'is-on' : ''}`} onClick={take} disabled={held || at !== 'here'} title={held ? 'Already in your ITEMS' : titleAt(at, 'Copy it into your ITEMS')}>{held ? 'TAKEN' : 'TAKE'}</button>
      </span>
    </li>
  )
}
