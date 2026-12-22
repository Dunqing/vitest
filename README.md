# vm-pool CommonJS loader benchmark (Base UI)

Branch under test: Dunqing/vitest perf/vm-cjs-resolve-cache.
- base: upstream main 9d748de9
- store: 9776a146 (tree identical to b620d0dd, "skip unused code cache for CommonJS")
- head: cd72385e (tree identical to 17aa8333, "cache require.resolve across contexts")

Workload: mui/base-ui 7e8f36d, `vitest run --project @base-ui/react --pool=<pool>` with VITEST_ENV=jsdom TZ=UTC,
vitest/@vitest/* linked to the built packages via pnpm overrides; dists swapped by directory rename.
4 vCPU cloud container. Scripts in scripts/ (bench.py interleaved rotating rounds, summ.py paired ratios,
prof-hook.cjs in-worker profiler loaded with NODE_OPTIONS=--require, prof-sum.py inclusive shares).

## Results

### n22-vmThreads-jsdom

| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |
|---|---|---|---|---|---|---|---|
| base | 5 | 110.2 | 288.4 | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |
| base2 | 5 | 110.3 | 288.7 | 0.997 (0.972–1.020) | 0.993 (0.970–1.028) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |
| head | 5 | 109.4 | 287.5 | 0.992 (0.977–1.004) | 0.987 (0.976–1.005) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |
| store | 5 | 111.1 | 293.4 | 1.006 (0.961–1.033) | 1.007 (0.953–1.043) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |

### n24-vmThreads-jsdom

| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |
|---|---|---|---|---|---|---|---|
| base | 5 | 98.7 | 248.8 | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |
| base2 | 5 | 98.9 | 249.3 | 1.001 (0.944–1.314) | 1.001 (0.927–1.296) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |
| head | 5 | 97.3 | 244.7 | 0.989 (0.944–1.018) | 0.989 (0.929–1.028) | 16 failed | 340 passed | 9 skipped (365) | 44 failed | 12667 passed | 1899 skipped (14610) |

### n22-query-vmThreads-jsdom

| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |
|---|---|---|---|---|---|---|---|
| base | 15 | 4.9 | 15.9 | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 24 passed (24) | 447 passed (447) |
| base2 | 15 | 5.0 | 16.1 | 0.994 (0.960–1.066) | 0.998 (0.955–1.069) | 24 passed (24) | 447 passed (447) |
| head | 15 | 4.7 | 15.3 | 0.940 (0.868–1.049) | 0.947 (0.878–1.039) | 24 passed (24) | 447 passed (447) |
| store | 15 | 4.9 | 15.8 | 0.976 (0.949–1.035) | 0.974 (0.956–1.036) | 24 passed (24) | 447 passed (447) |

### n24-query-vmThreads-jsdom

| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |
|---|---|---|---|---|---|---|---|
| base | 15 | 5.3 | 17.4 | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 24 passed (24) | 447 passed (447) |
| base2 | 15 | 5.6 | 18.0 | 1.039 (0.923–1.097) | 1.037 (0.920–1.093) | 24 passed (24) | 447 passed (447) |
| head | 15 | 5.1 | 16.3 | 0.967 (0.879–1.057) | 0.963 (0.881–1.038) | 24 passed (24) | 447 passed (447) |

### n22-query-vmThreads-happydom

| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |
|---|---|---|---|---|---|---|---|
| base | 15 | 4.3 | 13.4 | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 24 passed (24) | 447 passed (447) |
| base2 | 15 | 4.2 | 13.1 | 1.025 (0.954–1.130) | 1.014 (0.965–1.123) | 24 passed (24) | 447 passed (447) |
| head | 15 | 4.0 | 12.5 | 0.942 (0.868–0.983) | 0.937 (0.880–0.988) | 24 passed (24) | 447 passed (447) |
| store | 15 | 4.2 | 12.8 | 0.988 (0.900–1.099) | 0.984 (0.912–1.097) | 24 passed (24) | 447 passed (447) |

Base UI (n22/n24-vmThreads-jsdom) linked vitest with pnpm link: overrides; its 44 failing tests (jest-dom matchers missing) are likely an artifact of that link, identical on every side. TanStack React Query 635aad6 (n*-query-*) installs vitest from a packed tarball (configs/query-setup.diff) with configs/vitest.bench*.ts; all 447 tests pass on every side.

Profiles (prof-*-summary.txt): in-worker sampling at 0.5 ms, shares of non-idle worker samples, inclusive, outermost frame only.

## react-render-stream: load jsdom only for snapshotDOM streams (library patch, scripts/patch-rrs.py v2)
- Apollo Client 20ccba6, Jest 30, Node 24, full suite, 5 rotating rounds: data/apollo/apollo-rrs-v2.jsonl (v1 patch that loaded jsdom in the getter: apollo-rrs-v1.jsonl; it made a useSuspenseQuery test fail reliably, see apollo-flake.txt).
- TanStack Query 635aad6 react-query, Vitest upstream main 9d748de9 build, Node 22, 10 rounds: data/rrs-lib/query-rrs-{vmThreads,forks}.jsonl.
