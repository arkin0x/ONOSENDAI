/**
 * BagCodex.tsx - the BAG's CODEX tab: your field guide to cyberspace (owner, 2026-12-14: "codex sounds amazing"; the
 * living cyberspace page's codex section; rulings of 2026-12-14). What your own chain and your own records prove you
 * have found, filled in as you explore (lib/codex.ts).
 *
 * Five sections, as buttons that act as tabs (hud/ui/ChipTabs.tsx, the bag's one look for a row under its tabs):
 * - GROUND: the nebula tiers you have stood in, blue and red, faint haze to core (#1276), and the rare blocks you
 *   have mined, Glowcore to Genesis shard.
 * - SPRITES: the sprites you WATCH and those you have seen (terrain/BagCodexSprites.tsx; owner, 2026-12-19).
 * - WELLS: the wild gravity wells you WATCH (terrain/BagCodexWells.tsx; owner, 2026-12-26).
 * - STATS: the menu's MINING stats, moved here whole (hud/MiningPanel.tsx MiningStats): the same numbers, the same
 *   store and sync (store/miningStats.ts). Named STATS so it is not a second MINING beside
 *   the bag's MINING tab (owner, 2026-12-16). The section shown is kept in memory only, so no saved state names it.
 * - LANDMARKS: the famous blocks (genesis, the halvings, the Cyber City) and every Bitcoin landfall you arrived at.
 *
 * An entry found: its picture, its name, and when you first found it. Not found: its silhouette alone, the name kept
 * back (hud/CodexArt.tsx). Every tile keeps the same lines whatever it holds, so nothing moves as entries are proven
 * (the chain is read a slice at a time when the tab opens: store/codexFinds.ts).
 *
 * Private by default: nothing here is published. A found entry tapped is picked; PIN in the line over the tiles puts
 * it on your profile, UNPIN takes it off (store/codexPins.ts: one signature, your kind 0, the main relay alone). PIN
 * is offered in LIVE alone, once your pins are read; in LOCAL it stands off, with nothing said.
 *
 * Back from something a row showed in the world (a well's VIEW WELL or ORBIT, a sprite card's VIEW or ROUTE), the CODEX
 * opens as it was: the same section, its list scrolled where it was (terrain/codexBack.ts).
 *
 * LANDFALLS shows the LANDFALLS_SHOWN most recent, newest first, under the count of them all: a long chain may have
 * hundreds, and each is a globe drawn. While the chain is still being read, the tiles shown stay where they are and a
 * new one only joins at the end; they are put in order again once the read is done (heldLandfalls). Tiles are drawn
 * again only when what they show changed (memo).
 */

import { isWellCore, wellCoresOpen } from '../lib/gravityWell/wellCore'
import { isWellItem, wellItemsOpen } from '../lib/gravityWell/wellItem'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChartColumn, Landmark, Layers, Bird, Pin, PinOff } from 'lucide-react'
import {
  CODEX_SECTIONS, FAMOUS_BLOCKS, MADE_ENTRIES, NEBULA_ENTRIES, RARE_ENTRIES, heightWords, landfallEntry, landfallsOf, madeFirstKey, rareFirstKey,
  type Arrival, type ChainFinds, type CodexEntry, type CodexSection,
} from '../lib/codex'
import { totalsOf } from '../lib/miningRecord'
import { materialsOn } from '../lib/materials/released'
import { collectedFor } from '../store/inventorySync'
import { useCyberspace } from '../store/useCyberspace'
import { useCodexFinds, readCodexFinds, showPastFinds, stopCodexFinds } from '../store/codexFinds'
import { readPastRides, stopPastRides } from '../store/codexPast'
import { loadPins, togglePin, useCodexPins } from '../store/codexPins'
import { startCodexPins } from '../store/codexPinsLive'
import { miningRecordFor, nudgeMining, useMiningStats } from '../store/miningStats'
import { ChipTabs, type ChipTab } from '../hud/ui/ChipTabs'
import { CodexArt } from '../hud/CodexArt'
import { MiningStats, dateWords } from '../hud/MiningPanel'
import { useEscape } from '../hooks/useEscape'
import { CodexSprites } from './BagCodexSprites'
import { CodexWells } from './BagCodexWells'
import { CircleLetterG } from '../hud/ui/CircleLetterG'
import type { LucideIcon } from 'lucide-react'
import { wildWellsOn } from '../lib/wildWells/switch'
import { codexList, codexPlaceWaiting, noteCodexSection, scrollCodexBack } from './codexBack'

// The wells' circle-letter-g is drawn as lucide draws its icons (hud/ui/CircleLetterG.tsx), with the same props.
const ICONS: Record<CodexSection, LucideIcon> = { ground: Layers, sprites: Bird, wells: CircleLetterG as unknown as LucideIcon, stats: ChartColumn, landmarks: Landmark }

const SECTION_TABS: ReadonlyArray<ChipTab<CodexSection>> = CODEX_SECTIONS.map((s) => ({ id: s.id, label: s.word, icon: ICONS[s.id] }))
/** With wild wells off on this device (?wildwells=0), no WELLS: the codex is as it was. */
const NO_WELLS_TABS = SECTION_TABS.filter((t) => t.id !== 'wells')

/** The section shown, kept for the page while the bag closes and opens. */
let lastSection: CodexSection = 'ground'

/** For tests: the next CODEX opens on GROUND. */
export function resetCodexSection(): void {
  lastSection = 'ground'
}

/** The most landfalls drawn: the most recent. */
export const LANDFALLS_SHOWN = 24

/** One tile: an entry, whether found and when, its place (a landfall's), whether pinned. */
interface Tile { entry: CodexEntry; first: number | null; found: boolean; coordHex?: string }

export function BagCodex(): JSX.Element {
  // Back from something shown in the world (terrain/codexBack.ts): the section it was on, and its list where it was.
  const [place] = useState(() => codexPlaceWaiting())
  const [chosen, setSection] = useState<CodexSection>(() => {
    if (place) lastSection = place.section
    return lastSection
  })
  const wells = wildWellsOn()
  const section: CodexSection = chosen === 'wells' && !wells ? 'ground' : chosen
  const [picked, setPicked] = useState<string | null>(null)
  const show = (s: CodexSection): void => { lastSection = s; setSection(s); setPicked(null) }
  const me = useCyberspace((s) => s.identity.pubkey)
  const events = useCyberspace((s) => s.events)
  const live = useCyberspace((s) => s.live)
  // What the chain proves, read from where it was left as it grows; the read stops when the CODEX closes.
  useEffect(() => {
    if (me) void readCodexFinds(me, useCyberspace.getState().actions())
    return () => stopCodexFinds()
  }, [me, events])
  // The blocks your earlier chains arrived at, before this one's spawn: from the relay, once (store/codexPast.ts).
  const spawnId = events[0]?.id
  const spawnAt = events[0]?.created_at
  useEffect(() => {
    if (me && spawnId && spawnAt !== undefined) void readPastRides(me, { id: spawnId, createdAt: spawnAt }, () => showPastFinds(me))
    return () => stopPastRides()
  }, [me, spawnId, spawnAt])
  // Your pins, as your profile says (a read, never a signature): again on going LIVE, so PIN comes on there.
  useEffect(() => { startCodexPins(); void loadPins() }, [me, live])
  // The rare blocks' dates are the MINING record's: the other devices' read in (never a write), as STATS does. Only
  // for a key held here: a signer elsewhere (a bunker, Amber, an extension) would be asked to decrypt it, so for one
  // the record is read when STATS is shown, as before.
  useEffect(() => { if (me && useCyberspace.getState().signerKind === 'local') nudgeMining('panel') }, [me])
  useEscape('modal', picked !== null, () => setPicked(null))
  useEffect(() => { noteCodexSection(section) }, [section])
  // Its list where it was, once, as it opens: each section's list hands itself over as it mounts (codexList).
  useLayoutEffect(() => { if (place) scrollCodexBack(place) }, [place])
  return (
    <div className="codex">
      <div className="codex__bar">
        <ChipTabs tabs={wells ? SECTION_TABS : NO_WELLS_TABS} value={section} onChange={show} label="Codex sections" className="codex__sections" tabClass="bagshards__chip codex__section" dataName="section" />
      </div>
      {section === 'stats'
        ? <div className="codex__scroll codex__scroll--stats" ref={codexList}><MiningStats /></div>
        : section === 'sprites'
          ? <CodexSprites />
          : section === 'wells'
            ? <CodexWells />
            : <EntriesSection section={section} picked={picked} onPick={setPicked} />}
    </div>
  )
}

/** GROUND or LANDMARKS: the pin line, then the entries in their groups. */
function EntriesSection({ section, picked, onPick }: { section: Exclude<CodexSection, 'stats' | 'sprites' | 'wells'>; picked: string | null; onPick: (id: string | null) => void }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useCodexFinds((s) => s.owner)
  const finds = useCodexFinds((s) => s.finds)
  const reading = useCodexFinds((s) => s.reading)
  const flips = useMiningStats((s) => s.flips)
  const ours = owner === me
  const held = useRef<Held>({ owner: '', list: [] })
  const groups = useMemo(() => {
    const mine = ours ? finds : null
    const landfalls = heldLandfalls(held.current, me, mine ? landfallsOf(mine) : [], reading)
    held.current = { owner: me, list: landfalls.shown }
    return groupsOf(section, me, mine, landfalls)
  }, [section, me, ours, finds, flips, reading])
  const pick = groups.flatMap((g) => g.tiles).find((t) => t.found && t.entry.id === picked) ?? null
  return (
    <>
      <PinLine pick={pick?.entry ?? null} />
      {/* Its own list per section (key): another section opens at its top, never at the last one's scroll. */}
      <div className="codex__scroll" key={section} ref={codexList}>
        {groups.map((g) => {
          const found = g.total === null ? g.count : g.tiles.filter((t) => t.found).length
          return (
            <section key={g.word} className="codex__group" aria-label={g.word}>
              <h3 className="bagsection codex__head">
                <span className="bagsection__word">{g.word}</span>
                <span className="bagsection__rule" aria-hidden="true" />
                <span className="codex__count">{g.total === null ? heightWords(found) : `${found} / ${g.total}`}</span>
              </h3>
              {g.tiles.length > 0 && (
                <ul className="codex__grid">
                  {g.tiles.map((t) => <CodexTile key={t.entry.id} tile={t} picked={picked === t.entry.id} onPick={onPick} />)}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}

interface Group { word: string; tiles: Tile[]; total: number | null; count: number }

/** The landfalls drawn last time, and whose. */
interface Held { owner: string; list: Arrival[] }

/**
 * The landfalls to draw out of `all` (first visit first): the LANDFALLS_SHOWN most recent, newest first. While the
 * chain is being read (`reading`), those drawn last time keep their places and one newly read only joins at the end,
 * while there is room; the read done, they are put in order.
 */
export function heldLandfalls(held: Held, owner: string, all: readonly Arrival[], reading: boolean): { shown: Arrival[]; count: number } {
  const ordered = all.slice(-LANDFALLS_SHOWN).reverse()
  if (!reading || held.owner !== owner) return { shown: ordered, count: all.length }
  const byHeight = new Map(all.map((a) => [a.height, a]))
  const kept = held.list.map((a) => byHeight.get(a.height)).filter((a): a is Arrival => a !== undefined)
  const have = new Set(kept.map((a) => a.height))
  const joined = [...kept, ...ordered.filter((a) => !have.has(a.height)).reverse()].slice(0, LANDFALLS_SHOWN)
  return { shown: joined, count: all.length }
}

/** A section's groups and their tiles: `finds` null when the chain read is not yours (yet). */
function groupsOf(section: Exclude<CodexSection, 'stats' | 'sprites' | 'wells'>, me: string, finds: ChainFinds | null, landfalls: { shown: Arrival[]; count: number }): Group[] {
  const firsts = finds?.firsts ?? {}
  const groups: Group[] = []
  if (section === 'ground') {
    const rec = miningRecordFor(me)
    const mined = totalsOf(rec).k
    groups.push({ word: 'NEBULAS', total: NEBULA_ENTRIES.length, count: 0, tiles: NEBULA_ENTRIES.map((e) => ({ entry: e, first: firsts[e.id] ?? null, found: firsts[e.id] !== undefined })) })
    groups.push({
      word: 'RARE BLOCKS',
      total: RARE_ENTRIES.length,
      count: 0,
      tiles: RARE_ENTRIES.map((e) => {
        const first = rec.first[rareFirstKey(e.block)] ?? null
        return { entry: e, first, found: (mined[e.block] ?? 0) > 0 || first !== null }
      }),
    })
    if (materialsOn()) {
      const had = collectedFor(me)
      // The Well Cores (lib/gravityWell/wellCore.ts) only where they are open, as their blueprints are.
      // The Wells likewise (lib/gravityWell/wellItem.ts).
      const made = MADE_ENTRIES.filter((e) => (wellCoresOpen() || !isWellCore(e.block)) && (wellItemsOpen() || !isWellItem(e.block)))
      groups.push({
        word: 'MATERIALS',
        total: made.length,
        count: 0,
        tiles: made.map((e) => {
          const first = rec.first[madeFirstKey(e.block)] ?? null
          return { entry: e, first, found: (had[e.block] ?? 0) > 0 || first !== null }
        }),
      })
    }
  } else {
    groups.push({ word: 'FAMOUS BLOCKS', total: FAMOUS_BLOCKS.length, count: 0, tiles: FAMOUS_BLOCKS.map((e) => ({ entry: e, first: firsts[e.id] ?? null, found: firsts[e.id] !== undefined })) })
    groups.push({ word: 'LANDFALLS', total: null, count: landfalls.count, tiles: landfalls.shown.map((a) => ({ entry: landfallEntry(a.height), first: a.first, found: true, coordHex: a.coordHex })) })
  }
  return groups
}

/** A found entry's line under its name: when you first found it ('' when the date was never kept). */
function firstWords(first: number | null): string {
  return first === null ? '' : dateWords(first) ?? ''
}

/** Drawn again only when what it shows changed: a read of the chain hands back new tiles each time it is shown. */
const sameTile = (a: Tile, b: Tile): boolean => a.entry.id === b.entry.id && a.first === b.first && a.found === b.found && a.coordHex === b.coordHex
const CodexTile = memo(CodexTileOf, (a, b) => a.picked === b.picked && a.onPick === b.onPick && sameTile(a.tile, b.tile))

function CodexTileOf({ tile, picked, onPick }: { tile: Tile; picked: boolean; onPick: (id: string | null) => void }): JSX.Element {
  const pinned = useCodexPins((s) => s.pins.includes(tile.entry.id))
  const { entry, found } = tile
  if (!found) {
    return (
      <li className="codex__tile is-dark" aria-label="Not found yet">
        <span className="codex__hit">
          <CodexArt entry={entry} found={false} />
          <span className="codex__name codex__name--dark" aria-hidden />
          <span className="codex__first" />
        </span>
      </li>
    )
  }
  const when = firstWords(tile.first)
  return (
    <li className={`codex__tile${picked ? ' is-picked' : ''}${pinned ? ' is-pinned' : ''}`}>
      <button
        type="button"
        className="codex__hit"
        aria-pressed={picked}
        onClick={(ev) => { ev?.currentTarget?.blur?.(); onPick(picked ? null : entry.id) }}
      >
        <CodexArt entry={entry} found coordHex={tile.coordHex ?? null} pinned={pinned} />
        <span className="codex__name">{entry.name}</span>
        <span className="codex__first">{when}</span>
      </button>
    </li>
  )
}

/**
 * The line over the entries, its height kept whatever it holds: the entry picked, by name, and PIN (UNPIN when it is
 * pinned) at the right; for a moment, why a pin did not go, in the name's place.
 */
function PinLine({ pick }: { pick: CodexEntry | null }): JSX.Element {
  const said = useCodexPins((s) => s.said)
  const busy = useCodexPins((s) => s.busy)
  const loaded = useCodexPins((s) => s.loaded)
  const live = useCyberspace((s) => s.live)
  const pinned = useCodexPins((s) => (pick ? s.pins.includes(pick.id) : false))
  // LIVE alone, once your pins are read; in LOCAL it stands off, with nothing said.
  const ready = pick !== null && busy === null && live && loaded
  const Icon = pinned ? PinOff : Pin
  return (
    <div className={`terrain-sheet__sub bagpick codex__pinline${pick ? ' is-picked' : ''}`} role="status">
      {said
        ? <span className="bagpick__words">{said}</span>
        : <span className="bagpick__name">{pick?.name ?? ''}</span>}
      <span className="bagpick__acts">
        <button
          type="button"
          className="bagpick__btn bagpick__place chamfered codex__pin"
          disabled={!ready}
          onClick={(ev) => { ev?.currentTarget?.blur?.(); if (pick) void togglePin(pick.id) }}
        >
          <Icon size={13} strokeWidth={2.25} aria-hidden />
          {busy !== null && busy === pick?.id ? 'SIGNING' : pinned ? 'UNPIN' : 'PIN'}
        </button>
      </span>
    </div>
  )
}
