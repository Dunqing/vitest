import type { TestModule } from 'vitest/node'
import { expect, test } from 'vitest'
import { runInlineTests } from '../../test-utils'

// Vite resolves the package entry itself; '#letter' inside it only Node resolves
const dependencies = {
  'node_modules/dep-esm/package.json': JSON.stringify({
    name: 'dep-esm',
    type: 'module',
    exports: './a.js',
    imports: { '#letter': './letter-a.js' },
  }),
  'node_modules/dep-esm/a.js': `import data from './data.json' with { type: 'json' }\nimport letter from '#letter'\nexport const which = letter + data.n\n`,
  'node_modules/dep-esm/letter-a.js': `export default 'a'\n`,
  'node_modules/dep-esm/letter-b.js': `export default 'b'\n`,
  'node_modules/dep-esm/data.json': JSON.stringify({ n: 1 }),
  'node_modules/dep-cjs/package.json': JSON.stringify({ name: 'dep-cjs', main: 'index.js' }),
  'node_modules/dep-cjs/index.js': `module.exports = require('./inner') + require('./data.json').n\n`,
  'node_modules/dep-cjs/inner.js': `module.exports = 'cjs'\n`,
  'node_modules/dep-cjs/data.json': JSON.stringify({ n: 2 }),
}

const probe = `
import { which } from 'dep-esm'
import cjs from 'dep-cjs'
import { test } from 'vitest'

test('probe', ({ task }) => {
  task.meta.probe = which + ' ' + cjs
})
`

// after importing, points '#letter' at letter-b.js: a worker that starts later in
// the run resolves it again only if it doesn't get this run's cached result. The
// sequencer runs larger files first, so with one worker this file runs first.
const switcher = `
import { readFileSync, writeFileSync } from 'node:fs'
${probe}
const manifest = new URL('./node_modules/dep-esm/package.json', import.meta.url)
writeFileSync(manifest, readFileSync(manifest, 'utf-8').replace('./letter-a.js', './letter-b.js'))
`

const adaptiveDependencies = Object.fromEntries(
  Array.from({ length: 80 }, (_, index) => {
    const packageName = `dep-adaptive-${index}`
    return [
      [
        `node_modules/${packageName}/package.json`,
        JSON.stringify({
          name: packageName,
          type: 'module',
          exports: './index.js',
          imports: { '#letter': './letter.js' },
        }),
      ],
      [
        `node_modules/${packageName}/index.js`,
        `import letter from '#letter'\nexport const value = letter\n`,
      ],
      [`node_modules/${packageName}/letter.js`, `export default '${index}'\n`],
    ]
  }).flat(),
)

const adaptiveImports = Array.from(
  { length: 80 },
  (_, index) => `import { value as adaptive${index} } from 'dep-adaptive-${index}'`,
).join('\n')
const adaptiveProbe = `
${adaptiveImports}
${probe}
`
const adaptiveSwitcher = `
import { readFileSync, writeFileSync } from 'node:fs'
${adaptiveProbe}
const manifest = new URL('./node_modules/dep-esm/package.json', import.meta.url)
writeFileSync(manifest, readFileSync(manifest, 'utf-8').replace('./letter-a.js', './letter-b.js'))
`

function files(count: number, withSwitcher = false) {
  return {
    ...dependencies,
    ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`probe-${i}.test.js`, probe])),
    ...(withSwitcher ? { 'switcher.test.js': switcher } : {}),
  }
}

function largeFiles(count: number, withSwitcher = false) {
  return {
    ...files(count),
    ...adaptiveDependencies,
    ...Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`probe-${i}.test.js`, adaptiveProbe]),
    ),
    ...(withSwitcher ? { 'switcher.test.js': adaptiveSwitcher } : {}),
  }
}

function probeResults(modules: readonly TestModule[]) {
  const results = modules.flatMap((module) =>
    Array.from(module.children.allTests(), (test) => (test.meta() as { probe?: string }).probe),
  )
  return [...new Set(results)]
}

test('forks: large runs share resolutions', async () => {
  const { stderr, results } = await runInlineTests(largeFiles(16, true), {
    pool: 'forks',
    maxWorkers: 1,
    experimental: { sharedResolveCache: true },
  })

  expect(stderr).toBe('')
  // The first worker crosses the adaptive threshold, so later workers reuse
  // the dependency resolutions from the run's cache.
  expect(probeResults(results)).toEqual(['a1 cjs2'])
})

test('does not enable sharing by default', async () => {
  const { stderr, results } = await runInlineTests(files(16, true), {
    pool: 'forks',
    maxWorkers: 1,
  })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(expect.arrayContaining(['a1 cjs2', 'b1 cjs2']))
})

test('does not enable sharing for short runs', async () => {
  const { stderr, results } = await runInlineTests(files(4, true), {
    pool: 'forks',
    maxWorkers: 1,
    experimental: { sharedResolveCache: true },
  })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(expect.arrayContaining(['a1 cjs2', 'b1 cjs2']))
})

test('a rerun in watch mode resolves again', async () => {
  const result = await runInlineTests(files(2, true), {
    pool: 'forks',
    maxWorkers: 1,
    watch: true,
    experimental: { sharedResolveCache: true },
  })
  expect(probeResults(result.results)).toEqual(expect.arrayContaining(['a1 cjs2', 'b1 cjs2']))

  const file = result.fs.resolveFile('probe-0.test.js')
  const { testModules } = await result.ctx!.runTestSpecifications(
    result.ctx!.getModuleSpecifications(file),
  )
  expect(probeResults(testModules.filter((module) => module.moduleId === file))).toEqual([
    'b1 cjs2',
  ])
})

test('does not bypass a user resolve hook', async () => {
  const preload = encodeURIComponent(`
    import { registerHooks } from 'node:module'
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === '#letter') {
          return {
            url: new URL('./letter-b.js', context.parentURL).href,
            format: 'module',
            shortCircuit: true,
          }
        }
        return nextResolve(specifier, context)
      },
    })
  `)
  const { stderr, results } = await runInlineTests(files(4), {
    pool: 'forks',
    maxWorkers: 1,
    experimental: { sharedResolveCache: true },
    execArgv: [`--import=data:text/javascript,${preload}`],
  })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['b1 cjs2'])
})

test('no shared resolutions when the user adds a preload', async () => {
  const { stderr, results } = await runInlineTests(files(4, true), {
    pool: 'forks',
    maxWorkers: 1,
    experimental: { sharedResolveCache: true },
    execArgv: ['--import=data:text/javascript,'],
  })

  expect(stderr).toBe('')
  // without the cache the workers after the switcher resolve letter-b.js
  expect(probeResults(results)).toEqual(expect.arrayContaining(['a1 cjs2', 'b1 cjs2']))
})

test.for([
  ['threads', { pool: 'threads' }],
  ['isolate: false', { isolate: false }],
  ['vmThreads', { pool: 'vmThreads' }],
] as const)('%s keeps loading dependencies', async ([, config]) => {
  const { stderr, results } = await runInlineTests(files(2), { maxWorkers: 1, ...config })

  expect(stderr).toBe('')
  expect(probeResults(results)).toEqual(['a1 cjs2'])
})
