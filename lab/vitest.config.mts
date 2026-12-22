import base from '../vite.config'
import { readFileSync } from 'node:fs'
const mode = process.env.LAB_MODE
export default async (env: any) => {
  const c: any = typeof base === 'function' ? await (base as any)(env) : base
  return { ...c, root: process.cwd(), test: { ...c.test, exclude: ['**/node_modules/**', 'lab/**', ...(mode === 'quiet' ? readFileSync('lab/browser.txt', 'utf8').trim().split('\n') : [])], setupFiles: [...(mode === 'quiet' ? ['./src/test/quietClock.ts'] : []), ...c.test.setupFiles, './lab/idle.ts'] } }
}
