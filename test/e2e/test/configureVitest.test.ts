import type { ViteUserConfig } from 'vitest/config'
import type { TestProject, TestUserConfig, VitestOptions } from 'vitest/node'
import { playwright } from '@vitest/browser-playwright'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createVitest } from 'vitest/node'

async function vitest(
  cliOptions: TestUserConfig,
  configValue: TestUserConfig = {},
  viteConfig: ViteUserConfig = {},
  vitestOptions: VitestOptions = {},
) {
  const vitest = await createVitest(
    'test',
    { ...cliOptions, config: false, watch: false },
    { ...viteConfig, test: configValue as any },
    vitestOptions,
  )
  onTestFinished(() => vitest.close())
  return vitest
}

test('can change global configuration', async () => {
  const v = await vitest(
    {},
    {},
    {
      plugins: [
        {
          name: 'test',
          configureVitest({ vitest }) {
            vitest.config.coverage.enabled = true
            vitest.config.coverage.exclude = ['**/*']
            vitest.config.setupFiles.push('test/setup.ts')
          },
        },
      ],
    },
  )
  expect(v.config.coverage.enabled).toBe(true)
  expect(v.config.coverage.exclude).toEqual(['**/*'])
  // setup is not resolved
  expect(v.config.setupFiles).toEqual(['test/setup.ts'])
})

test('can change the project and the global configurations', async () => {
  const v = await vitest(
    {},
    {
      projects: [
        {
          plugins: [
            {
              name: 'test',
              configureVitest({ vitest, project }) {
                vitest.config.setupFiles.push('test/setup.ts')
                project.config.setupFiles.push('test/project-setup.ts')
              },
            },
          ],
        },
      ],
    },
  )

  expect(v.config.setupFiles).toEqual(['test/setup.ts'])
  const rootProject = v.getRootProject()

  expect(v.projects).toHaveLength(1)

  const project = v.projects[0]
  expect(project).not.toBe(rootProject)
  expect(project.config.setupFiles).toEqual(['test/project-setup.ts'])
})

test('plugin is not called if the project is filtered out', async () => {
  const { projects } = await vitest(
    {
      project: 'project-2',
    },
    {
      projects: [
        {
          test: {
            name: 'project-1',
          },
          plugins: [
            {
              name: 'test',
              configureVitest() {
                expect.unreachable()
              },
            },
          ],
        },
        {
          test: {
            name: 'project-2',
          },
        },
      ],
    },
  )
  expect(projects).toHaveLength(1)
  expect(projects[0].name).toBe('project-2')
})

test('can inject the plugin', async () => {
  let newWorkspace: TestProject[] = []
  const v = await vitest(
    {},
    {},
    {
      plugins: [
        {
          name: 'test',
          async configureVitest({ injectTestProjects }) {
            newWorkspace = await injectTestProjects({
              test: {
                name: 'project-1',
              },
            })
          },
        },
      ],
    },
  )
  expect(v.projects).toHaveLength(2)
  // the default project that called configureVitest
  expect(v.projects[0].name).toBe('')
  expect(v.projects[1].name).toBe('project-1')

  expect(newWorkspace).toHaveLength(1)
  expect(newWorkspace[0].name).toBe('project-1')
})

test('injected plugin is filtered by the --project filter', async () => {
  let newWorkspace: TestProject[] = []
  const { projects } = await vitest({
    project: 'project-1',
    projects: [
      {
        test: {
          name: 'project-1',
        },
        plugins: [
          {
            name: 'test',
            async configureVitest({ injectTestProjects }) {
              newWorkspace = await injectTestProjects({
                test: {
                  name: 'project-2',
                },
              })
            },
          },
        ],
      },
    ],
  })
  expect(projects).toHaveLength(1)
  expect(projects[0].name).toBe('project-1')

  expect(newWorkspace).toHaveLength(0)
})

test("injected plugin is not filtered by the --project filter when it's overridden", async () => {
  let newWorkspace: TestProject[] = []
  const { projects } = await vitest({
    project: 'project-1',
    projects: [
      {
        test: {
          name: 'project-1',
        },
        plugins: [
          {
            name: 'test',
            async configureVitest({ vitest, injectTestProjects }) {
              vitest.config.project.push('project-2')
              newWorkspace = await injectTestProjects({
                test: {
                  name: 'project-2',
                },
              })
            },
          },
        ],
      },
    ],
  })
  expect(projects).toHaveLength(2)
  expect(projects[0].name).toBe('project-1')
  expect(projects[1].name).toBe('project-2')

  expect(newWorkspace).toHaveLength(1)
  expect(newWorkspace[0].name).toBe('project-2')
})

test('adding a plugin with existing name throws and error', async () => {
  await expect(() =>
    throws({
      projects: [
        {
          test: {
            name: 'project-1',
          },
          plugins: [
            {
              name: 'test',
              async configureVitest({ injectTestProjects }) {
                await injectTestProjects({
                  test: {
                    name: 'project-1',
                  },
                })
              },
            },
          ],
        },
      ],
    }),
  ).rejects.toThrow(
    'Project name "project-1" is not unique. All projects should have unique names. Make sure your configuration is correct.',
  )

  await expect(() =>
    throws({
      projects: [
        {
          plugins: [
            {
              name: 'test',
              async configureVitest({ injectTestProjects }) {
                await injectTestProjects({
                  test: {
                    name: 'project-1',
                  },
                })
                await injectTestProjects({
                  test: {
                    name: 'project-1',
                  },
                })
              },
            },
          ],
        },
      ],
    }),
  ).rejects.toThrow(
    'Project name "project-1" is not unique. All projects should have unique names. Make sure your configuration is correct.',
  )

  await expect(() =>
    throws({
      projects: [
        {
          plugins: [
            {
              name: 'test',
              async configureVitest({ injectTestProjects }) {
                await injectTestProjects([
                  {
                    test: {
                      name: 'project-1',
                    },
                  },
                  {
                    test: {
                      name: 'project-1',
                    },
                  },
                ])
              },
            },
          ],
        },
      ],
    }),
  ).rejects.toThrow(
    'Project name "project-1" is not unique. All projects should have unique names. Make sure your configuration is correct.',
  )
})

test('can access browser.instances[].browser', async () => {
  const names: { browser: string; project: string }[] = []

  await vitest(
    {},
    {
      name: 'custom-project-name',
      browser: {
        enabled: true,
        provider: playwright(),
        instances: [
          { browser: 'chromium', name: 'custom-name-for-chromium-browser' },
          { browser: 'webkit', name: 'custom-name-for-webkit-browser' },
          { browser: 'firefox', name: 'custom-name-for-firefox-browser' },
        ],
      },
    },
    {
      plugins: [
        {
          name: 'test',
          configureVitest(context) {
            names.push({
              browser: context.project.config.browser.name,
              project: context.project.name,
            })
          },
        },
      ],
    },
  )

  expect(names).toMatchInlineSnapshot(`
    [
      {
        "browser": "chromium",
        "project": "custom-name-for-chromium-browser",
      },
      {
        "browser": "webkit",
        "project": "custom-name-for-webkit-browser",
      },
      {
        "browser": "firefox",
        "project": "custom-name-for-firefox-browser",
      },
    ]
  `)
})

test("can access project's browser.instances[].browser", async () => {
  const names: { browser: string; project: string }[] = []

  await vitest(
    {},
    {
      projects: [
        {
          plugins: [
            {
              name: 'test',
              configureVitest(context) {
                names.push({
                  browser: context.project.config.browser.name,
                  project: context.project.name,
                })
              },
            },
          ],
          test: {
            name: 'custom-project-name',
            browser: {
              enabled: true,
              provider: playwright(),
              instances: [
                { browser: 'chromium', name: 'custom-name-for-chromium-browser' },
                { browser: 'webkit', name: 'custom-name-for-webkit-browser' },
                { browser: 'firefox', name: 'custom-name-for-firefox-browser' },
              ],
            },
          },
        },
      ],
    },
  )

  expect(names).toMatchInlineSnapshot(`
    [
      {
        "browser": "chromium",
        "project": "custom-name-for-chromium-browser",
      },
      {
        "browser": "webkit",
        "project": "custom-name-for-webkit-browser",
      },
      {
        "browser": "firefox",
        "project": "custom-name-for-firefox-browser",
      },
    ]
  `)
})

test('providedOptions tells a user-set maxWorkers from the default', async () => {
  async function provided(
    cliOptions: TestUserConfig,
    configValue: TestUserConfig = {},
    env: Record<string, string> = {},
  ) {
    vi.stubEnv('VITEST_MAX_WORKERS', '')
    for (const [name, value] of Object.entries(env)) {
      vi.stubEnv(name, value)
    }
    const seen: Record<string, boolean> = {}
    const plugin = {
      name: 'record-provided-options',
      configureVitest({ project }: { project: TestProject }) {
        seen[project.name || 'root'] = project.config.providedOptions.maxWorkers
      },
    }
    try {
      await vitest(cliOptions, configValue, { plugins: [plugin] })
    } finally {
      vi.unstubAllEnvs()
    }
    return seen
  }

  expect(await provided({})).toEqual({ root: false })
  expect(await provided({ maxWorkers: 2 })).toEqual({ root: true })
  expect(await provided({}, { maxWorkers: 2 })).toEqual({ root: true })
  expect(await provided({}, {}, { VITEST_MAX_WORKERS: '2' })).toEqual({ root: true })

  const projects = [{ test: { name: 'default' } }, { test: { name: 'explicit', maxWorkers: 2 } }]
  expect(await provided({}, { projects })).toEqual({ default: false, explicit: true })
  expect(await provided({ maxWorkers: 3 }, { projects })).toEqual({
    default: true,
    explicit: true,
  })
  expect(await provided({}, { maxWorkers: 3, projects })).toEqual({
    default: true,
    explicit: true,
  })

  const browser = {
    enabled: true,
    provider: playwright(),
    instances: [
      { browser: 'chromium' as const, name: 'default-instance' },
      { browser: 'firefox' as const, name: 'explicit-instance', maxWorkers: 2 },
    ],
  }
  expect(await provided({}, { browser })).toEqual({
    'default-instance': false,
    'explicit-instance': true,
  })
  expect(await provided({}, { fileParallelism: false })).toEqual({ root: true })
})

test('providedOptions of a project sharing the root Vite server ignores root defaults', async () => {
  vi.stubEnv('VITEST_MAX_WORKERS', '')
  vi.stubEnv('VITEST_FS_MODULE_CACHE', '')
  onTestFinished(() => vi.unstubAllEnvs())
  const seen: TestProject['config']['providedOptions'][] = []
  await vitest(
    {},
    { isolate: false, projects: [{ test: { name: 'inline' } }] },
    {
      plugins: [
        {
          name: 'record-provided-options',
          configureVitest({ project }) {
            seen.push(project.config.providedOptions)
          },
        },
      ],
    },
  )
  expect(seen).toEqual([
    {
      pool: false,
      isolate: true,
      environment: false,
      fsModuleCache: false,
      silent: false,
      maxWorkers: false,
    },
  ])
})

test('providedOptions records browser.isolate and browser instance options', async () => {
  async function isolateProvided(browser: Record<string, unknown>) {
    const seen: boolean[] = []
    await vitest(
      {},
      { browser: { enabled: true, provider: playwright(), ...browser } as any },
      {
        plugins: [
          {
            name: 'record-provided-options',
            configureVitest({ project }) {
              seen.push(project.config.providedOptions.isolate)
            },
          },
        ],
      },
    )
    return seen
  }

  expect(await isolateProvided({ isolate: false, instances: [{ browser: 'chromium' }] })).toEqual([
    true,
  ])
  expect(
    await isolateProvided({
      instances: [{ browser: 'chromium' }, { browser: 'firefox', isolate: false }],
    }),
  ).toEqual([false, true])
})

async function throws(cliOptions: TestUserConfig) {
  await vitest(cliOptions)
}
