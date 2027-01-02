/**
 * share.ts - a built track as a small piece of text, and the tracks kept on this device (owner, 2027-01-01: keep and
 * share his tracks). The text is only the list of pieces: the geometry is always worked out again from it
 * (build.ts layBuild). Nothing here is published: the tracks live in this browser's storage.
 *
 * The text: `{"track":1,"kit":"hornet","name":"MY TRACK","pieces":[["ST-512"],["CV-128-90","b"],["CV-128-90","m"],["FIT","",0,0,137.5]]}`.
 * Each piece is its palette id, then "b" if laid turned round (backward) and "m" if mirrored, and for a glass tube laid
 * rolled round its ring "r" and the degrees ("r90"), then FIT's three numbers (right, up, forward). The start piece is not
 * listed: every track begins with its kit's.
 */

import { FIT, fitOk, type BuildStep, type TrackBuild } from './build'
import { ROLLS, isKit, itemConn, itemKit, paletteItem, type KitId } from './kits'

/** The most pieces a track may have. */
export const MAX_PIECES = 1000
/** The longest name kept. */
export const MAX_NAME = 32

type Row = [string, string?, number?, number?, number?]

/** A track as its text. */
export function exportTrack(b: TrackBuild): string {
  const pieces: Row[] = b.steps.map((st) => {
    const flags = `${st.flip ? 'b' : ''}${st.mirror ? 'm' : ''}${st.roll ? `r${st.roll}` : ''}`
    if (st.id === FIT && st.fit) return [FIT, flags, ...st.fit] as Row
    return flags ? [st.id, flags] : [st.id]
  })
  return JSON.stringify({ track: 1, kit: b.kit, name: b.name, pieces })
}

export type ImportResult = { ok: true; build: TrackBuild } | { ok: false; error: string }

/** A track read back from its text, every piece checked against its kit; a plain reason when it cannot be read. */
export function importTrack(text: string): ImportResult {
  let v: unknown
  try { v = JSON.parse(text) } catch { return { ok: false, error: 'NOT A TRACK' } }
  if (!v || typeof v !== 'object') return { ok: false, error: 'NOT A TRACK' }
  const o = v as { track?: unknown; kit?: unknown; name?: unknown; pieces?: unknown }
  if (o.track !== 1 || !Array.isArray(o.pieces)) return { ok: false, error: 'NOT A TRACK' }
  if (!isKit(o.kit)) return { ok: false, error: 'UNKNOWN KIT' }
  if (o.pieces.length > MAX_PIECES) return { ok: false, error: 'TOO MANY PIECES' }
  const kit = o.kit
  const steps: BuildStep[] = []
  // Whose connector the open end is: a piece of the other kit only past an adapter, nothing past the on-ramp.
  let conn: KitId = kit
  let ended = false
  for (const row of o.pieces) {
    if (ended) return { ok: false, error: 'PAST THE END' }
    if (!Array.isArray(row) || typeof row[0] !== 'string') return { ok: false, error: 'NOT A TRACK' }
    const [id, flags = ''] = row as Row
    const fm = typeof flags === 'string' ? /^(b?)(m?)(?:r(\d{1,3}))?$/.exec(flags) : null
    if (!fm) return { ok: false, error: `BAD PIECE ${id}` }
    const flip = fm[1] === 'b', mirror = fm[2] === 'm', roll = fm[3] ? Number(fm[3]) : 0
    if (roll && !ROLLS.includes(roll)) return { ok: false, error: `BAD PIECE ${id}` }
    if (id === FIT) {
      const fit = row.slice(2, 5) as number[]
      if (fit.length !== 3 || !fit.every((x) => typeof x === 'number') || !fitOk(kit, fit as [number, number, number]) || conn !== kit) return { ok: false, error: 'BAD FIT' }
      steps.push({ id: FIT, fit: fit as [number, number, number] })
      continue
    }
    const item = paletteItem(kit, id)
    if (!item) return { ok: false, error: `UNKNOWN PIECE ${id}` }
    if ((flip && !item.flip) || (mirror && !item.mirror) || (roll && !item.roll)) return { ok: false, error: `BAD PIECE ${id}` }
    const c = itemConn(item, itemKit(kit, id), flip)
    if (c.in !== conn) return { ok: false, error: `BAD JOIN ${id}` }
    conn = c.out
    ended = !!item.end
    steps.push({ id, ...(flip ? { flip } : {}), ...(mirror ? { mirror } : {}), ...(roll ? { roll } : {}) })
  }
  const name = typeof o.name === 'string' ? cleanName(o.name) : ''
  return { ok: true, build: { kit, name: name || 'MY TRACK', steps } }
}

/**
 * The ready-made tracks, always in the menu on this device (owner, 2027-01-01, after riding UNDERTOW: "it's too easy.
 * Maybe we should start building a more challenging track").
 *
 * WRACKLINE (UNDERTOW, 23 pieces, 11,416 g, about 45 s flat out): a BOOST PAD that carries you past your top into a
 * radius 256 corner a PACE STRIP warns of; an S-CHANNEL straight into the HAIRPIN; THE SLOT, one craft wide; the CROOKED
 * LEAP, whose landing bends away as you come down; the HALF-PIPE; a second PACE STRIP and corner; the PIPE, then THE
 * FALLAWAY and a climb back; the long run home, two sweepers and a jink onto the line. The lap is won in the braking.
 */
export const READY_MADE: ReadonlyArray<{ name: string; text: string }> = [
  {
    name: 'WRACKLINE',
    text: '{"track":1,"kit":"hover","name":"WRACKLINE","pieces":[["HV-ST-256"],["HV-BOOST"],["HV-ST-128"],["HV-PACE"],["HV-CN-256-90","m"],["HV-S-512"],["HV-PACE"],["HV-HP-128"],["HV-SLOT-512"],["CROOKED","m"],["HV-HALFPIPE-512"],["HV-PACE"],["HV-CN-256-90"],["HV-PIPE-512"],["HV-FALL-512"],["HV-RAMP-64"],["HV-SW-512-90"],["HV-ST-1024"],["HV-ST-1024"],["HV-SW-512-45"],["HV-SW-512-90"],["FIT","",-90.980664,6.035,217.406056]]}',
  },
  {
    // The glass tubes' showcase: up and over, a loop, out through the glass onto the skin, a twist riding the outside,
    // back in, and down the drain (lib/track/glassTubes.ts).
    name: 'REFRACTOR',
    text: '{"track":1,"kit":"glass","name":"REFRACTOR","pieces":[["GT-BOOST"],["GT-ST-256"],["GT-UP-64-90"],["GT-ST-64"],["GT-DN-64-90"],["GT-LOOP-96"],["GT-INOUT"],["GT-CV-128-90"],["GT-TWIST-360"],["GT-CV-128-90"],["GT-INOUT","b"],["GT-DRAIN"],["GT-CV-128-90"],["GT-ST-128"],["GT-ST-64"],["GT-ST-16"],["GT-ST-8"],["GT-CV-256-90","m"],["GT-ST-512"],["GT-RISE-48"],["GT-HP-64","m"],["FIT","",4.000008,16,512.000006]]}',
  },
]

/** A name as kept: printable, upper case, short. */
export function cleanName(s: string): string {
  return s.replace(/[^\x20-\x7e]/g, '').trim().toUpperCase().slice(0, MAX_NAME)
}

// ---------------------------------------------------------------- on this device

const KEY = 'onosendai:trackbuilder'

export interface Kept {
  /** The track being built, as its text, or null. */
  current: string | null
  /** Tracks kept by name, newest first. */
  saved: Array<{ name: string; text: string; at: number }>
}

const store = (): Storage | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null } }

/** What this device keeps; an empty record when nothing (or something unreadable) is there. */
export function readKept(): Kept {
  const empty: Kept = { current: null, saved: [] }
  try {
    const raw = store()?.getItem(KEY)
    if (!raw) return empty
    const v = JSON.parse(raw) as Partial<Kept>
    return {
      current: typeof v.current === 'string' ? v.current : null,
      saved: Array.isArray(v.saved) ? v.saved.filter((q) => q && typeof q.name === 'string' && typeof q.text === 'string').map((q) => ({ name: q.name, text: q.text, at: Number(q.at) || 0 })) : [],
    }
  } catch { return empty }
}

function writeKept(k: Kept): void {
  try { store()?.setItem(KEY, JSON.stringify(k)) } catch { /* full or blocked: kept for this page only */ }
}

/** The track being built, kept as it changes (null: none). */
export function keepCurrent(b: TrackBuild | null): void {
  const k = readKept()
  k.current = b ? exportTrack(b) : null
  writeKept(k)
}

/** A track kept under its name (one of that name is replaced). */
export function saveTrack(b: TrackBuild): void {
  const k = readKept()
  const name = cleanName(b.name) || 'MY TRACK'
  k.saved = [{ name, text: exportTrack({ ...b, name }), at: Date.now() }, ...k.saved.filter((q) => q.name !== name)].slice(0, 50)
  writeKept(k)
}
