// The worker side of the resolution cache that the pool shares between the
// isolated workers of one run (node/pool.ts).
//
// An isolated fork or worker thread starts with an empty Node module cache, so
// it resolves every externalized dependency again: package.json lookups, exports
// maps, stat and realpath calls. On Element Web's suite that is about 5,700
// resolutions per worker, and Node's resolution took 10-13% of worker CPU on
// Element Web and VueUse
// (Dunqing/native-dom research/t835 on wip/perf-2-t835).
//
// The pool sends the run's entries with the 'start' message. The worker returns
// the entries it added when a file finishes, so the next worker the pool starts
// gets them, and when it stops.
//
// Only file: URLs under node_modules are kept. A hit returns the resolution
// result exactly as the miss did, including the format and import attributes.
import type { ResolveCacheEntries, ResolveCacheEntry } from '../../node/pools/types'
import module from 'node:module'
import { MAX_RESOLVE_CACHE_ENTRIES } from '../../node/pools/types'

let added: ResolveCacheEntries | undefined
let remaining = 0

function getResolveCacheKey(
  specifier: string,
  context: { parentURL: string | undefined; conditions: string[]; importAttributes: object },
): string {
  return JSON.stringify([
    context.parentURL ?? null,
    specifier,
    context.conditions,
    context.importAttributes,
  ])
}

export function installResolveCache(entries: ResolveCacheEntries): void {
  if (added || typeof module.registerHooks !== 'function') {
    return
  }
  added = {}
  remaining = Math.max(0, MAX_RESOLVE_CACHE_ENTRIES - Object.keys(entries).length)
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const key = getResolveCacheKey(specifier, context)
      const hit = entries[key] ?? added![key]
      if (hit) {
        return { ...hit, shortCircuit: true }
      }
      const result = nextResolve(specifier, context)
      if (
        remaining > 0 &&
        result.url.startsWith('file:') &&
        result.url.includes('/node_modules/')
      ) {
        const entry: ResolveCacheEntry = {
          url: result.url,
          format: result.format,
          importAttributes: result.importAttributes,
        }
        added![key] = entry
        remaining--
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
