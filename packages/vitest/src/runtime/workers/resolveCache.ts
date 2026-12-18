// The worker side of the resolution cache that the pool shares between the
// isolated workers of one run (node/pool.ts).
//
// An isolated fork or worker thread starts with an empty Node module cache, so
// it resolves the environment, the setup files and every externalized
// dependency again: package.json lookups, exports maps, stat and realpath
// calls. On Element Web's suite that is about 5,700 resolutions per worker,
// and Node's resolution took 10-13% of worker CPU on Element Web and VueUse
// (Dunqing/native-dom research/t835 on wip/perf-2-t835).
//
// The pool sends the run's entries with the 'start' message. The worker returns
// the entries it added when a file finishes, so the next worker the pool starts
// gets them, and when it stops.
//
// Only file: URLs are kept, and a hit returns the format exactly as the miss
// did: require() resolves without one and leaves it to the loader, which picks
// JSON or a native addon by extension.
import type { ResolveCacheEntries, ResolveCacheEntry } from '../../node/pools/types'
import module from 'node:module'

let added: ResolveCacheEntries | undefined

export function installResolveCache(entries: ResolveCacheEntries): void {
  if (added || typeof module.registerHooks !== 'function') {
    return
  }
  added = {}
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const key = `${context.parentURL}\0${specifier}\0${context.conditions}\0${context.importAttributes?.type ?? ''}`
      const hit = entries[key] ?? added![key]
      if (hit) {
        return hit.length === 2
          ? { url: hit[0], format: hit[1], shortCircuit: true }
          : { url: hit[0], shortCircuit: true }
      }
      const result = nextResolve(specifier, context)
      if (result.url.startsWith('file:')) {
        const entry: ResolveCacheEntry =
          typeof result.format === 'string' ? [result.url, result.format] : [result.url]
        added![key] = entry
      }
      return result
    },
  })
}

/** The entries this worker added since it installed the cache. */
export function takeResolveCacheEntries(): ResolveCacheEntries | undefined {
  const entries = added
  added = entries && {}
  return entries && Object.keys(entries).length ? entries : undefined
}
