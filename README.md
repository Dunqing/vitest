# vm-pool CommonJS loader benchmark (Base UI)

Branch under test: Dunqing/vitest perf/vm-cjs-resolve-cache.
- base: upstream main 9d748de9
- store: 9776a146 (tree identical to b620d0dd, "skip unused code cache for CommonJS")
- head: cd72385e (tree identical to 17aa8333, "cache require.resolve across contexts")

Workload: mui/base-ui 7e8f36d, `vitest run --project @base-ui/react --pool=<pool>` with VITEST_ENV=jsdom TZ=UTC,
vitest/@vitest/* linked to the built packages via pnpm overrides; dists swapped by directory rename.
4 vCPU cloud container. Scripts in scripts/ (bench.py interleaved rotating rounds, summ.py paired ratios,
prof-hook.cjs in-worker profiler loaded with NODE_OPTIONS=--require, prof-sum.py inclusive shares).
