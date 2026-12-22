import { readFileSync } from 'node:fs'
import base from '../vite.config'
// One rule broken on purpose, in what the test reads only: no file is touched.
const M: Record<string, [string, string, string]> = {
  meshOnce: ['scene/TerrainLayer.tsx', "meshedFrom.current.set(slot, { version, border })", "meshedFrom.current.set(slot, { version: slot.version, border }); slot.dirty = false"],
  lightOnce: ['scene/TerrainLayer.tsx', "        missedLight.done(slot)\n        seen.current = -1\n", "        missedLight.done(slot)\n        seen.current = -1\n        slot.lightDirty = false\n"],
  twoAtOnce: ['scene/TerrainLayer.tsx', "      if (inFlight.current.has(slot)) return false\n", ""],
  border: ['scene/TerrainLayer.tsx', "from.version === slot.version && !from.border", "from.version === slot.version"],
  fineSum: ['store/farBuild.ts', "if (at.sum !== sum) {", "if (false) {"],
  fineOlder: ['terrain/farTerrain.ts', "if (this.kept.get(key) !== of) return", "if (!this.kept.get(key)) return; of = this.kept.get(key)!"],
  fineStays: ['terrain/farTerrain.ts', "had?.sum === sum ? had.fine : undefined", "had ? had.fine : undefined"],
  blinkIn: ['scene/TerrainLayer.tsx', "if (ahead.on && !leant) for", "if (false) for"],
  blinkOut: ['scene/FarCopies.tsx', "!ahead.on && stood.current.has(key) ? 0 : back", "back"],
  workersGone: ['scene/TerrainLayer.tsx', "    noteFlying(null, Infinity)\n", ""],
  workersTv: ['scene/TerrainLayer.tsx', "chunkMode.old || !show || !shipDrive", "chunkMode.old || !shipDrive"],
  wallsNear: ['store/useTerrain.ts', "return blocks <= near ? null : ", "return "],
  wallsHold: ['store/useTerrain.ts', "return !!g && performance.now() - g.at < WALLS_GIVE_MS && ", "return !!g || "],
  sameSum: ['terrain/farTerrain.ts', "if (!k || k.sum !== sum) return false", "if (!k) return false"],
  lives: ['lib/terrain/world.ts', "++lives * 2 ** 24", "lives"],
}
export default async (env: any) => {
  const c: any = typeof base === 'function' ? await (base as any)(env) : base
  const m = M[process.env.MUT ?? '']
  const seed = /^spawn(\d+)$/.exec(process.env.MUT ?? '')?.[1]
  const plugin = { name: 'break', enforce: 'pre' as const, transform(code: string, id: string) {
    if (seed && id.split('?')[0].endsWith('/src/test/steadySpawn.ts')) { console.log('broken on purpose: starts from ' + seed); return code.replace('test spawn 1314', 'test spawn ' + seed) }
    if (process.env.MUT === 'before' && /\/src\/(scene\/(FarCopies|TerrainLayer)\.tsx|store\/farBuild\.ts|terrain\/farTerrain\.ts)$/.test(id.split('?')[0])) { console.log('broken on purpose: before ' + id.split('/').pop()); return readFileSync('scripts/before/' + id.split('?')[0].split('/').pop() + '.txt', 'utf8') }
    if (!m || !id.split('?')[0].endsWith('/src/' + m[0])) return null
    if (code.split(m[1]).length !== 2) throw new Error('MUTANT NOT APPLIED ' + process.env.MUT)
    console.log('broken on purpose: ' + process.env.MUT)
    return code.replace(m[1], () => m[2])
  } }
  return { ...c, plugins: [plugin, ...(c.plugins ?? [])] }
}
