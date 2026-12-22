/**
 * heldDna.ts - a DNA held in ITEMS (owner, 2026-12-09: "how do i use my moon blossom dna? ... i can only plant new
 * seeds from the pre-approved dna list baked into the app"): a DNA taken out of a chest is a seed's DNA like any SEED
 * lists. Its row EQUIPs as a seed slot and PLACEs into SEED's composer on it (terrain/bagPlace.ts itemEntry), SEED lists
 * it under YOUR DNA (hud/SeedCompose.tsx), and a seed planted of it names its event by id (DECK-0008 §8.2), so its
 * author is credited wherever it grows. A seed slot names a held DNA by that id, a listed DNA by its name
 * (store/hotbarPlace.ts resolveHeld).
 *
 * Only a DNA whose text and caps read (an empty, mixed DNA is not grown yet), not archived, not cleared; the item's
 * event is the signed DNA the chest held.
 *
 * Planted only when a relay holds it (store/plantSeed.ts dnaFor): a finder fetches it there (§8.2). A DNA hidden in a
 * chest is protected (§8.1 `-`), so no relay takes it from anyone but its author; SEED says so, and PLANT stays off.
 */

import { capsFromTags, type Caps } from 'sno-core/seeds'
import type { NostrEvent } from '../events'
import type { HeldItem } from '../inventory'
import { DNA_KIND } from './seedItem'
import { readDnaText } from './plant'
import { SEED_DNAS, seedDnaId } from './seedDnas'
import { TUTORIAL_DNA_ID } from '../../tutorial/dna'

/** A DNA held in ITEMS, ready to plant: its event id, its `dna` name, its text and its own size limit. */
export interface HeldDna {
  id: string
  name: string
  text: string
  caps: Caps
  event: NostrEvent
}

const HEX64 = /^[0-9a-f]{64}$/

/** Whether `id` can name a held DNA (an event id), not a listed DNA's name. */
export function isDnaId(id: string): boolean {
  return HEX64.test(id)
}

/** A held row as a DNA to plant, or null: not a DNA, archived or cleared, mixed, or its text or caps refused. */
export function heldDnaOf(it: Pick<HeldItem, 'type' | 'event' | 'archived' | 'cleared'> | undefined): HeldDna | null {
  if (!it || it.type !== 'dna' || it.archived || it.cleared) return null
  const ev = it.event
  if (!ev || ev.kind !== DNA_KIND || typeof ev.id !== 'string' || !HEX64.test(ev.id) || typeof ev.content !== 'string' || ev.content === '') return null
  const caps = capsFromTags(ev.tags)
  if (!caps) return null
  const read = readDnaText(ev.content)
  return read.ok ? { id: ev.id, name: read.name, text: ev.content, caps, event: ev } : null
}

/** The listed DNAs' published ids, to their names: a held copy of one is the listed one, never listed twice. */
const LISTED = new Map(SEED_DNAS.flatMap((d) => { const id = seedDnaId(d.name); return id ? [[id, d.name] as const] : [] }))

/** The listed DNA (SEED_DNAS) published as event `id`, by name, or null. Every client ships these. */
export function listedDnaName(id: string): string | null {
  return LISTED.get(id) ?? null
}

/**
 * Whether the app knows `id` is published: a listed DNA, or the welcome chest's moon blossom (tutorial/dna.ts, which
 * the owner published and the app ships). No relay is asked about these before they are planted.
 */
export function knownPublicDna(id: string): boolean {
  return LISTED.has(id) || id === TUTORIAL_DNA_ID
}

/** The held DNAs SEED lists under YOUR DNA: one a DNA (by id), none SEED already lists, by name. */
export function heldDnas(items: Readonly<Record<string, Pick<HeldItem, 'type' | 'event' | 'archived' | 'cleared'>>>): HeldDna[] {
  const out = new Map<string, HeldDna>()
  for (const it of Object.values(items)) {
    const d = heldDnaOf(it)
    if (d && !LISTED.has(d.id) && !out.has(d.id)) out.set(d.id, d)
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The held DNA with event id `id`, or null (the row keyed by its id, else any held row carrying that DNA). */
export function heldDnaById(items: Readonly<Record<string, Pick<HeldItem, 'type' | 'event' | 'archived' | 'cleared'>>>, id: string): HeldDna | null {
  if (!isDnaId(id)) return null
  const direct = heldDnaOf(items[id])
  if (direct) return direct
  for (const it of Object.values(items)) { const d = heldDnaOf(it); if (d && d.id === id) return d }
  return null
}
