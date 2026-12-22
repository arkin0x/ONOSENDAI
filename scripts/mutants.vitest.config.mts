import base from '../vite.config'
// One rule broken on purpose, in what the test reads only: no file is touched.
const M: Record<string, [string, string, string]> = {
  meshOnce: ['scene/TerrainLayer.tsx', "meshedFrom.current.set(slot, { version, border })", "meshedFrom.current.set(slot, { version: slot.version, border }); slot.dirty = false"],
  lightOnce: ['scene/TerrainLayer.tsx', "        missedLight.done(slot)\n        seen.current = -1\n", "        missedLight.done(slot)\n        seen.current = -1\n        slot.lightDirty = false\n"],
  twoAtOnce: ['scene/TerrainLayer.tsx', "      if (inFlight.current.has(slot)) return false\n", ""],
  border: ['scene/TerrainLayer.tsx', "from.version === slot.version && !from.border", "from.version === slot.version"],
  fineSum: ['store/farBuild.ts', " && at.sum === sum", ""],
  fineOlder: ['terrain/farTerrain.ts', " || (k.fineOf !== undefined && k.fineOf > version)", ""],
  wallsNear: ['store/useTerrain.ts', "return blocks <= near ? null : ", "return "],
  wallsHold: ['store/useTerrain.ts', "return !!g && performance.now() - g.at < WALLS_GIVE_MS && ", "return !!g || "],
  sameSum: ['terrain/farTerrain.ts', "if (!k || k.sum !== sum) return false", "if (!k) return false"],
  lives: ['lib/terrain/world.ts', "++lives * 2 ** 24", "lives"],
}
export default async (env: any) => {
  const c: any = typeof base === 'function' ? await (base as any)(env) : base
  const m = M[process.env.MUT ?? '']
  const plugin = { name: 'break', enforce: 'pre' as const, transform(code: string, id: string) {
    if (!m || !id.split('?')[0].endsWith('/src/' + m[0])) return null
    if (code.split(m[1]).length !== 2) throw new Error('MUTANT NOT APPLIED ' + process.env.MUT)
    console.log('broken on purpose: ' + process.env.MUT)
    return code.replace(m[1], () => m[2])
  } }
  return { ...c, plugins: [plugin, ...(c.plugins ?? [])] }
}
