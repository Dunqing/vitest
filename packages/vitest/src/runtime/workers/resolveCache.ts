// A resolution cache for the modules Node loads in isolated forks,
// shared by a run's workers through one file. The pool preloads this module with
// --import (see `resolveCacheFile` in node/pool.ts), so it also covers the worker
// entry's own static graph.
//
// Why: each isolated fork starts with an empty Node module cache, so it resolves
// Vitest's own runtime and every externalized dependency again: package.json
// lookups, exports maps, stat and realpath calls. Profiles of isolated forks put
// Node's ESM and CommonJS resolution at 10% (VueUse, native-dom) to 18% (VueUse,
// happy-dom) of worker CPU. On top of the shared compile cache (#12135), this
// cache cut VueUse's forks wall time by 3% with native-dom and 9% with happy-dom
// (median of interleaved rounds against an A/A control; Dunqing/native-dom board
// task t844, results/t844-a1.json on coord/perf-2).
//
// Keyed like Node's resolve: parent URL, specifier, conditions and import type.
// A result is cached only when every input it depends on is fixed for the run:
// - it is a file: URL under node_modules with no query or hash, so files a test
//   writes, renames or deletes in the project are never cached, and loaders that
//   return a per-test module (which needs its own URL: a query) are not either;
// - it has a format: on Node 22.23.5, require() resolutions have none, so only imports
//   are cached, and a hit without a format would load a native addon as JavaScript;
// - Module._resolveFilename is the one this worker started with: require() calls
//   it below this hook, so a patch a test installs (module-alias, require hooks)
//   is honored, and its answers don't reach other files.
// Hooks registered later with module.registerHooks run before this one and see
// every call. A module.register() loader registered later runs below it: one
// whose answer for a plain node_modules URL differs per test file needs
// VITEST_RESOLVE_CACHE=0. The pool leaves the cache off with --loader.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import module from 'node:module'
import { dirname } from 'node:path'
// node:timers, not the globals, which a test environment can replace with its window's
import { clearTimeout, setTimeout } from 'node:timers'

type CacheEntry = [url: string, format: string]

const file = process.env.VITEST_INTERNAL_RESOLVE_CACHE
delete process.env.VITEST_INTERNAL_RESOLVE_CACHE

if (file && typeof module.registerHooks === 'function') {
  const internals = module as unknown as { _resolveFilename: unknown }
  const resolveFilename = internals._resolveFilename
  const load = (): Record<string, CacheEntry> => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return {}
    }
  }
  const cache = load()
  let added: Record<string, CacheEntry> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  // Forks are stopped with SIGTERM, which skips 'exit', so new entries are written
  // shortly after the last miss, merged with what other workers wrote meanwhile.
  // A lost race drops entries, never adds wrong ones: every entry holds for the run.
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
      if (internals._resolveFilename !== resolveFilename) {
        return nextResolve(specifier, context)
      }
      const key = `${context.parentURL}\0${specifier}\0${context.conditions}\0${context.importAttributes?.type ?? ''}`
      const hit = cache[key]
      if (hit) {
        return { url: hit[0], format: hit[1], shortCircuit: true }
      }
      const result = nextResolve(specifier, context)
      if (
        typeof result.format === 'string' &&
        result.url.startsWith('file:') &&
        result.url.includes('/node_modules/') &&
        !result.url.includes('?') &&
        !result.url.includes('#') &&
        // a test can install the patch while the call above runs
        internals._resolveFilename === resolveFilename
      ) {
        const entry: CacheEntry = [result.url, result.format]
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
