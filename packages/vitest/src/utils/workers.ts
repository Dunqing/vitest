import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { availableParallelism, platform } from 'node:os'

export function getDefaultMaxWorkers(watch: boolean): number {
  return computeDefaultMaxWorkers(
    watch,
    availableParallelism(),
    watch ? undefined : getPerformanceCoreCount(),
  )
}

export function computeDefaultMaxWorkers(
  watch: boolean,
  count: number,
  performanceCores?: number,
): number {
  if (watch) {
    return Math.max(Math.floor(count / 2), 1)
  }
  // On hybrid CPUs, workers beyond the performance cores run on slower efficiency cores
  return Math.max(Math.min(count - 1, performanceCores ?? count), 1)
}

export function resolveMaxWorkers(value: number | string): number {
  if (typeof value === 'string' && value.trim().endsWith('%')) {
    const count = availableParallelism()
    const byPercentage = Math.round((Number.parseInt(value) / 100) * count)
    return Math.max(1, Math.min(count, byPercentage))
  }
  return Number(value)
}

/**
 * Number of logical CPUs of the fastest core type on a hybrid CPU
 * (Apple silicon, Intel P/E cores, Arm big.LITTLE).
 * Returns `undefined` when all cores are of one type or the type can't be detected.
 */
function getPerformanceCoreCount(): number | undefined {
  try {
    switch (platform()) {
      case 'darwin':
        return getDarwinPerformanceCores()
      case 'linux':
        return getLinuxPerformanceCores()
    }
  } catch {}
  return undefined
}

function getDarwinPerformanceCores(): number | undefined {
  return parsePerfLevels(
    execFileSync('sysctl', ['-n', 'hw.nperflevels', 'hw.perflevel0.logicalcpu'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1000,
    }),
  )
}

export function parsePerfLevels(output: string): number | undefined {
  const [levels, cpus] = output.trim().split('\n').map(Number)
  return levels > 1 && cpus > 0 ? cpus : undefined
}

function getLinuxPerformanceCores(): number | undefined {
  // Intel hybrid CPUs expose one perf PMU per core type
  try {
    const cpus = parseCpuList(readFileSync('/sys/devices/cpu_core/cpus', 'utf8'))
    if (cpus > 0) {
      return cpus
    }
  } catch {}
  // Arm big.LITTLE: cores of the highest capacity
  const capacities = readdirSync('/sys/devices/system/cpu')
    .filter((name) => /^cpu\d+$/.test(name))
    .flatMap((name) => {
      try {
        return [Number(readFileSync(`/sys/devices/system/cpu/${name}/cpu_capacity`, 'utf8'))]
      } catch {
        return []
      }
    })
  return countFastestCpus(capacities)
}

export function countFastestCpus(capacities: number[]): number | undefined {
  const max = Math.max(...capacities)
  const fastest = capacities.filter((capacity) => capacity === max).length
  return fastest > 0 && fastest < capacities.length ? fastest : undefined
}

/** Counts the CPUs in a Linux CPU list such as `0-7,16-23` */
export function parseCpuList(list: string): number {
  return list
    .trim()
    .split(',')
    .filter(Boolean)
    .reduce((count, range) => {
      const [start, end = start] = range.split('-').map(Number)
      return count + end - start + 1
    }, 0)
}
