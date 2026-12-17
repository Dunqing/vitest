import type { TestModule } from 'vitest/node'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { runInlineTests } from '../../test-utils'

// Isolated workers share Node's resolution results through a file in the project's
// tmpDir (runtime/workers/resolveCache.ts). These fixtures load dependencies through
// Node: `helper` is externalized, and its require() calls resolve in the worker.
const packages = {
  'node_modules/helper/package.json': JSON.stringify({ name: 'helper', main: 'index.cjs' }),
  'node_modules/helper/index.cjs': `module.exports = (id) => require(id)`,
  'node_modules/inner/package.json': JSON.stringify({
    name: 'inner',
    exports: { custom: './custom.cjs', default: './default.cjs' },
  }),
  'node_modules/inner/custom.cjs': `module.exports = 'custom'`,
  'node_modules/inner/default.cjs': `module.exports = 'default'`,
  'node_modules/inner/v2.cjs': `module.exports = 'v2'`,
  'node_modules/inner-alias/package.json': JSON.stringify({
    name: 'inner-alias',
    main: 'index.cjs',
  }),
  'node_modules/inner-alias/index.cjs': `module.exports = 'alias'`,
}

// a worker writes its new entries 200 ms after its last miss
const hold = `await new Promise((resolve) => setTimeout(resolve, 400))`

function probe(name: string, body: string) {
  return `
import load from 'helper'
import { test } from 'vitest'

test('${name}', async ({ task }) => {
  ${body}
  ${hold}
})
`
}

function probeResults(modules: readonly TestModule[]) {
  return modules
    .flatMap((module) =>
      Array.from(module.children.allTests(), (test) => (test.meta() as { value?: string }).value),
    )
    .sort()
}

function cacheEntries(tmpDir: string): [string, string][] {
  if (!existsSync(tmpDir)) {
    return []
  }
  return readdirSync(tmpDir)
    .filter((file) => /^resolve-cache-\d+\.json$/.test(file))
    .flatMap((file) =>
      Object.values<[string, string]>(JSON.parse(readFileSync(join(tmpDir, file), 'utf8'))),
    )
}

test.for(['forks', 'threads'] as const)(
  '%s workers share node_modules resolutions',
  async (pool) => {
    const result = await runInlineTests(
      {
        ...packages,
        'a.test.js': probe('a', `task.meta.value = load('inner')`),
        'b.test.js': probe('b', `task.meta.value = load('inner')`),
      },
      { pool, maxWorkers: 1, watch: true },
    )

    expect(result.stderr).toBe('')
    expect(probeResults(result.results)).toEqual(['default', 'default'])
    const urls = cacheEntries(result.ctx!.projects[0].tmpDir).map(([url]) => url)
    expect(urls.some((url) => url.endsWith('/node_modules/inner/default.cjs'))).toBe(true)
    // only results under node_modules
    expect(urls.filter((url) => !url.includes('/node_modules/'))).toEqual([])
  },
)

test('each project resolves with its own conditions', async () => {
  const { stderr, results } = await runInlineTests({
    ...packages,
    'vitest.config.js': `export default {
      test: {
        maxWorkers: 1,
        projects: [
          { test: { name: 'custom', execArgv: ['--conditions=custom'], include: ['custom.test.js'] } },
          { test: { name: 'default', include: ['default.test.js'] } },
        ],
      },
    }`,
    'custom.test.js': probe('custom', `task.meta.value = load('inner')`),
    'default.test.js': probe('default', `task.meta.value = load('inner')`),
  })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['custom', 'default'])
})

test('a test that patches Module._resolveFilename gets its own answers, and other files do not', async () => {
  // whichever file runs first, a cached answer would fail the other one
  const { stderr, results } = await runInlineTests(
    {
      ...packages,
      'patched.test.js': probe(
        'patched',
        `
  const { default: Module } = await import('node:module')
  const original = Module._resolveFilename
  Module._resolveFilename = function (request, ...rest) {
    return original.call(this, request === 'inner' ? 'inner-alias' : request, ...rest)
  }
  try {
    task.meta.value = load('inner')
  } finally {
    Module._resolveFilename = original
  }`,
      ),
      'plain.test.js': probe('plain', `task.meta.value = load('inner')`),
    },
    { pool: 'forks', maxWorkers: 1 },
  )

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['alias', 'default'])
})

test('files a test writes outside node_modules are resolved again in every file', async () => {
  // each file points gen/ at its own main and removes the other's
  const writeGen = (name: string, other: string) => `
  const { mkdirSync, rmSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const dir = join(import.meta.dirname, 'gen')
  mkdirSync(dir, { recursive: true })
  rmSync(join(dir, '${other}.cjs'), { force: true })
  writeFileSync(join(dir, '${name}.cjs'), "module.exports = '${name}'")
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ main: '${name}.cjs' }))
  task.meta.value = load(dir)`
  const { stderr, results } = await runInlineTests(
    {
      ...packages,
      'a.test.js': probe('a', writeGen('a', 'b')),
      'b.test.js': probe('b', writeGen('b', 'a')),
    },
    { pool: 'forks', maxWorkers: 1 },
  )

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['a', 'b'])
})

test.for([
  ['module runner', {}],
  ['native runner', { experimental: { viteModuleRunner: false } }],
] as const)('vi.mock in one file does not reach another (%s)', async ([, config]) => {
  const { stderr, results } = await runInlineTests(
    {
      ...packages,
      'mocked.test.js': `
import inner from 'inner'
import load from 'helper'
import { test, vi } from 'vitest'

vi.mock('inner', () => ({ default: 'mocked' }))

test('mocked', async ({ task }) => {
  // vi.mock replaces the test's import; a dependency's require() still gets the module
  task.meta.value = inner + ',' + load('inner')
  ${hold}
})
`,
      'plain.test.js': `
import inner from 'inner'
import { test } from 'vitest'

test('plain', async ({ task }) => {
  task.meta.value = inner
  ${hold}
})
`,
    },
    { pool: 'forks', maxWorkers: 1, ...config },
  )

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['default', 'mocked,default'])
})

test('a watch-mode rerun resolves again', async () => {
  const result = await runInlineTests(
    {
      ...packages,
      'a.test.js': probe('a', `task.meta.value = load('inner')`),
    },
    { pool: 'forks', maxWorkers: 1, watch: true },
  )
  expect(probeResults(result.results)).toEqual(['default'])

  // a dependency updated between runs
  const inner = result.fs.resolveFile('node_modules/inner')
  writeFileSync(join(inner, 'package.json'), JSON.stringify({ name: 'inner', exports: './v2.cjs' }))
  rmSync(join(inner, 'default.cjs'))

  const file = result.fs.resolveFile('a.test.js')
  const { testModules } = await result.ctx!.runTestSpecifications(
    result.ctx!.getModuleSpecifications(file),
  )
  expect(probeResults(testModules)).toEqual(['v2'])
  expect(
    cacheEntries(result.ctx!.projects[0].tmpDir).map(([url]) =>
      url.slice(url.lastIndexOf('/') + 1),
    ),
  ).not.toContain('default.cjs')
})

test.for([
  ['VITEST_RESOLVE_CACHE=0', { env: { VITEST_RESOLVE_CACHE: '0' } }],
  ['isolate: false', { isolate: false }],
  ['vmThreads', { pool: 'vmThreads' }],
  [
    '--experimental-loader',
    { execArgv: ['--experimental-loader', 'data:text/javascript,export {}'] },
  ],
] as const)('%s keeps the resolution cache off', async ([, config]) => {
  const result = await runInlineTests(
    {
      ...packages,
      'a.test.js': probe('a', `task.meta.value = load('inner')`),
    },
    { pool: 'forks', maxWorkers: 1, watch: true, ...config },
  )

  expect(probeResults(result.results)).toEqual(['default'])
  expect(cacheEntries(result.ctx!.projects[0].tmpDir)).toEqual([])
})
