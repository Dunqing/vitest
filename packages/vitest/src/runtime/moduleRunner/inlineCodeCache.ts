// PROTOTYPE (wip/perf-2-t553, not for upstream as is): on-disk V8 code cache
// for modules the module runner inlines in non-vm pools.
//
// Each isolated worker compiles every inlined module (test files, sources,
// inlined deps) from scratch. Node's compile cache only covers modules Node
// loads itself, so this keeps `vm.Script` cached data next to it: enabled only
// while Node's compile cache is (so it follows NODE_COMPILE_CACHE, the
// automatic Linux forks cache from pool.ts, NODE_DISABLE_COMPILE_CACHE, and the
// v8-coverage opt-out), in `<compile cache dir>/vitest-inline/`.
// Entries are keyed by a hash of the wrapped code and filename; V8 itself
// rejects data produced by another V8 version or flag set.
// `VITEST_INLINE_CODE_CACHE=0` turns it off (for A/B measurement).
import type { ScriptOptions } from 'node:vm'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import Module from 'node:module'
import { join } from 'node:path'
import vm from 'node:vm'

let directory: string | null | undefined
const minSize = Number(process.env.VITEST_INLINE_CODE_CACHE_MIN || 0)
const sizeLog = process.env.VITEST_INLINE_CODE_CACHE_SIZES

function getDirectory(): string | null {
  if (directory === undefined) {
    directory = null
    if (process.env.VITEST_INLINE_CODE_CACHE !== '0') {
      const base = Module.getCompileCacheDir?.()
      if (base) {
        directory = join(base, 'vitest-inline')
        try {
          mkdirSync(directory, { recursive: true })
        } catch {
          directory = null
        }
      }
    }
  }
  return directory
}

const pending: [vm.Script, string][] = []
let flushScheduled = false

function flush() {
  flushScheduled = false
  for (const [script, file] of pending.splice(0)) {
    try {
      const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
      writeFileSync(tmp, script.createCachedData())
      renameSync(tmp, file)
    } catch {}
  }
}

export function flushInlineCodeCache(): void {
  if (pending.length) {
    flush()
  }
}

export function runInThisContextCached(
  code: string,
  options: ScriptOptions & { filename: string },
): any {
  const dir = getDirectory()
  if (sizeLog) {
    try {
      appendFileSync(sizeLog, `${code.length}\n`)
    } catch {}
  }
  if (!dir || code.length < minSize) {
    return vm.runInThisContext(code, options)
  }
  const key = createHash('sha1').update(options.filename).update('\0').update(code).digest('hex')
  const file = join(dir, key)
  let cachedData: Buffer | undefined
  try {
    cachedData = readFileSync(file)
  } catch {}
  const script = new vm.Script(code, { ...options, cachedData })
  if (!cachedData || script.cachedDataRejected) {
    // produced on a later timer turn, after the module evaluated, so the
    // functions it compiled lazily while evaluating are included
    pending.push([script, file])
    if (!flushScheduled) {
      flushScheduled = true
      setTimeout(flush, 0).unref?.()
    }
  }
  return script.runInThisContext()
}
