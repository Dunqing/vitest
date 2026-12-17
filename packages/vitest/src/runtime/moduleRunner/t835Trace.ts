// Research instrumentation (Dunqing/native-dom board task t835): records, per
// test file, what the module runner loaded and how long each step took. Off
// unless VITEST_T835_TRACE names an output directory; every hook is a single
// boolean check when off.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
// node:timers, not the globals, which a test environment can replace with its window's
import { clearTimeout, setTimeout } from 'node:timers'
import { threadId } from 'node:worker_threads'

// /home/user/t835/switch.json ({ "trace": dir, "prof": dir }) also turns it on,
// for pools whose workers don't inherit the harness's environment.
export const t835Switch: { trace?: string; prof?: string } = (() => {
  try {
    return JSON.parse(readFileSync('/home/user/t835/switch.json', 'utf8'))
  } catch {
    return {}
  }
})()
const dir = process.env.VITEST_T835_TRACE || t835Switch.trace
export const t835Enabled: boolean = !!dir
export const t835Now: () => number = performance.now.bind(performance)

type Row = (string | number)[]

interface FileTrace {
  file: string
  // [id, source, bytes, wallMs, readMs]
  fetch: Row[]
  // [id, bytes, wrapMs, compileMs, scriptCacheHit (0/1)]
  inline: Row[]
  // [id, wallMs]
  external: Row[]
  resolveCount: number
  resolveMs: number
  start: number
}

let current: FileTrace | undefined
let flushedNodeTiming = false
let getFile: () => string | undefined = () => undefined

export function t835SetFileGetter(fn: () => string | undefined): void {
  getFile = fn
}

let timer: ReturnType<typeof setTimeout> | undefined

function trace(): FileTrace {
  const file = getFile() ?? '<none>'
  // pools terminate worker threads without an 'exit' event, so records are also
  // written 100 ms after the last one; a file can then span several rows
  if (timer) {
    clearTimeout(timer)
  }
  timer = setTimeout(t835Flush, 100)
  timer.unref()
  if (!current || current.file !== file) {
    t835Flush()
    current = {
      file,
      fetch: [],
      inline: [],
      external: [],
      resolveCount: 0,
      resolveMs: 0,
      start: t835Now(),
    }
  }
  return current
}

export function t835Fetch(
  id: string,
  source: string,
  bytes: number,
  wallMs: number,
  readMs: number,
): void {
  trace().fetch.push([id, source, bytes, round(wallMs), round(readMs)])
}

export function t835Inline(
  id: string,
  bytes: number,
  wrapMs: number,
  compileMs: number,
  hit: boolean,
): void {
  trace().inline.push([id, bytes, round(wrapMs), round(compileMs), hit ? 1 : 0])
}

export function t835External(id: string, wallMs: number): void {
  trace().external.push([id, round(wallMs)])
}

export function t835Resolve(wallMs: number): void {
  const t = trace()
  t.resolveCount++
  t.resolveMs += wallMs
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function t835Flush(): void {
  if (!dir || !current) {
    return
  }
  const t = current
  current = undefined
  const out: Record<string, unknown> = {
    pid: `${process.pid}-${threadId}`,
    file: t.file,
    start: round(t.start),
    end: round(t835Now()),
    resolveCount: t.resolveCount,
    resolveMs: round(t.resolveMs),
    fetch: t.fetch,
    inline: t.inline,
    external: t.external,
  }
  if (!flushedNodeTiming) {
    flushedNodeTiming = true
    out.nodeTiming = performance.nodeTiming.toJSON()
  }
  mkdirSync(dir, { recursive: true })
  appendFileSync(`${dir}/${process.pid}-${threadId}.jsonl`, `${JSON.stringify(out)}\n`)
}

if (dir) {
  process.on('exit', t835Flush)
}
