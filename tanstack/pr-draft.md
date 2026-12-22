## 🎯 Changes

`test-setup.ts` imported `@testing-library/react-render-stream` for its `cleanup`, so every react-query test file loaded the package. The package imports `jsdom` at the top (it only needs it for the `snapshotDOM` option), so each test file also loaded a second copy of jsdom next to the test environment's. Only `useInfiniteQuery.test.tsx` uses the package, so its cleanup now runs there.

`vitest run` in `packages/react-query` (Vitest 5.0.5, default config, Node 22, 4 vCPUs), median of 10 interleaved runs:

| | wall | CPU |
| --- | --- | --- |
| `main` | 33.5 s | 101.7 s |
| this PR | 27.0 s | 80.1 s |

All 639 tests pass on both sides; `main` against itself varied by about 3%.

## ✅ Checklist

- [x] I have followed the steps in the [Contributing guide](https://github.com/TanStack/query/blob/main/CONTRIBUTING.md).
- [ ] I have tested code changes locally with `pnpm run test:pr`, or these tests do not apply to this pull request.
- [x] I have followed the [AI contribution policy](https://github.com/TanStack/query/blob/main/AI_POLICY.md) and fully understand the code in this pull request, including any code generated with AI assistance.

## 🚀 Release Impact

- [ ] This change affects published code, and I have generated a [changeset](https://github.com/changesets/changesets/blob/main/docs/adding-a-changeset.md).
- [x] This change is docs/CI/dev-only (no release).
