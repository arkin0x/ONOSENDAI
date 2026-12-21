import base from '../vite.config'
export default async (env: any) => {
  const c: any = typeof base === 'function' ? await (base as any)(env) : base
  return { ...c, root: process.cwd(), test: { ...c.test, setupFiles: [...c.test.setupFiles, './lab/idle.ts'] } }
}
