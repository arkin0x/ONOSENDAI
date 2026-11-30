/**
 * ZipImport.tsx - bulk import's review list and progress (store/useShardImport).
 *
 * One row per shard file: a box to untick, its picture once it is read
 * (hud/ShardThumb, as every list of shards shows one), its
 * name, folder, size, and what became of it. Above the list, what a taken
 * name means (SKIP, COPY, UPDATE) and whether to PUBLISH; below it, the
 * files that are not shards and why. Words in the list are labels and
 * reasons only; the rest is behind EXPLAIN.
 */

import { memo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Checkbox } from '../hud/ui/Checkbox'
import { Field, Switch } from '../hud/ui/Switch'
import { Explanation } from '../hud/Explanation'
import { ShardThumb } from '../hud/ShardThumb'
import { useEscape } from '../hooks/useEscape'
import { useCyberspace } from '../store/useCyberspace'
import { PUBLISH_MAX_RUN, keptPicked, mineIds, plannedBlocks, useShardImport, type ImportRow } from '../store/useShardImport'
import { dupAction, type Dup, type DupMode } from '../lib/shardZip'
import { ModalClose } from '../hud/ui/ModalClose'

const MODES: Array<{ mode: DupMode; label: string; help: string }> = [
  { mode: 'skip', label: 'SKIP', help: 'Leave out a piece you already have, and a file whose name one of your shards has' },
  { mode: 'copy', label: 'COPY', help: 'Bring it in beside the one you have, as "<name> copy"' },
  { mode: 'update', label: 'UPDATE', help: 'Replace a piece imported from this kit before, at the same address, so every object placing it draws the new one. A piece you edited since is kept. A shard of yours that only shares a name is never replaced.' },
]

const size = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`)

/** How long a row's OVERWRITE waits for its second press (SURE?) before it turns back. */
const SURE_MS = 4000
/** SURE? is armed only this long after OVERWRITE: the second tap of a double tap never confirms. */
export const SURE_ARM_MS = 600

/** The tag at a row's end: what is happening to it, or what will. */
function status(row: ImportRow, mode: DupMode, dup: Dup, needs: string | undefined, noun: string): { label: string; tone: string; title?: string } {
  if (row.read === 'waiting') return { label: 'WAITING', tone: 'tag--local' }
  if (row.read === 'reading') return { label: 'READING', tone: 'tag--sending' }
  if (row.read === 'error') return { label: 'ERROR', tone: 'tag--failed', title: row.error ?? undefined }
  if (row.run === 'working') return { label: 'WORKING', tone: 'tag--sending' }
  if (row.run === 'done' && row.outcome === 'kept') {
    return row.kept === 'edited'
      ? { label: 'KEPT YOUR EDITS', tone: 'tag--sending', title: 'You edited it since its last import, so yours is kept.' }
      : { label: 'KEPT YOURS', tone: 'tag--sending', title: 'Imported before edits were tracked, so yours is kept.' }
  }
  if (row.run === 'done') return { label: row.outcome === 'update' ? 'UPDATED' : row.outcome === 'copy' ? 'COPIED' : row.outcome === 'current' ? 'UP TO DATE' : 'DONE', tone: 'tag--live' }
  if (row.run === 'failed') return { label: 'FAILED', tone: 'tag--failed', title: row.failure ?? undefined }
  if (row.run === 'skipped') return { label: 'SKIPPED', tone: 'tag--local', title: row.failure ?? undefined }
  if (needs && row.run === 'idle' && row.picked) return { label: 'NEEDS', tone: 'tag--failed', title: `Places ${needs}, which is not coming in` }
  if (dup) {
    const act = dupAction(dup, mode).act
    const title = dup.in === 'same' ? `One of your shards has this address: ${row.id}`
      : dup.in === 'published' ? `Your relays already hold an object of yours at this address: ${row.id}`
        : dup.in === 'name' ? 'One of your shards has this name' : `Same path twice in this ${noun}`
    const label = act === 'skip' ? ({ same: 'YOURS', published: 'PUBLISHED', name: 'TAKEN', zip: 'TWICE' } as const)[dup.in]
      : act === 'update' || (dup.in === 'published' && act === 'new') ? 'UPDATE' : 'AS COPY'
    return { label, tone: 'tag--sending', title }
  }
  return { label: 'NEW', tone: '' }
}

interface RowProps { r: ImportRow; dup: Dup; mode: DupMode; needs: string | undefined; noun: string; running: boolean; toggle: (key: string) => void; take: (key: string, how: 'copy' | 'overwrite') => Promise<void> }

/**
 * One row of the list. Memoized: each step of a run changes one row, and a
 * list of 180 drawn again for every step cost more than the import's own
 * work on a slow tablet (a production build at 4x CPU, 2026-11-22).
 */
const Row = memo(function Row({ r, dup, mode, needs, noun, running, toggle, take }: RowProps): JSX.Element {
  const tag = status(r, mode, dup, needs, noun)
  const folder = r.folder.join('/')
  // OVERWRITE asks once more (SURE?): your edits go. It turns back if not pressed again soon.
  const [sure, setSure] = useState(false)
  /** When OVERWRITE was pressed: SURE? answers only SURE_ARM_MS after it. */
  const armedAt = useRef(0)
  useEffect(() => {
    if (!sure) return
    const t = setTimeout(() => setSure(false), SURE_MS)
    return () => clearTimeout(t)
  }, [sure])
  return (
    <li className={`zipimport__row ${r.picked ? '' : 'is-off'}`}>
      <Checkbox aria-label={`Import ${r.path}`} checked={r.picked} disabled={running || r.read === 'error' || (r.run === 'done' && r.outcome !== 'kept')} onCheckedChange={() => toggle(r.key)} />
      <span className="zipimport__thumb">{r.picture ? <ShardThumb shard={r.picture} size={40} /> : null}</span>
      <span className="zipimport__text">
        <span className="zipimport__name">{r.name}</span>
        <span className="zipimport__meta">
          {folder ? `${folder} · ` : ''}{size(r.size)}{r.shard ? ` · ${r.shard.vertices.length} v · ${r.shard.faces.length} f` : ''}
        </span>
        {(r.read === 'error' || r.run === 'failed') && <span className="zipimport__error">{r.read === 'error' ? r.error : r.failure}</span>}
        {r.groupsNote && <span className="zipimport__meta">{r.groupsNote}</span>}
        {r.run === 'done' && r.outcome === 'kept' && (
          <span className="zipimport__take">
            <span className="zipimport__meta">{r.kept === 'edited' ? 'Kit changed too.' : 'Kit differs.'}</span>
            <button className="workshop__link" disabled={running} title="Bring the kit's version in beside yours" aria-label={`Copy the kit's ${r.name} beside yours`} onClick={() => void take(r.key, 'copy')}>COPY</button>
            {sure ? (
              <>
                {/* KEEP takes OVERWRITE's place and SURE? sits past it, so a double tap lands on KEEP. */}
                <button className="workshop__link" disabled={running} aria-label={`Keep your ${r.name}`} onClick={() => setSure(false)}>KEEP</button>
                <button className="workshop__link zipimport__danger" disabled={running} title="Your edits go" aria-label={`Sure? Your edits to ${r.name} go`} onClick={() => {
                  if (Date.now() - armedAt.current < SURE_ARM_MS) return
                  setSure(false)
                  void take(r.key, 'overwrite')
                }}>SURE?</button>
              </>
            ) : (
              <button className="workshop__link" disabled={running} title="Replace yours with the kit's version" aria-label={`Replace your ${r.name} with the kit's`} onClick={() => { armedAt.current = Date.now(); setSure(true) }}>OVERWRITE</button>
            )}
          </span>
        )}
      </span>
      <span className={`tag ${tag.tone}`} title={tag.title}>{tag.label}</span>
    </li>
  )
})

export function ZipImport(): JSX.Element | null {
  const s = useShardImport()
  const me = useCyberspace((c) => c.identity.pubkey)
  const [showSkipped, setShowSkipped] = useState(false)
  /** OVERWRITE n KEPT pressed once: the second press, after the count and what it costs, does it. */
  const [confirmKept, setConfirmKept] = useState(false)
  const running = s.phase === 'running'
  // Kept rows still ticked (OVERWRITE n KEPT): an unticked one stays kept.
  const keptTicked = s.open && s.phase === 'done' ? keptPicked(s.rows).length : 0
  // The confirm never outlives what it names: none left ticked, the list closed, another import.
  useEffect(() => { if (keptTicked === 0) setConfirmKept(false) }, [keptTicked])
  useEffect(() => { setConfirmKept(false) }, [s.open, s.fileName])
  // Like the backdrop: a list that holds a run's results closes only by its button.
  useEscape('modal', s.open, () => { if (!running && !s.ran) s.close() })
  if (!s.open) return null

  const ready = s.rows.filter((r) => r.read === 'ok')
  // Recomputed each render: picks and the answer to a taken name decide which pieces an outer piece can place.
  const blocked = s.phase === 'review' || s.phase === 'done' ? plannedBlocks(s.rows, s.dups, s.dupMode, s.published, mineIds()) : new Map<string, string>()
  // What IMPORT would do something with: a taken name under SKIP is left out, unless a first try already made its shard.
  const todo = ready.filter((r) => r.picked && r.run !== 'done' && r.run !== 'skipped' && !(r.shardId === null && blocked.has(r.key)) && (r.shardId !== null || dupAction(s.dups[r.key] ?? null, s.dupMode).act !== 'skip'))
  const errors = s.rows.filter((r) => r.read === 'error').length
  const done = s.rows.filter((r) => r.run === 'done').length
  const keptRows = s.rows.filter((r) => r.run === 'done' && r.outcome === 'kept').length
  const pieces = (n: number): string => `${n} piece${n === 1 ? '' : 's'}`
  const failed = s.rows.filter((r) => r.run === 'failed').length
  const reading = s.rows.filter((r) => r.read === 'waiting' || r.read === 'reading').length
  const allPicked = ready.length > 0 && ready.every((r) => r.picked || r.run === 'done')
  const publish = s.publish && !!me
  const working = s.rows.filter((r) => r.run !== 'idle' && r.run !== 'skipped').length
  const workTotal = working + s.rows.filter((r) => r.run === 'idle' && r.picked && r.read === 'ok').length

  const yours = ready.filter((r) => { const d = s.dups[r.key]; return d?.in === 'same' || d?.in === 'published' }).length
  let line: string
  if (s.error) line = s.error
  else if (s.phase === 'opening') line = 'OPENING'
  else if (s.phase === 'reading') line = s.remote === 'checking' ? 'CHECKING YOUR RELAYS' : `READING ${s.rows.length - reading} OF ${s.rows.length}`
  else if (running && s.remote === 'checking') line = 'CHECKING YOUR RELAYS'
  // Rows in hand count: with PUBLISH off several are added while storage saves them (store/useShardImport UNSAVED_MAX).
  else if (running) line = `${publish ? 'PUBLISHING' : 'ADDING'} ${Math.min(done + failed + Math.max(1, s.rows.filter((r) => r.run === 'working').length), workTotal)} OF ${workTotal}`
  else if (s.phase === 'done') line = `${done - keptRows} DONE${keptRows ? ` · ${keptRows} KEPT YOURS` : ''}${failed ? ` · ${failed} FAILED` : ''}`
  else line = [`${ready.length} SHARD${ready.length === 1 ? '' : 'S'}`, yours ? `${yours} ALREADY YOURS` : '', errors ? `${errors} ERROR${errors === 1 ? '' : 'S'}` : '', s.skipped.length ? `${s.skipped.length} SKIPPED` : '', publish && s.remote === 'unknown' ? 'RELAYS NOT CHECKED' : ''].filter(Boolean).join(' · ')
  const fraction = s.phase === 'reading' ? (s.rows.length - reading) / Math.max(1, s.rows.length) : running || s.phase === 'done' ? (done + failed) / Math.max(1, workTotal) : 0

  const primary = (() => {
    if (running) return <button className="modal__confirm modal__confirm--danger" disabled={s.stopAsked} onClick={() => s.stop()}>{s.stopAsked ? 'STOPPING' : 'STOP'}</button>
    if (s.phase === 'done' && todo.length) return <button className="modal__confirm" onClick={() => void s.retry()}>{failed ? `RETRY ${todo.length}` : `IMPORT ${todo.length}`}</button>
    if (s.phase === 'done') return null
    return <button className="modal__confirm" disabled={s.phase !== 'review' || todo.length === 0} onClick={() => void s.start()}>IMPORT {todo.length}</button>
  })()

  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Import ${s.fileName}`} onPointerDown={() => { if (!running && !s.ran) s.close() }}>
      <div className="modal__card modal__card--list zipimport" onPointerDown={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2 className="modal__title zipimport__title">IMPORT {s.fileName.toUpperCase()}</h2>
          {/* Closes as CANCEL or DONE below does; not while an import is running. */}
          <ModalClose onClose={() => s.close()} disabled={running} />
        </div>
        <div className={`zipimport__line ${s.error || s.stall ? 'is-bad' : ''}`} aria-live="polite">{s.stall ? `${s.stall.toUpperCase()} ${line}` : line}</div>
        {/* A zip of several top folders with nothing at its top: say how its kits are told apart. */}
        {s.phase === 'review' && !s.error && s.kits.length > 1 && <div className="zipimport__meta">Each top folder is its own kit.</div>}
        {/* A sheen runs along the bar while the import works, so a long save never looks like a frozen tab. */}
        <div className={`zipimport__bar ${running ? 'is-working' : ''}`} aria-hidden><span style={{ width: `${Math.round(fraction * 100)}%` }} /></div>
        {s.rows.length > 0 && (
          <div className="zipimport__controls">
            <Field id="zipimport-all" label="ALL">
              <Checkbox id="zipimport-all" checked={allPicked} disabled={running || ready.length === 0} onCheckedChange={(v) => s.pickAll(v === true)} />
            </Field>
            <div className="workshop__modes" role="group" aria-label="If the name is taken">
              {MODES.map((m) => (
                <button key={m.mode} className={`workshop__mode ${s.dupMode === m.mode ? 'is-on' : ''}`} aria-pressed={s.dupMode === m.mode} disabled={running} title={m.help} onClick={() => s.setDupMode(m.mode)}>{m.label}</button>
              ))}
            </div>
            <Field id="zipimport-publish" label="PUBLISH" hint={me ? undefined : 'Log in to publish'}>
              <Switch id="zipimport-publish" className="ui-switch--ok" checked={publish} disabled={running || !me} onCheckedChange={(v) => s.setPublish(v)} />
            </Field>
          </div>
        )}
        <ul className="zipimport__list">
          {s.rows.map((r) => <Row key={r.key} r={r} dup={s.dups[r.key] ?? null} mode={s.dupMode} needs={blocked.get(r.key)} noun={s.noun} running={running} toggle={s.toggle} take={s.take} />)}
        </ul>
        {keptTicked > 0 && (
          <div className="zipimport__bulk">
            {confirmKept ? (
              <>
                <span>Replace your edits on {pieces(keptTicked)} with the kit&apos;s?</span>
                <button className="workshop__link" onClick={() => setConfirmKept(false)}>KEEP</button>
                <button className="workshop__link zipimport__danger" onClick={() => { setConfirmKept(false); void s.overwriteKept() }}>OVERWRITE {keptTicked}</button>
              </>
            ) : (
              <button className="workshop__link" title="Untick a row to keep it" onClick={() => setConfirmKept(true)}>OVERWRITE {keptTicked} KEPT</button>
            )}
          </div>
        )}
        {s.skipped.length > 0 && (
          <div className="zipimport__skipped">
            <button className="workshop__link" aria-expanded={showSkipped} onClick={() => setShowSkipped((o) => !o)}>{s.skipped.length} SKIPPED {showSkipped ? '▴' : '▾'}</button>
            {showSkipped && (
              <ul>
                {s.skipped.map((f, i) => <li key={`${f.path}:${i}`}><span>{f.path}</span><span className="zipimport__meta">{f.reason}</span></li>)}
              </ul>
            )}
          </div>
        )}
        <Explanation>
          Every .json SNO object and 3D file ({'PLY, STL, OBJ with its MTL, glTF or GLB, VOX'}) in the zip becomes one of
          your shards, named after its file, with its path in the zip as its address, so the same zip imported again
          finds the same pieces. A reference from one piece to another in the zip is pointed at yours. {s.foldersOn ? 'Its folders in the zip become folders here.' : 'Folders in the zip are kept for when the workshop has folders.'} Hidden
          files and __MACOSX are skipped. A .json SNO object picked or dropped without a zip comes in the same way, as if
          it were alone in a zip named import.zip: its address is import/ and its name. A 3D file is fitted to a new shard&apos;s grid, as IMPORT fits one. If one of your
          shards has the name, or the address is already yours (here, or on your relays): SKIP leaves it out, COPY adds a copy, UPDATE replaces a piece
          imported before at the same address, so everything placing it draws the new one. A piece you edited since its
          last import is kept as yours: COPY on its row brings the kit&apos;s version in beside it, OVERWRITE puts it in
          its place, and OVERWRITE n KEPT does that for every kept row still ticked. A piece imported before edits
          were tracked is taken as untouched when its time falls among a batch of its kit&apos;s pieces, and kept
          otherwise. A piece the import holds nothing new for is UP TO DATE. A shard that only shares a
          name is never replaced. Kits in their own top folders, several in one zip, keep the addresses each
          kit&apos;s own zip gives them. With PUBLISH on, each shard is signed and sent as PUBLISH
          sends one, one after another, {PUBLISH_MAX_RUN} at most before it pauses for you to go on; a failed one can be tried again, and is sent to the same address, never twice.
        </Explanation>
        <div className={`modal__row ${primary ? '' : 'zipimport__one'}`}>
          {primary
            ? <button className="modal__cancel" disabled={running} onClick={() => s.close()}>{s.phase === 'done' ? 'CLOSE' : 'CANCEL'}</button>
            : <button className="modal__confirm" onClick={() => s.close()}>DONE</button>}
          {primary}
        </div>
      </div>
    </div>,
    document.body,
  )
}
