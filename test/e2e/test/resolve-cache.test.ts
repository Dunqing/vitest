import type { TestModule } from 'vitest/node'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { runInlineTests } from '../../test-utils'

// Isolated forks share Node's resolution results through a file in the project's
// tmpDir (runtime/workers/resolveCache.ts). `helper` is externalized, so the
// import() and require() calls it makes resolve through Node in the worker.
const packages = {
  'node_modules/helper/package.json': JSON.stringify({
    name: 'helper',
    exports: { '.': './index.mjs', './require': './require.cjs' },
  }),
  'node_modules/helper/index.mjs': `export default async (id) => (await import(id)).default`,
  'node_modules/helper/require.cjs': `module.exports = (id) => require(id)`,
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
    .filter((file) => /^resolve-cache(-\d+)?\.json$/.test(file))
    .flatMap((file) =>
      Object.values<[string, string]>(JSON.parse(readFileSync(join(tmpDir, file), 'utf8'))),
    )
}

test('isolated forks share node_modules resolutions', async () => {
  const result = await runInlineTests(
    {
      ...packages,
      'a.test.js': probe('a', `task.meta.value = await load('inner')`),
      'b.test.js': probe('b', `task.meta.value = await load('inner')`),
    },
    { pool: 'forks', maxWorkers: 1, watch: true },
  )

  expect(result.stderr).toBe('')
  expect(probeResults(result.results)).toEqual(['default', 'default'])
  const urls = cacheEntries(result.ctx!.projects[0].tmpDir).map(([url]) => url)
  expect(urls.some((url) => url.endsWith('/node_modules/inner/default.cjs'))).toBe(true)
  // only results under node_modules
  expect(urls.filter((url) => !url.includes('/node_modules/'))).toEqual([])
})

test('each project resolves with its own conditions', async () => {
  const { stderr, results } = await runInlineTests({
    ...packages,
    'vitest.config.js': `export default {
      test: {
        pool: 'forks',
        maxWorkers: 1,
        projects: [
          { test: { name: 'custom', execArgv: ['--conditions=custom'], include: ['custom.test.js'] } },
          { test: { name: 'default', include: ['default.test.js'] } },
        ],
      },
    }`,
    'custom.test.js': probe('custom', `task.meta.value = await load('inner')`),
    'default.test.js': probe('default', `task.meta.value = await load('inner')`),
  })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['custom', 'default'])
})

test('a test that patches Module._resolveFilename gets its own answers, and other files do not', async () => {
  // whichever file runs first, a shared answer would fail the other one
  const requireInner = (patch: boolean) => `
  const { default: Module } = await import('node:module')
  const { default: load } = await import('helper/require')
  const original = Module._resolveFilename
  ${patch ? '' : '// '}Module._resolveFilename = function (request, ...rest) { return original.call(this, request === 'inner' ? 'inner-alias' : request, ...rest) }
  try {
    task.meta.value = load('inner')
  } finally {
    Module._resolveFilename = original
  }`
  const { stderr, results } = await runInlineTests(
    {
      ...packages,
      'patched.test.js': probe('patched', requireInner(true)),
      'plain.test.js': probe('plain', requireInner(false)),
    },
    { pool: 'forks', maxWorkers: 1 },
  )

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['alias', 'default'])
})

test('files a test writes outside node_modules are resolved again in every file', async () => {
  // each file gives gen/x.js its own module format; a shared answer would load one as the other
  const writeGen = (type: string, source: string) => `
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const dir = join(import.meta.dirname, 'gen')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: '${type}' }))
  writeFileSync(join(dir, 'x.js'), ${JSON.stringify(source)})
  task.meta.value = await load(pathToFileURL(join(dir, 'x.js')).href)`
  const { stderr, results } = await runInlineTests(
    {
      ...packages,
      'esm.test.js': probe('esm', writeGen('module', `export default 'esm'`)),
      'cjs.test.js': probe('cjs', writeGen('commonjs', `module.exports = 'cjs'`)),
    },
    { pool: 'forks', maxWorkers: 1 },
  )

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['cjs', 'esm'])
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
  // vi.mock replaces the test's import; a dependency's own import() still gets the module
  task.meta.value = (inner === 'default' ? 'real' : 'mocked') + ',' + (await load('inner'))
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
      'a.test.js': probe('a', `task.meta.value = await load('inner')`),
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
  const files = cacheEntries(result.ctx!.projects[0].tmpDir).map(([url]) => url.split('/').pop())
  expect(files).not.toContain('default.cjs')
})

test.for([
  ['VITEST_RESOLVE_CACHE=0', { env: { VITEST_RESOLVE_CACHE: '0' } }],
  ['isolate: false', { isolate: false }],
  ['threads', { pool: 'threads' }],
  ['vmThreads', { pool: 'vmThreads' }],
  [
    '--experimental-loader',
    { execArgv: ['--experimental-loader', 'data:text/javascript,export {}'] },
  ],
] as const)('%s keeps the resolution cache off', async ([, config]) => {
  const result = await runInlineTests(
    {
      ...packages,
      'a.test.js': probe('a', `task.meta.value = await load('inner')`),
    },
    { pool: 'forks', maxWorkers: 1, watch: true, ...config },
  )

  expect(probeResults(result.results)).toEqual(['default'])
  expect(cacheEntries(result.ctx!.projects[0].tmpDir)).toEqual([])
})
