// PROTOTYPE (Dunqing/native-dom board task t835, wip/perf-2-t835-p3-resolve-cache):
// a resolution cache for the modules Node loads in isolated forks, shared by the
// run's workers through one file.
//
// Why: each isolated fork or worker thread starts with an empty Node module cache, so it resolves
// Vitest's own runtime imports and every externalized dependency's imports again:
// package.json lookups, exports maps, stat and realpath calls. t835 Phase 1
// profiles put Node's ESM and CommonJS resolution at 10-21% of fork CPU
// (VueUse, native-dom 10.2%, happy-dom 17.5%; see results/t835-a1.json).
//
// Preloaded with --import (the pool adds it to the workers' execArgv), so it
// also covers the worker entry's static graph. Results are keyed like Node's
// resolve: parent URL, specifier, conditions and the import type. Only file:
// results are kept. The file is per run (the pool picks a fresh path), so a
// later run never sees a stale result; within a run node_modules don't change.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import module from 'node:module'
import { dirname } from 'node:path'
// node:timers, not the globals, which a test environment can replace with its window's
import { clearTimeout, setTimeout } from 'node:timers'

const file = process.env.VITEST_INTERNAL_RESOLVE_CACHE
if (file && typeof module.registerHooks === 'function') {
  delete process.env.VITEST_INTERNAL_RESOLVE_CACHE
  const load = (): Record<string, [string, string]> => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return {}
    }
  }
  const cache = load()
  let added: Record<string, [string, string]> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  // Forks are stopped with SIGTERM, which skips 'exit', so new entries are written
  // shortly after the last miss, merged with what other workers wrote meanwhile.
  const persist = () => {
    timer = undefined
    if (!added) {
      return
    }
    const merged = Object.assign(load(), added)
    added = undefined
    try {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}`
      writeFileSync(tmp, JSON.stringify(merged))
      renameSync(tmp, file)
    } catch {}
  }
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const key = `${context.parentURL}\0${specifier}\0${context.conditions}\0${context.importAttributes?.type ?? ''}`
      const hit = cache[key]
      if (hit) {
        return { url: hit[0], format: hit[1], shortCircuit: true }
      }
      const result = nextResolve(specifier, context)
      // only results with a known format: a native addon's require() resolves with
      // no format, and a cached hit without one would be loaded as JavaScript
      if (result.url.startsWith('file:') && typeof result.format === 'string') {
        const entry: [string, string] = [result.url, result.format]
        cache[key] = entry
        ;(added ??= {})[key] = entry
        if (timer) {
          clearTimeout(timer)
        }
        timer = setTimeout(persist, 200)
        timer.unref()
      }
      return result
    },
  })
  process.on('exit', persist)
}
