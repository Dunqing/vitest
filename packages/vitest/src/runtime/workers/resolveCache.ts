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
import type {
  ResolveCacheEntries,
  ResolveCacheEntry,
  ResolveCacheStats,
} from '../../node/pools/types'
import module from 'node:module'
import { MAX_RESOLVE_CACHE_ENTRIES } from '../../node/pools/types'

let added: ResolveCacheEntries | undefined
let remaining = 0
let mode: 'probe' | 'cache' = 'cache'
let stats: ResolveCacheStats | undefined
const conditionsKeys = new WeakMap<string[], string>()
const importAttributesKeys = new WeakMap<object, string>()

function encodePart(value: string | undefined): string {
  return value === undefined ? '-1:' : `${value.length}:${value}`
}

function getConditionsKey(conditions: string[]): string {
  const cached = conditionsKeys.get(conditions)
  if (cached !== undefined) {
    return cached
  }
  const key = conditions.map(encodePart).join('')
  conditionsKeys.set(conditions, key)
  return key
}

function getImportAttributesKey(importAttributes: object | undefined): string {
  if (!importAttributes) {
    return ''
  }
  const cached = importAttributesKeys.get(importAttributes)
  if (cached !== undefined) {
    return cached
  }
  const entries = Object.entries(importAttributes)
  const type = (importAttributes as { type?: unknown }).type
  const key =
    entries.length === 0
      ? ''
      : entries.length === 1 && typeof type === 'string'
        ? encodePart(type)
        : JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)))
  importAttributesKeys.set(importAttributes, key)
  return key
}

function getResolveCacheKey(
  specifier: string,
  context: {
    parentURL: string | undefined
    conditions: string[]
    importAttributes?: object
  },
): string {
  return `${encodePart(context.parentURL)}${encodePart(specifier)}${encodePart(getConditionsKey(context.conditions))}${encodePart(getImportAttributesKey(context.importAttributes))}`
}

export function installResolveCache(
  entries: ResolveCacheEntries,
  resolveCacheMode: 'probe' | 'cache' = 'cache',
  telemetry = false,
): void {
  if (added || typeof module.registerHooks !== 'function') {
    return
  }
  added = {}
  mode = resolveCacheMode
  stats = telemetry
    ? { probeResolutions: 0, cacheHits: 0, cacheMisses: 0, entriesAdded: 0 }
    : undefined
  remaining = Math.max(0, MAX_RESOLVE_CACHE_ENTRIES - Object.keys(entries).length)
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const key = getResolveCacheKey(specifier, context)
      const hit = mode === 'cache' ? (entries[key] ?? added![key]) : undefined
      if (stats) {
        if (hit) {
          stats.cacheHits++
        } else if (mode === 'cache') {
          stats.cacheMisses++
        } else {
          stats.probeResolutions++
        }
      }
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
        if (stats) {
          stats.entriesAdded++
        }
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

/** The resolver counters since the previous worker response. */
export function takeResolveCacheStats(): ResolveCacheStats | undefined {
  const current = stats
  if (stats) {
    stats = { probeResolutions: 0, cacheHits: 0, cacheMisses: 0, entriesAdded: 0 }
  }
  return current &&
    (current.probeResolutions || current.cacheHits || current.cacheMisses || current.entriesAdded)
    ? current
    : undefined
}
