import { describe, expect, test, vi } from 'vitest'
import * as testUtils from '#test-utils'
import {
  getDefaultMaxWorkers,
  getPerformanceCoreCount,
  parseCpuList,
  resolveMaxWorkers,
} from '../../../packages/vitest/src/utils/workers.js'

const host = vi.hoisted(() => ({
  platform: 'linux' as string,
  sysctl: undefined as string | undefined,
  files: {} as Record<string, string>,
}))

vi.mock(import('node:os'), async (importOriginal) => {
  const os = await importOriginal()
  const availableParallelism = () => 10
  const platform = () => host.platform as NodeJS.Platform
  return {
    ...os,
    availableParallelism,
    platform,
    default: { ...os.default, availableParallelism, platform },
  }
})

vi.mock(import('node:child_process'), async (importOriginal) => {
  const cp = await importOriginal()
  const execFileSync = (() => {
    if (host.sysctl === undefined) {
      throw new Error('sysctl failed')
    }
    return host.sysctl
  }) as typeof cp.execFileSync
  return { ...cp, execFileSync, default: { ...cp.default, execFileSync } }
})

vi.mock(import('node:fs'), async (importOriginal) => {
  const fs = await importOriginal()
  const readFileSync = ((path: string) => {
    if (!(path in host.files)) {
      throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
    }
    return host.files[path]
  }) as typeof fs.readFileSync
  const readdirSync = (() =>
    Object.keys(host.files)
      .map((path) => /^\/sys\/devices\/system\/cpu\/(cpu\d+)\//.exec(path)?.[1])
      .filter(Boolean)) as unknown as typeof fs.readdirSync
  return { ...fs, readFileSync, readdirSync, default: { ...fs.default, readFileSync, readdirSync } }
})

function setHost(
  platform: string,
  options: { sysctl?: string; files?: Record<string, string> } = {},
) {
  host.platform = platform
  host.sysctl = options.sysctl
  host.files = options.files ?? {}
}

function cpuCapacities(...capacities: number[]) {
  return Object.fromEntries(
    capacities.map((capacity, i) => [
      `/sys/devices/system/cpu/cpu${i}/cpu_capacity`,
      `${capacity}\n`,
    ]),
  )
}

describe('workers util', () => {
  test('percent=50% should return 5', () => {
    expect(resolveMaxWorkers('50%')).toBe(5)
  })

  test('percent=-10% should return 1', () => {
    expect(resolveMaxWorkers('-10%')).toBe(1)
  })

  test('percent=110% should return 10', () => {
    expect(resolveMaxWorkers('110%')).toBe(10)
  })

  test('number strings and numbers are returned as is', () => {
    expect(resolveMaxWorkers('3')).toBe(3)
    expect(resolveMaxWorkers(4)).toBe(4)
  })

  test('default leaves one core free, half in watch mode', () => {
    setHost('linux')
    expect(getDefaultMaxWorkers(false)).toBe(9)
    expect(getDefaultMaxWorkers(true)).toBe(5)
  })

  test('default stays on performance cores of a hybrid CPU', () => {
    setHost('darwin', { sysctl: '2\n6\n' })
    expect(getPerformanceCoreCount()).toBe(6)
    expect(getDefaultMaxWorkers(false)).toBe(6)
    expect(getDefaultMaxWorkers(true)).toBe(5)
  })

  test('performance cores above available parallelism keep the default', () => {
    setHost('darwin', { sysctl: '2\n12\n' })
    expect(getDefaultMaxWorkers(false)).toBe(9)
  })

  test('macOS with one core type or no sysctl keeps the default', () => {
    setHost('darwin', { sysctl: '1\n10\n' })
    expect(getPerformanceCoreCount()).toBeUndefined()
    expect(getDefaultMaxWorkers(false)).toBe(9)
    setHost('darwin')
    expect(getPerformanceCoreCount()).toBeUndefined()
    expect(getDefaultMaxWorkers(false)).toBe(9)
  })

  test('linux reads Intel hybrid core PMU', () => {
    setHost('linux', {
      files: { '/sys/devices/cpu_core/cpus': '0-11\n', '/sys/devices/cpu_atom/cpus': '12-19\n' },
    })
    expect(getPerformanceCoreCount()).toBe(12)
    expect(getDefaultMaxWorkers(false)).toBe(9)
    setHost('linux', { files: { '/sys/devices/cpu_core/cpus': '0-3\n' } })
    expect(getDefaultMaxWorkers(false)).toBe(4)
  })

  test('linux reads cpu_capacity of Arm big.LITTLE', () => {
    setHost('linux', { files: cpuCapacities(1024, 1024, 1024, 1024, 446, 446, 446, 446, 446, 446) })
    expect(getPerformanceCoreCount()).toBe(4)
    expect(getDefaultMaxWorkers(false)).toBe(4)
    setHost('linux', { files: cpuCapacities(1024, 1024, 1024, 1024) })
    expect(getPerformanceCoreCount()).toBeUndefined()
  })

  test('other platforms keep the default', () => {
    setHost('win32')
    expect(getPerformanceCoreCount()).toBeUndefined()
    expect(getDefaultMaxWorkers(false)).toBe(9)
  })

  test('parseCpuList', () => {
    expect(parseCpuList('0-7,16-23\n')).toBe(16)
    expect(parseCpuList('3')).toBe(1)
    expect(parseCpuList('')).toBe(0)
  })
})

test.each([
  { pool: 'threads' },
  { poolOption: 'vmThreads' },
  { poolOption: 'forks' },
  { poolOption: 'vmForks' },
] as const)('workers percent argument in $poolOption should not throw error', async ({ pool }) => {
  const { stderr } = await testUtils.runInlineTests(
    { 'basic.test.js': 'test("defined")' },
    { maxWorkers: '100%', pool, globals: true },
  )

  expect(stderr).toBe('')
})
