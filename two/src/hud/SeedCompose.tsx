/**
 * SeedCompose.tsx - SEED in BUILD (DECK-0008): pick a DNA, see what it grows,
 * and plant it at the build cursor.
 *
 * A DNA is one SEED lists (lib/seeds/seedDnas: the six original DNAs, then
 * the owner's designed DNAs, in the Seed Garden's groups, picked from one
 * grouped list that fits a phone), one held in ITEMS (YOUR DNA, first: a DNA
 * taken out of a chest, planted as its own event; lib/seeds/heldDna.ts), or
 * one pasted or imported as text,
 * checked as it is typed (sno-core
 * tryParseDna; the engine's words under the box). The preview grows the bloom
 * in the seeds worker at the build cursor's terroir, at a block age from day
 * 0 to the DNA's last day (plant.ts previewLastDay: its generations cap plus
 * one, when it is fully grown; owner ruling "A", 2026-11-12), on the blocks
 * up to now, at the chosen scale. The price is
 * the DNA's caps in bits (§7), with about how long this device takes to mine
 * it. PLANT ▸ hands it to the deploy (useShards `startDeploySeed`), which
 * mines the work at COMMIT, once its place and time are fixed.
 *
 * Caps (§7), shown to people as the SIZE LIMIT (owner, 2026-11-10: "size
 * limit" reads at once; the code and the DNA's `caps` tag keep the spec's
 * word): a listed DNA's own (the original DNAs' 8,000 vertices, 6,000 symbols,
 * 40 days, 21 bits; each designed DNA's as designed, 16 to 21 bits) or the
 * free caps (2,048, 2,048, 32 days; 16 bits); a pasted DNA's LARGE is the
 * original DNAs'. A listed DNA defaults to its own, a pasted DNA to the free
 * caps; a bloom stops growing at its caps.
 *
 * The bloom at the DNA's last day, grown where the seed lands, says how far it
 * reaches; that sizes its hide height, from 3 to 12 (owner ruling 2026-11-10), shown
 * here and carried to the deploy (plant.ts seedHideHeight).
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { BASE_CAPS, capsPrice, type Caps } from 'sno-core/seeds'
import { CardSpin } from '../scene/CardSpin'
import { Explanation } from './Explanation'
import { useCyberspace } from '../store/useCyberspace'
import { useShards } from '../store/useShards'
import { onRelays } from '../store/plantSeed'
import { useHyperspace, getStopByHeight } from '../store/useHyperspace'
import { buildAt, buildPlane, buildStepOf } from '../lib/buildCursor'
import { deployPoint } from '../lib/space'
import { positionHex } from '../lib/events'
import { useCalibration } from '../lib/calibration'
import { minerCount } from '../lib/avatarWorker'
import { describeDuration } from '../lib/avatarMine'
import { ORIGINAL_CAPS } from '../lib/seeds/originalDnas'
import { DNA_GROUPS, SEED_DNAS, seedDnaId } from '../lib/seeds/seedDnas'
import { heldDnas, isDnaId, knownPublicDna, type HeldDna } from '../lib/seeds/heldDna'
import { useInventory } from '../store/useInventory'
import { dnaTextRefusal, miningSeconds, previewLastDay, previewRequest, readDnaText, sameCaps, seedFitFor, seedHideFor, SEED_HIDE_MAX, type SeedFit } from '../lib/seeds/plant'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'
import { MAX_COMPUTE_HEIGHT } from '../store/useCyberspace'
import { growInWorker } from '../lib/seeds/growClient'
import { bloomReachAt } from '../lib/seeds/bloomReach'
import { bloomShard } from '../lib/seeds/bloomShard'
import { dnaResolver, headerBook, trustedTip } from '../lib/seeds/seedSources'
import { GoArrow } from './ui/GoArrow'
import { useStash } from './stash'
import { SlotStrip, ToSlotButton, forgetSlotPick, useReceivingSlot, useSlotPick } from '../terrain/SlotStrip'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'

/** The largest DNA text a written DNA may be (DECK-0008 §3.1), so an import reads no more. */
const MAX_DNA_BYTES = 8192
/**
 * The largest scale offered: 2^30 gibsons a unit, about a hand's width. The
 * hide height no longer grows with the scale (12 at most, owner ruling
 * 2026-11-10), so no scale sends the bag's key to HOSAKA; a bloom larger than
 * its cube draws past it.
 */
const MAX_SCALE = 30

/** The bloom a DNA grows at the cursor, at a day from 0 to the DNA's last day (plant.ts previewLastDay), grown in the worker. */
function usePreview(text: string, ok: boolean, caps: Caps, coord: string, scale: number, day: number): ShardModel | null {
  const [shard, setShard] = useState<ShardModel | null>(null)
  const tip = useHyperspace((s) => s.tipHeight)
  useEffect(() => {
    if (!ok) { setShard(null); return }
    let stale = false
    // A slider dragged sends one request when it rests, not one a pixel.
    const timer = setTimeout(() => {
      const now = trustedTip() ?? tip ?? 975_300
      const req = previewRequest({ text, caps, coord, scale, tip: now, day, hashOf: (h) => headerBook.hash(h) ?? getStopByHeight(h)?.blockHash })
      void growInWorker(req).then((answer) => {
        if (stale) return
        if (answer.type !== 'bloom') { setShard(null); return }
        const name = readDnaText(text)
        setShard(bloomShard(answer.buffers, name.ok ? name.name : 'bloom', scale, `preview:${req.clock}:${scale}:${coord}:${caps.vertices}:${text.length}`))
      }, () => { if (!stale) setShard(null) })
    }, 80)
    return () => { stale = true; clearTimeout(timer) }
  }, [text, ok, caps, coord, scale, day, tip])
  return shard
}

/**
 * The hide height SEED finds here (plant.ts seedHideFor): each height's own
 * landing point, the bloom grown there at its last day in the worker, the smallest
 * from 3 to 12 that holds it. With the point the preview grows at, so the
 * preview is the bloom that lands.
 */
function useSeedFit(text: string, ok: boolean, caps: Caps, cursor: Position, plane: Plane, step: number, scale: number): { fit: SeedFit | undefined; point: Position; state: 'pending' | 'done' | 'failed' } {
  const fallback = useMemo(() => deployPoint(cursor, step, SEED_HIDE_MAX), [cursor, step])
  const [result, setResult] = useState<{ fit: SeedFit | undefined; point: Position; state: 'pending' | 'done' | 'failed' }>({ fit: undefined, point: fallback, state: 'pending' })
  const tip = useHyperspace((s) => s.tipHeight)
  useEffect(() => {
    setResult({ fit: undefined, point: fallback, state: ok ? 'pending' : 'done' })
    if (!ok) return
    let stale = false
    const timer = setTimeout(() => {
      seedHideFor(cursor, plane, step, MAX_COMPUTE_HEIGHT, bloomReachAt(text, caps, plane, scale)).then((r) => {
        if (stale) return
        // Recorded either way: a bloom the worker could not grow hides at 12, at the STEP and cursor it was composed at.
        setResult({ fit: seedFitFor(r, cursor, plane, step), point: r.point, state: r.reach !== undefined ? 'done' : 'failed' })
      }, () => { if (!stale) setResult({ fit: seedFitFor({ height: Math.min(SEED_HIDE_MAX, MAX_COMPUTE_HEIGHT), reach: undefined }, cursor, plane, step), point: fallback, state: 'failed' }) })
    }, 120)
    return () => { stale = true; clearTimeout(timer) }
  }, [text, ok, caps, cursor, plane, step, scale, tip, fallback])
  return result
}

/** How a size limit reads in a tooltip: "8,192 vertices, 8,192 symbols, 32 days". */
function capsWords(c: Caps): string {
  return `${c.vertices.toLocaleString('en-US')} vertices, ${c.symbols.toLocaleString('en-US')} symbols, ${c.generations} days`
}

/** The owner's published event for a listed DNA, resolved (lib/seeds/dnaStore), and its size limit. */
function useOwnerDna(id: string | null): { state: 'none' | 'fetching' | 'missing' } | { state: 'ok'; caps: Caps } {
  const [got, setGot] = useState<{ id: string; caps: Caps | null } | null>(null)
  useEffect(() => {
    if (!id) return
    let stale = false
    void dnaResolver.resolve(id).then((v) => { if (!stale) setGot({ id, caps: v.state === 'ok' ? v.caps : null }) })
    return () => { stale = true }
  }, [id])
  if (!id) return { state: 'none' }
  if (!got || got.id !== id) {
    // Known already (the owner's DNAs ship with the app; one asked for before): no FETCHING for a render.
    const known = dnaResolver.verdict(id)
    return known?.state === 'ok' ? { state: 'ok', caps: known.caps } : { state: 'fetching' }
  }
  return got.caps ? { state: 'ok', caps: got.caps } : { state: 'missing' }
}

/** Whether a relay of yours holds event `id` (store/plantSeed.ts onRelays), asked once per id. */
function useOnRelays(id: string | null, known = false): 'asking' | 'yes' | 'no' {
  const [got, setGot] = useState<{ id: string; on: boolean } | null>(null)
  useEffect(() => {
    if (!id) return
    let stale = false
    void onRelays(id).then((on) => { if (!stale) setGot({ id, on }) })
    return () => { stale = true }
  }, [id])
  if (known) return 'yes'
  return !id || !got || got.id !== id ? 'asking' : got.on ? 'yes' : 'no'
}

export function SeedCompose({ onDone }: { onDone: () => void }): JSX.Element {
  // A listed DNA by index (SEED_DNAS), a held one by its event id (`dna:<id>`), or the pasted text. A seed slot's PLACE
  // (or a DNA row's in the BAG) opens on its DNA (store/hotbarPlace.ts).
  const [pick, setPick] = useState<number | 'paste' | `dna:${string}`>(() => {
    const named = useStash.getState().seedPick
    if (named && isDnaId(named)) return `dna:${named}`
    const i = named ? SEED_DNAS.findIndex((d) => d.name === named) : -1
    return i >= 0 ? i : 0
  })
  const items = useInventory((s) => s.items)
  const held = useMemo(() => heldDnas(items), [items])
  // The resolver holds each held DNA, checked, so SEED grows it without fetching it (store/plantSeed.ts dnaFor).
  useEffect(() => { for (const d of held) dnaResolver.note(d.event) }, [held])
  const heldId = typeof pick === 'string' && pick.startsWith('dna:') ? pick.slice(4) : null
  const heldPick: HeldDna | null = heldId ? held.find((d) => d.id === heldId) ?? null : null
  const listed = typeof pick === 'number' ? SEED_DNAS[pick] : null
  const [pasted, setPasted] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  // The preview's day: null follows the DNA's last day, whatever DNA and size limit are picked.
  const [dayPick, setDay] = useState<number | null>(null)
  const [scale, setScale] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  // The free caps or the DNA's own (a pasted DNA's: the original DNAs'); null follows the pick (a listed DNA its own, a pasted DNA the free caps).
  const [capsPick, setCapsPick] = useState<'small' | 'large' | null>(null)
  const cursor = useCyberspace(buildAt)
  const plane = useCyberspace(buildPlane)
  const step = useCyberspace(buildStepOf)
  const sha256PerSec = useCalibration((s) => s.sha256PerSec)

  const text = pick === 'paste' ? pasted : heldId ? heldPick?.text ?? '' : listed!.text
  const refusal = pick === 'paste' && !pasted.trim() ? null : dnaTextRefusal(text)
  const ok = refusal === null && text.trim() !== ''
  // A listed DNA the owner has published is planted as that event, at its own size limit (owner ruling 2026-11-10); a
  // held DNA as its own event, at its own.
  const ownerId = pick === 'paste' ? null : heldId ?? seedDnaId(listed!.name)
  // A held DNA is here already, read (heldDna): its own size limit, once a relay is seen to hold it, so finders can
  // grow its seeds (store/plantSeed.ts dnaFor). A listed one resolves.
  const resolved = useOwnerDna(heldId ? null : ownerId)
  const pub = useOnRelays(heldPick && !knownPublicDna(heldPick.id) ? heldPick.id : null, heldPick !== null && knownPublicDna(heldPick.id))
  const owned: ReturnType<typeof useOwnerDna> = heldId ? (heldPick && pub === 'yes' ? { state: 'ok', caps: heldPick.caps } : heldPick && pub === 'asking' ? { state: 'fetching' } : { state: 'missing' }) : resolved
  const own: Caps = pick === 'paste' ? ORIGINAL_CAPS : heldPick?.caps ?? listed?.caps ?? ORIGINAL_CAPS
  const chosen: Caps = (capsPick ?? (pick === 'paste' ? 'small' : 'large')) === 'small' ? BASE_CAPS : own
  const capsNow: Caps = ownerId && owned.state === 'ok' ? owned.caps : chosen
  // The same caps by value keep their identity: a held DNA's are read again on every ITEMS change (a sync), which would
  // grow the preview and measure the fit again, PLANT off meanwhile (review).
  const capsKept = useRef(capsNow)
  if (!sameCaps(capsKept.current, capsNow)) capsKept.current = capsNow
  const caps: Caps = capsKept.current
  const lastDay = previewLastDay(caps)
  const day = Math.min(dayPick ?? lastDay, lastDay)
  // Where the seed lands, at the height it will hide at, and that height.
  const seedFit = useSeedFit(text, ok, caps, cursor, plane, step, scale)
  const coord = useMemo(() => positionHex(seedFit.point, plane), [seedFit.point, plane])
  const preview = usePreview(text, ok, caps, coord, scale, day)
  const hideHeight = seedFit.fit?.height ?? Math.min(SEED_HIDE_MAX, MAX_COMPUTE_HEIGHT)
  const price = capsPrice(caps) ?? 0
  const seconds = miningSeconds(price, sha256PerSec ?? null, minerCount())

  const importFile = async (file: File | undefined): Promise<void> => {
    setImportError(null)
    if (!file) return
    if (file.size > MAX_DNA_BYTES) { setImportError(`That file is ${file.size.toLocaleString('en-US')} bytes. A DNA is at most 8,192.`); return }
    try {
      setPasted(await file.text())
      setPick('paste')
    } catch {
      setImportError('That file could not be read.')
    }
  }

  const plant = (): void => {
    if (!ok) return
    if (ownerId && owned.state !== 'ok') return
    if (heldPick) dnaResolver.note(heldPick.event)
    useShards.getState().startDeploySeed({ text, caps, scale, title: '', ...(ownerId ? { dnaId: ownerId } : {}), ...(seedFit.fit ? { fit: seedFit.fit } : {}) })
    onDone()
  }

  return (
    <div className="shards__compose seedc">
      <div className="seedc__row">
        <select className="avatars__input seedc__select" value={String(pick)} onChange={(e) => { const v = e.target.value; setPick(v === 'paste' ? 'paste' : v.startsWith('dna:') ? v as `dna:${string}` : Number(v)); setCapsPick(null); setDay(null) }} aria-label="DNA">
          {held.length > 0 && (
            <optgroup label="YOUR DNA">
              {held.map((d) => <option key={d.id} value={`dna:${d.id}`}>{d.name.toUpperCase()}</option>)}
            </optgroup>
          )}
          {heldId && !heldPick && <option value={pick}>DNA NOT IN YOUR ITEMS</option>}
          {DNA_GROUPS.map((g) => (
            <optgroup key={g} label={g.toUpperCase()}>
              {SEED_DNAS.map((d, i) => d.group === g && <option key={d.name} value={i}>{d.name.toUpperCase()}</option>)}
            </optgroup>
          ))}
          <option value="paste">PASTE</option>
        </select>
        <button aria-pressed={pick === 'paste'} className={`seedc__pick ${pick === 'paste' ? 'is-on' : ''}`} onClick={() => { setPick('paste'); setCapsPick(null); setDay(null) }}>PASTE</button>
      </div>

      {pick === 'paste' && (
        <>
          <textarea className="shards__textarea seedc__text" rows={8} spellCheck={false} placeholder="Paste a DNA in SEEDO" value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="DNA text" />
          <div className="seedc__row">
            <button className="secret__act seedc__import" onClick={() => fileRef.current?.click()}>IMPORT FILE</button>
            <input ref={fileRef} type="file" accept=".txt,.seedo,text/plain" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
          </div>
        </>
      )}
      {(refusal || importError) && <p className="shards__compose-note shards__compose-note--warn" role="alert">{importError ?? refusal}</p>}

      <div className="seedc__preview">
        {preview ? <CardSpin shard={preview} size={200} /> : <div className="seedc__empty">{ok ? 'Growing…' : 'No bloom yet'}</div>}
      </div>
      <label className="seedc__row seedc__slider">
        <span className="secret__label">DAY</span>
        <input type="range" min={0} max={lastDay} className="ui-range" style={{ '--frac': lastDay > 0 ? day / lastDay : 1 } as CSSProperties} step={1} value={day} onChange={(e) => { const d = Number(e.target.value); setDay(d >= lastDay ? null : d) }} aria-label="Block age in days" />
        <span className="seedc__value">{day}</span>
      </label>
      <div className="seedc__row">
        <span className="secret__label">SCALE</span>
        <button className="seedc__step" onClick={() => setScale((u) => Math.max(0, u - 1))} disabled={scale === 0} aria-label="Smaller scale">−</button>
        <span className="seedc__value">2^{scale}</span>
        <button className="seedc__step" onClick={() => setScale((u) => Math.min(MAX_SCALE, u + 1))} disabled={scale === MAX_SCALE} aria-label="Larger scale">+</button>
      </div>
      {ownerId ? (
        <p className="seedc__price">{owned.state === 'ok' ? 'SIZE LIMIT SET BY THIS DNA' : owned.state === 'missing' ? (heldId ? (heldPick ? 'THIS DNA IS NOT ON THE RELAYS, SO NOBODY ELSE COULD GROW IT' : 'THIS DNA IS NO LONGER IN YOUR ITEMS') : 'THIS DNA IS NOT ON YOUR RELAYS YET') : heldId ? 'CHECKING THE RELAYS…' : 'FETCHING THIS DNA…'}</p>
      ) : (
      <div className="seedc__row" role="group" aria-label="Size limit">
        <span className="secret__label seedc__label--wide">SIZE LIMIT</span>
        <button aria-pressed={sameCaps(caps, BASE_CAPS)} className={`seedc__pick ${sameCaps(caps, BASE_CAPS) ? 'is-on' : ''}`} onClick={() => setCapsPick('small')} title={capsWords(BASE_CAPS)}>SMALL</button>
        {!sameCaps(own, BASE_CAPS) && <button aria-pressed={!sameCaps(caps, BASE_CAPS)} className={`seedc__pick ${!sameCaps(caps, BASE_CAPS) ? 'is-on' : ''}`} onClick={() => setCapsPick('large')} title={capsWords(own)}>LARGE</button>}
      </div>
      )}
      <p className="seedc__price">
        PRICE {price} BITS · {seconds === null ? 'MINING TIME UNKNOWN UNTIL CALIBRATED' : `${describeDuration(seconds).toUpperCase()} TO MINE HERE`}
      </p>
      <p className="seedc__price" title="Seeds hide at 12 or lower so anyone looking nearby finds them. Raise it on the next bar to hide one.">
        HIDE HEIGHT {seedFit.state === 'pending' && ok ? '…' : hideHeight}
      </p>

      {/* A listed DNA can sit on the hotbar: EQUIP puts it in the first free slot (or the one it is in), and PLACE from that slot opens this composer on it where you aim (store/hotbarPlace.ts). */}
      {listed && <SeedEquip entry={{ kind: 'seed', id: listed.name }} />}
      {heldPick && <SeedEquip entry={{ kind: 'seed', id: heldPick.id, name: heldPick.name }} />}
      <div className="shards__actions">
        <button className="avatars__go" onClick={onDone}>CANCEL</button>
        <button className="avatars__go" disabled={!ok || seedFit.state === 'pending' || (ownerId !== null && owned.state !== 'ok')} onClick={plant} title="Aim it at the build cursor; its work is mined when you hide it">PLANT<GoArrow /></button>
      </div>
      <Explanation>
        <ul className="buildbar__explain">
          <li>A seed grows from its DNA, one generation a day of blocks.</li>
          <li>Everyone who finds it grows the same bloom.</li>
          <li>The preview grows to the DNA's last day. The real bloom starts today.</li>
          <li>Planting pays once, in work mined on this device.</li>
        </ul>
      </Explanation>
    </div>
  )
}

/**
 * SEED's EQUIP. The composer covers the hotbar, so the hotbar cannot be the row of slots here as it is under the bag:
 * with every slot holding something (EQUIP says PICK A SLOT), the nine slots show under it to choose the one to
 * replace, and stay while one is chosen (review of #1145).
 */
function SeedEquip({ entry }: { entry: HeldEntry }): JSX.Element {
  const at = useReceivingSlot(entry)
  const picked = useSlotPick((s) => s.slot !== null)
  // The composer closing (or PASTE picked) forgets a slot chosen here, so the next EQUIP anywhere goes to a free slot.
  useEffect(() => forgetSlotPick, [])
  return (
    <div className="seed__equipwrap">
      <ToSlotButton entry={entry} className="seed__equip" />
      {(at < 0 || picked) && <SlotStrip entry={entry} />}
    </div>
  )
}
