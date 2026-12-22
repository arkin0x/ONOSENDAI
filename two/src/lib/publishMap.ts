/**
 * publishMap.ts - the store's `published` (what each action of your chain
 * has reached: queued, sending, ok, failed), changed one action at a time
 * without copying the rest.
 *
 * `published` holds an entry for every action of the chain. It was a plain
 * object copied whole whenever one action changed: a WALK step copied it as
 * the step landed and again as a relay took it, about 27 ms and 1.6 MB each
 * on a 39,000-action chain (owner's frame drops while walking, 2026-12-03).
 *
 * withStatus and withStatuses hand back a new map that shares everything
 * but the changed part with the one before: the entries live in 256 small
 * shards (by the first two hex digits of the id, so a 39,000-action chain is
 * about 150 per shard), and a change copies the list of shards and the one
 * shard it touches. The map before stays exactly as it was, so a subscriber
 * comparing the two (s.published !== prev.published) and reading either
 * still sees each as it was when made.
 *
 * Every reader is unchanged: the map reads as the plain object it was
 * (published[id], id in published, Object.keys, Object.entries, a spread,
 * JSON), through a read-only Proxy. It cannot be written in place; nothing
 * did that to the store's own object, and a write now throws instead of
 * changing a snapshot under its subscribers.
 */

/** A read-only map of id to status, as every reader of `published` reads it. */
export type StatusRecord<S extends string> = Readonly<Record<string, S>>

const SHARDS = 256

interface Core<S extends string> {
  shards: ReadonlyArray<ReadonlyMap<string, S> | undefined>
  size: number
}

/** The shared core behind each map handed out here. */
const cores = new WeakMap<object, Core<string>>()

const HEX: Int8Array = (() => {
  const t = new Int8Array(128).fill(-1)
  for (let i = 0; i < 10; i++) t[48 + i] = i
  for (let i = 0; i < 6; i++) { t[97 + i] = 10 + i; t[65 + i] = 10 + i }
  return t
})()

/** The shard of an id: its first byte for a hex id (every event id), else a small hash of it (tests, odd keys). */
function shardOf(id: string): number {
  const a = id.length > 1 ? HEX[id.charCodeAt(0)] ?? -1 : -1
  const b = a >= 0 ? HEX[id.charCodeAt(1)] ?? -1 : -1
  if (a >= 0 && b >= 0) return (a << 4) | b
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) & (SHARDS - 1)
}

function keysOf<S extends string>(core: Core<S>): string[] {
  const out: string[] = []
  for (const shard of core.shards) if (shard) for (const k of shard.keys()) out.push(k)
  return out
}

function lookup<S extends string>(core: Core<S>, id: string): S | undefined {
  return core.shards[shardOf(id)]?.get(id)
}

const readOnly = (): never => { throw new TypeError('published is read-only: make a new one with withStatus') }

function wrap<S extends string>(core: Core<S>): StatusRecord<S> {
  // Plain-object behaviour for everything but the entries, so a reader that
  // reaches the prototype (toString in a log line) gets what it always got.
  const target: Record<string, S> = {}
  const proxy = new Proxy(target, {
    get: (t, key, receiver) => {
      if (typeof key === 'string') {
        const v = lookup(core, key)
        if (v !== undefined) return v
      }
      return Reflect.get(t, key, receiver)
    },
    has: (t, key) => (typeof key === 'string' && lookup(core, key) !== undefined) || Reflect.has(t, key),
    ownKeys: () => keysOf(core),
    getOwnPropertyDescriptor: (_t, key) => {
      if (typeof key !== 'string') return undefined
      const value = lookup(core, key)
      return value === undefined ? undefined : { value, writable: false, enumerable: true, configurable: true }
    },
    set: readOnly,
    defineProperty: readOnly,
    deleteProperty: readOnly,
    setPrototypeOf: readOnly,
    preventExtensions: readOnly,
  })
  cores.set(proxy, core as Core<string>)
  return proxy
}

/** The core of `map`: its own when made here, else built once from a plain object (a load, a test). */
function coreOf<S extends string>(map: StatusRecord<S>): Core<S> {
  const known = cores.get(map) as Core<S> | undefined
  if (known) return known
  const shards: Array<Map<string, S> | undefined> = new Array(SHARDS)
  let size = 0
  for (const id of Object.keys(map)) {
    const v = map[id]
    if (v === undefined) continue
    const i = shardOf(id)
    let shard = shards[i]
    if (!shard) { shard = new Map(); shards[i] = shard }
    if (!shard.has(id)) size++
    shard.set(id, v)
  }
  return { shards, size }
}

/** A map holding exactly these entries. */
export function statusMap<S extends string>(entries: Iterable<readonly [string, S]> = []): StatusRecord<S> {
  const shards: Array<Map<string, S> | undefined> = new Array(SHARDS)
  let size = 0
  for (const [id, v] of entries) {
    const i = shardOf(id)
    let shard = shards[i]
    if (!shard) { shard = new Map(); shards[i] = shard }
    if (!shard.has(id)) size++
    shard.set(id, v)
  }
  return wrap({ shards, size })
}

/**
 * `map` with these entries set, every other entry shared with it. `map` is
 * unchanged. The same map back when nothing changes.
 */
export function withStatuses<S extends string>(map: StatusRecord<S>, updates: Iterable<readonly [string, NoInfer<S>]>): StatusRecord<S> {
  const core = coreOf(map)
  let shards: Array<ReadonlyMap<string, S> | undefined> | null = null
  const copied = new Set<number>()
  let size = core.size
  for (const [id, v] of updates) {
    const i = shardOf(id)
    const now = (shards ?? core.shards)[i]
    if (now?.get(id) === v) continue
    shards ??= core.shards.slice()
    let shard = now as Map<string, S> | undefined
    if (!copied.has(i)) { shard = new Map(now); shards[i] = shard; copied.add(i) }
    if (!shard!.has(id)) size++
    shard!.set(id, v)
  }
  if (!shards) return cores.has(map) ? map : wrap(core)
  return wrap({ shards, size })
}

/** `map` with one entry set, every other entry shared with it. */
export function withStatus<S extends string>(map: StatusRecord<S>, id: string, status: NoInfer<S>): StatusRecord<S> {
  return withStatuses(map, [[id, status]])
}

/**
 * A reader of `map` for a pass over a whole chain: the same answers as
 * map[id], without the Proxy's trap on each read (about three times
 * faster on a 39,000-action chain). A plain object is read as it is.
 */
export function statusReader<S extends string>(map: StatusRecord<S>): (id: string) => S | undefined {
  const core = cores.get(map) as Core<S> | undefined
  if (!core) return (id) => map[id]
  const shards = core.shards
  return (id) => shards[shardOf(id)]?.get(id)
}

/** How many entries `map` holds, without listing them when it was made here. */
export function statusCount(map: StatusRecord<string>): number {
  return cores.get(map)?.size ?? Object.keys(map).length
}

/** Whether `map` is one made here (shares its entries), for tests. */
export function isStatusMap(map: object): boolean {
  return cores.has(map)
}
