import type { Context, Span } from '@opentelemetry/api'
import type {
  ContextTestEnvironment,
  WorkerExecuteContext,
  WorkerTestEnvironment,
} from '../../types/worker'
import type { OTELCarrier } from '../../utils/traces'
import type { TestProject } from '../project'
import type { SerializedConfig } from '../types/config'

export interface PoolRunnerInitializer {
  readonly name: string
  createPoolWorker: (options: PoolOptions) => PoolWorker
}

/** Keep probing briefly before enabling the cache for a run. */
export const MAX_RESOLVE_CACHE_PROBES = 2

/** Require enough dependency resolutions to amortize the cache overhead. */
export const MIN_RESOLVE_CACHE_ENTRIES = 64

/** Limit the amount of resolution state sent between workers. */
export const MAX_RESOLVE_CACHE_ENTRIES = 16_384

/** The part of a resolve result that affects the subsequent load. */
export interface ResolveCacheEntry {
  url: string
  format?: string | null
  importAttributes?: Record<string, string | undefined>
}

/** Node resolution results keyed by the complete resolve context. */
export type ResolveCacheEntries = Record<string, ResolveCacheEntry>

export interface ResolveCacheStats {
  probeResolutions: number
  cacheHits: number
  cacheMisses: number
  entriesAdded: number
}

export interface ResolveCacheState {
  entries: ResolveCacheEntries
  mode: 'probe' | 'cache' | 'off'
  probesStarted: number
  probesCompleted: number
  snapshot?: string
  stats?: ResolveCacheStats
}

export interface PoolOptions {
  distPath: string
  project: TestProject
  method: 'run' | 'collect'
  cacheFs?: boolean
  environment: ContextTestEnvironment
  execArgv: string[]
  env: Partial<NodeJS.ProcessEnv>
  /** Shared by the run's isolated workers of the project; see runtime/workers/resolveCache.ts */
  resolveCache?: ResolveCacheState
}

export interface PoolWorker {
  readonly name: string
  readonly reportMemory?: boolean
  readonly cacheFs?: boolean

  on: (event: string, callback: (...args: any[]) => void) => void
  off: (event: string, callback: (...args: any[]) => void) => void
  send: (message: WorkerRequest) => void
  deserialize: (data: unknown) => unknown

  start: () => Promise<void>
  stop: () => Promise<void>

  /**
   * This is called on workers that already satisfy certain constraints:
   * - The task has the same worker name
   * - The task has the same project
   */
  canReuse?: (task: PoolTask) => boolean
}

export interface PoolTask {
  worker: 'forks' | 'threads' | 'vmForks' | 'vmThreads' | (string & {})
  project: TestProject
  isolate: boolean
  /**
   * Custom `process.env`. All tasks in the same project will reference the same object,
   * so modifying it once will modify it for every task.
   */
  env: Partial<NodeJS.ProcessEnv>
  /**
   * Custom `execArgv`. All tasks in the same project will reference the same array,
   * so modifying it once will modify it for every task.
   */
  execArgv: string[]
  context: WorkerExecuteContext
  memoryLimit: number | null
  resolveCache?: ResolveCacheState
}

export interface PoolRunnerOTEL {
  span: Span
  workerContext: Context
  currentContext?: Context
  files: string[]
}

export type WorkerRequest = { __vitest_worker_request__: true } & (
  | {
      type: 'start'
      poolId: number
      workerId: WorkerExecuteContext['workerId'] // Initial worker ID, may change when non-isolated worker runs multiple test files
      options: { reportMemory: boolean; memoryLimit?: number | null }
      context: {
        environment: WorkerTestEnvironment
        config: SerializedConfig
        pool: string
      }
      traces: {
        enabled: boolean
        sdkPath?: string
        otelCarrier?: OTELCarrier
      }
      resolveCache?: string
      resolveCacheMode?: 'probe' | 'cache'
      resolveCacheTelemetry?: boolean
    }
  | {
      type: 'stop'
      otelCarrier?: OTELCarrier
    }
  | {
      type: 'run'
      context: WorkerExecuteContext
      otelCarrier?: OTELCarrier
    }
  | {
      type: 'collect'
      context: WorkerExecuteContext
      otelCarrier?: OTELCarrier
    }
  | { type: 'cancel' }
)

export type WorkerResponse = { __vitest_worker_response__: true } & (
  | { type: 'started'; error?: unknown }
  | {
      type: 'stopped'
      error?: unknown
      resolveCache?: string
      resolveCacheStats?: ResolveCacheStats
    }
  | {
      type: 'testfileFinished'
      usedMemory?: number
      error?: unknown
      resolveCache?: string
      resolveCacheStats?: ResolveCacheStats
    }
)
