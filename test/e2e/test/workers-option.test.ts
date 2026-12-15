import { describe, expect, test, vi } from 'vitest'
import * as testUtils from '#test-utils'
import {
  computeDefaultMaxWorkers,
  countFastestCpus,
  parseCpuList,
  parsePerfLevels,
  resolveMaxWorkers,
} from '../../../packages/vitest/src/utils/workers.js'

vi.mock(import('node:os'), async (importOriginal) => {
  const os = await importOriginal()
  const availableParallelism = () => 10
  return { ...os, availableParallelism, default: { ...os.default, availableParallelism } }
})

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
    expect(computeDefaultMaxWorkers(false, 10)).toBe(9)
    expect(computeDefaultMaxWorkers(true, 10)).toBe(5)
  })

  test('default stays on performance cores of a hybrid CPU', () => {
    expect(computeDefaultMaxWorkers(false, 16, 12)).toBe(12)
    expect(computeDefaultMaxWorkers(false, 10, 12)).toBe(9)
    expect(computeDefaultMaxWorkers(false, 2, 1)).toBe(1)
    expect(computeDefaultMaxWorkers(true, 16, 12)).toBe(8)
  })

  test('parsePerfLevels', () => {
    expect(parsePerfLevels('2\n12\n')).toBe(12)
    expect(parsePerfLevels('1\n8\n')).toBeUndefined()
    expect(parsePerfLevels('')).toBeUndefined()
  })

  test('countFastestCpus', () => {
    expect(countFastestCpus([1024, 1024, 446, 446, 446])).toBe(2)
    expect(countFastestCpus([1024, 1024])).toBeUndefined()
    expect(countFastestCpus([])).toBeUndefined()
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
