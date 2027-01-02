/**
 * trackBuilder.ts - the track builder's state (lib/track/builder/; owner, 2027-01-01: "a highly optimized and
 * simplified experience where you have a starting line piece when you say you want to build a track, and then you
 * basically just get a palette and it lines up where the next track goes automatically"). LOCAL ONLY, behind a
 * preview's `?trackbuilder=1`: the track is laid on this device, kept in this browser (lib/track/builder/share.ts),
 * never published.
 *
 * | Part | What |
 * |---|---|
 * | the track | its kit and steps; laid again from them on every change (build.ts layBuild), kept on the device as it changes |
 * | the open socket | where the next piece goes: the open end, or, with a placed piece picked, that piece's entry (PLACE then replaces it) |
 * | the ghost | the piece picked in the palette laid on that socket, turned round or mirrored as set; or the close option picked |
 * | closing | worked out again after each change (build.ts closeTrack): near the start the builder says whether it closes |
 * | undo | every change is a step back (the track before it) |
 */

import { create } from 'zustand'
import type { Matrix4 } from 'three'
import { ROLLS, builderKit, paletteItem, type GroupId, type KitId, type PaletteItem } from '../lib/track/builder/kits'
import {
  closeTrack, dropStep, fitsSocket, itemStep, layBuild, putStep, socketConns, socketsOf, type BuildStep, type CloseReport, type Laid, type TrackBuild,
} from '../lib/track/builder/build'
import { cleanName, exportTrack, importTrack, keepCurrent, readKept, saveTrack } from '../lib/track/builder/share'
import { trackBuilderOn } from '../lib/track/builder/flag'

export type BuilderView = 'follow' | 'overview'
/** The sheets over the builder: the kit for a new track, the menu, the text of a track. */
export type BuilderSheet = null | 'kit' | 'menu' | 'text'

export interface TrackBuilderState {
  /** The builder's panel and camera are up. */
  open: boolean
  sheet: BuilderSheet
  build: TrackBuild | null
  laid: Laid | null
  /** Each step's socket, course space (build.ts socketsOf); the last is the open end. */
  sockets: Matrix4[]
  /** Each socket's connector: the track's own kit, or the other kit's past an adapter (build.ts socketConns). */
  conns: KitId[]
  close: CloseReport | null
  /** The step picked to replace, or null: the open end. */
  cursor: number | null
  group: GroupId | 'close'
  /** The palette item picked, or the close option picked (group 'close'). */
  item: string | null
  closeAt: number
  flip: boolean
  mirror: boolean
  /** A glass tube's roll round the ring's axis, degrees to the right (ROLL; kits.ts ROLLS). */
  roll: number
  view: BuilderView
  history: TrackBuild[]
  /** Bumped when the track is laid again (the course's drawing and walls follow it). */
  version: number
  /** The track is to be laid again where you stand (a new track, one loaded). */
  relay: number
}

const blank: TrackBuilderState = {
  open: false, sheet: null, build: null, laid: null, sockets: [], conns: [], close: null, cursor: null, group: 'road', item: null, closeAt: 0,
  flip: false, mirror: false, roll: 0, view: 'follow', history: [], version: 0, relay: 0,
}

export const useTrackBuilder = create<TrackBuilderState>(() => ({ ...blank }))

const MAX_HISTORY = 200

/** The track laid again from its steps, its sockets and its close worked out, kept on the device. */
function relaid(b: TrackBuild | null): Pick<TrackBuilderState, 'build' | 'laid' | 'sockets' | 'conns' | 'close'> {
  if (!b) return { build: null, laid: null, sockets: [], conns: [], close: null }
  const laid = layBuild(b)
  const sockets = socketsOf(b)
  const conns = socketConns(b)
  // A loop closes on the start's own connector only: past an adapter, or after the on-ramp, nothing is searched.
  const last = b.steps.length ? paletteItem(b.kit, b.steps[b.steps.length - 1].id) : undefined
  const mine = conns[conns.length - 1] === b.kit && !last?.end
  const close = closeTrack(b.kit, sockets[sockets.length - 1], mine ? b.steps.length + 1 : 0)
  return { build: b, laid, sockets, conns, close }
}

function commit(b: TrackBuild | null, o: Partial<TrackBuilderState> = {}, remember = true): void {
  const s = useTrackBuilder.getState()
  const history = remember && s.build ? [...s.history, s.build].slice(-MAX_HISTORY) : s.history
  const next = { ...s, ...relaid(b), history, version: s.version + 1, ...o }
  // Past an adapter the other kit's palette shows: a picked piece it has not is swapped for its first road piece.
  const items = paletteAt(next)
  if (next.group !== 'close' && next.item && !items.some((q) => q.id === next.item)) {
    const first = items.find((q) => q.group === 'road') ?? items[0]
    next.group = 'road'; next.item = first?.id ?? null; next.flip = false; next.mirror = false; next.roll = 0
  }
  useTrackBuilder.setState(next)
  keepCurrent(b)
}

/** The kit whose pieces meet the socket being built on: the track's own, or the other past an adapter. */
export function paletteKit(s: TrackBuilderState = useTrackBuilder.getState()): KitId | null {
  if (!s.build) return null
  const i = s.cursor === null ? s.conns.length - 1 : Math.min(s.cursor, s.conns.length - 1)
  return s.conns[i] ?? s.build.kit
}
/** The palette showing: the pieces of the kit whose connector the socket is. */
export function paletteAt(s: TrackBuilderState = useTrackBuilder.getState()): readonly PaletteItem[] {
  const k = paletteKit(s)
  return k ? builderKit(k).items : []
}
/** Whether an item may be laid where the builder is: on the open end, or in place of the picked piece. */
export function fitsHere(item: PaletteItem, s: TrackBuilderState = useTrackBuilder.getState(), flip = false): boolean {
  const at = openSocket(s)
  const k = paletteKit(s)
  if (!at || !k) return false
  const next = s.cursor === null ? undefined : s.conns[s.cursor + 1]
  return fitsSocket(item, at, k, next, k, flip)
}

/** The socket the next piece goes on: the picked step's, or the open end. */
export function openSocket(s: TrackBuilderState = useTrackBuilder.getState()): Matrix4 | null {
  if (!s.sockets.length) return null
  // After the on-ramp the track has ended: nothing more goes on its end.
  if (s.cursor === null && s.build?.steps.length && paletteItem(s.build.kit, s.build.steps[s.build.steps.length - 1].id)?.end) return null
  return s.sockets[s.cursor === null ? s.sockets.length - 1 : Math.min(s.cursor, s.sockets.length - 1)]
}

/** The steps the ghost shows (and PLACE lays): the close option picked, or the palette item as set. */
export function ghostSteps(s: TrackBuilderState = useTrackBuilder.getState()): BuildStep[] {
  if (!s.build) return []
  if (s.group === 'close') return s.cursor === null ? s.close?.options[s.closeAt]?.steps ?? [] : []
  const item = s.item ? paletteItem(s.build.kit, s.item) : undefined
  if (!item || !fitsHere(item, s, s.flip)) return []
  return [itemStep(item, s.flip, s.mirror, s.roll)]
}

export const trackBuilder = {
  /** The builder up (the kit picker first when there is no track yet). */
  openBuilder(): void {
    if (!trackBuilderOn()) return
    const s = useTrackBuilder.getState()
    useTrackBuilder.setState({ open: true, sheet: s.build ? null : 'kit' })
  },
  closeBuilder(): void {
    useTrackBuilder.setState({ open: false, sheet: null, cursor: null })
  },
  sheet(sheet: BuilderSheet): void {
    useTrackBuilder.setState({ sheet })
  },
  /** A new track of a kit: its start piece laid where you stand, the way you face. */
  newTrack(kit: KitId): void {
    const s = useTrackBuilder.getState()
    const first = builderKit(kit).items.find((q) => q.group === 'road')
    commit({ kit, name: 'MY TRACK', steps: [] }, { open: true, sheet: null, cursor: null, group: 'road', item: first?.id ?? null, flip: false, mirror: false, roll: 0, relay: s.relay + 1, history: [] }, false)
  },
  pickGroup(group: GroupId | 'close'): void {
    const s = useTrackBuilder.getState()
    if (!s.build) return
    if (group === 'close') { useTrackBuilder.setState({ group, closeAt: 0, cursor: null }); return }
    const first = paletteAt(s).find((q) => q.group === group)
    useTrackBuilder.setState({ group, item: s.group === group ? s.item : first?.id ?? null, flip: false, mirror: false, roll: 0 })
  },
  /** A palette item picked (the ghost shows it); picked again, it is placed. */
  pickItem(id: string): void {
    const s = useTrackBuilder.getState()
    if (s.item === id && s.group !== 'close') { trackBuilder.place(); return }
    useTrackBuilder.setState({ item: id, flip: false, mirror: false, roll: 0 })
  },
  /** The n-th thing in the showing group (the number keys, 0 first). */
  pickNth(n: number): void {
    const s = useTrackBuilder.getState()
    if (!s.build) return
    if (s.group === 'close') { if (n < (s.close?.options.length ?? 0)) useTrackBuilder.setState({ closeAt: n }); return }
    const items = paletteAt(s).filter((q) => q.group === s.group)
    if (items[n]) trackBuilder.pickItem(items[n].id)
  },
  pickClose(n: number): void {
    const s = useTrackBuilder.getState()
    if (s.closeAt === n && s.group === 'close') { trackBuilder.place(); return }
    useTrackBuilder.setState({ group: 'close', closeAt: n, cursor: null })
  },
  stepGroup(dir: 1 | -1, groups: ReadonlyArray<GroupId | 'close'>): void {
    const s = useTrackBuilder.getState()
    const i = groups.indexOf(s.group)
    trackBuilder.pickGroup(groups[(i + dir + groups.length) % groups.length])
  },
  toggleFlip(): void {
    const s = useTrackBuilder.getState()
    const item = s.build && s.item ? paletteItem(s.build.kit, s.item) : undefined
    if (item?.flip && s.group !== 'close') useTrackBuilder.setState({ flip: !s.flip })
  },
  /** The next roll round the glass ring (ROLL), a glass tube only. */
  stepRoll(dir: 1 | -1 = 1): void {
    const s = useTrackBuilder.getState()
    const item = s.build && s.item ? paletteItem(s.build.kit, s.item) : undefined
    if (!item?.roll || s.group === 'close') return
    const i = Math.max(0, ROLLS.indexOf(s.roll))
    useTrackBuilder.setState({ roll: ROLLS[(i + dir + ROLLS.length) % ROLLS.length] })
  },
  toggleMirror(): void {
    const s = useTrackBuilder.getState()
    const item = s.build && s.item ? paletteItem(s.build.kit, s.item) : undefined
    if (item?.mirror && s.group !== 'close') useTrackBuilder.setState({ mirror: !s.mirror })
  },
  /** The ghost laid for real: added at the open end, or in place of the picked piece. */
  place(): void {
    const s = useTrackBuilder.getState()
    const add = ghostSteps(s)
    if (!s.build || !add.length) return
    const at = s.cursor
    commit(putStep(s.build, add, at), { cursor: null, ...(s.group === 'close' ? { group: 'road' as const } : {}) })
  },
  /** Back one change (the last piece off, or a replace undone). */
  undo(): void {
    const s = useTrackBuilder.getState()
    if (s.history.length) {
      const prev = s.history[s.history.length - 1]
      commit(prev, { history: s.history.slice(0, -1), cursor: null }, false)
      return
    }
    if (s.build?.steps.length) commit(dropStep(s.build), { cursor: null }, false)
  },
  /** A placed piece picked (its build step), or none (-1, null): the open end again. */
  pickStep(k: number | null): void {
    const s = useTrackBuilder.getState()
    if (!s.build) return
    const cursor = k === null || k < 0 || k >= s.build.steps.length ? null : k
    const next: TrackBuilderState = { ...s, cursor, ...(cursor !== null && s.group === 'close' ? { group: 'road' as const } : {}) }
    const items = paletteAt(next)
    if (next.group !== 'close' && !items.some((q) => q.id === next.item)) { next.group = 'road'; next.item = items.find((q) => q.group === 'road')?.id ?? null; next.flip = false; next.mirror = false; next.roll = 0 }
    useTrackBuilder.setState(next)
  },
  /** The picked piece taken out (the pieces after it close up behind). */
  removePicked(): void {
    const s = useTrackBuilder.getState()
    if (!s.build || s.cursor === null) return
    commit(dropStep(s.build, s.cursor), { cursor: null })
  },
  setView(view: BuilderView): void {
    useTrackBuilder.setState({ view })
  },
  rename(name: string): void {
    const s = useTrackBuilder.getState()
    if (!s.build) return
    const b = { ...s.build, name: cleanName(name) || 'MY TRACK' }
    useTrackBuilder.setState({ build: b })
    keepCurrent(b)
  },
  save(): void {
    const s = useTrackBuilder.getState()
    if (s.build) saveTrack(s.build)
  },
  /** A track from its text (or one kept): laid where you stand. A plain reason when it cannot be read. */
  load(text: string): string | null {
    const r = importTrack(text)
    if (!r.ok) return r.error
    const s = useTrackBuilder.getState()
    commit(r.build, { open: true, sheet: null, cursor: null, group: 'road', item: builderKit(r.build.kit).items[0]?.id ?? null, flip: false, mirror: false, roll: 0, relay: s.relay + 1, history: [] }, false)
    return null
  },
  text(): string {
    const s = useTrackBuilder.getState()
    return s.build ? exportTrack(s.build) : ''
  },
  /** The track kept on this device from before, brought back at load (laid where you stand when first walked). */
  restore(): void {
    if (!trackBuilderOn() || useTrackBuilder.getState().build) return
    const kept = readKept().current
    if (!kept) return
    const r = importTrack(kept)
    if (r.ok) commit(r.build, { item: builderKit(r.build.kit).items[0]?.id ?? null }, false)
  },
}

/** For tests: everything back as at load. */
export function resetTrackBuilderForTest(): void {
  useTrackBuilder.setState({ ...blank })
}
