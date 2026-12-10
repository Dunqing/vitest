# t553: NODE_COMPILE_CACHE and V8 code caching in Vitest

Upstream vitest-dev/vitest main `aa3da50af` (2026-12-10); v5.2.0-beta.1 = `1f950e46`.
Prototype on this branch (`wip/perf-2-t553`), measured on Linux, 4 vCPU, Node 22.23.5.

## 1. Where Vitest touches the compile cache / code cache (main aa3da50af)

| Place | What | Since |
|---|---|---|
| `packages/vitest/src/node/pool.ts:117-126` | v8 (or custom) coverage on: delete `NODE_COMPILE_CACHE`, set `NODE_DISABLE_COMPILE_CACHE=1` in worker env. Reason (comment): V8 serializes compile-cached scripts without the source positions precise coverage needs. istanbul keeps the cache. | #10708 (2026-07-08) |
| `packages/vitest/src/node/pool.ts:24,128-146` | Automatic temporary cache: Linux + `forks` + `isolate` + no user `NODE_COMPILE_CACHE`/`NODE_DISABLE_COMPILE_CACHE` + project files ≥ 10 × `maxWorkers` (or the dir already exists) → `NODE_COMPILE_CACHE=<project.tmpDir>/compile-cache`, `VITEST_INTERNAL_COMPILE_CACHE=1`. Deleted with tmpDir at exit. | #12135 (2026-12-01, **after** 5.2.0-beta.1) |
| `packages/vitest/src/node/pool.ts:98` | Browser-pool specs `continue` before the env block: browser mode never gets the automatic cache. | |
| `packages/vitest/src/runtime/workers/init-forks.ts:6-8` | Worker removes the internal vars so tests don't see them (cache stays on; Node read it at startup). | #12135 |
| `packages/vitest/src/runtime/workers/init.ts:283` | `Module.flushCompileCache?.()` on `stop` (forks are SIGTERM'd and never reach Node's exit flush). | #10742 (2026-07-09) |
| `packages/vitest/src/runtime/vm/code-cache.ts` | In-memory `CodeCache` (per worker): id → {source, cachedData}; `createV8ModuleWithCacheReset` clears it on `v8.setFlagsFromString`. | #10744 (2026-07-23), #11031 |
| `packages/vitest/src/runtime/workers/vm.ts:32`, `vm/esm-executor.ts:184-214`, `vm/commonjs-executor.ts:139-175,512-514` | vm pools: cachedData for externalized ESM/CJS across fresh contexts in one worker; fall back to source on rejection. | #10744, #11031 |
| `packages/vitest/src/runtime/moduleRunner/moduleEvaluator.ts:37-55,433` | vm pools: inlined modules' `vm.Script` reused across contexts (in memory, keyed by environment + id). | #10744, #11395 |
| `packages/vitest/src/runtime/moduleRunner/moduleEvaluator.ts:440` | Default pools: `vm.runInThisContext(wrappedCode)` with **no** code cache. #12117 wraps in parentheses for eager compile (parse once). | #12117 (in 5.2 beta) |
| `vitest.mjs` | #10708 called `module.enableCompileCache()` in the CLI by default; #10742 a day later reverted that and made the cache opt-in ("the first run with an empty directory pays for serializing", docs). | #10708 → #10742 |

## 2. Does Vitest enable Node's compile cache itself?

On main, yes, but narrowly: only the #12135 temporary per-run cache (Linux, forks, isolate,
≥10 files per worker slot). Not in 5.2.0-beta.1 or 5.1.x (t552's "no compile cache by default" holds
for the versions it measured). Blockers recorded upstream:
- empty-cache write cost makes small suites slower (#10742; the reason for #12135's 10× threshold);
- macOS/Windows: one file per module, sandbox/AV checks on every open → 4% slower on M3 Max
  (#12135; nodejs/node#66584, single-file layout draft nodejs/node#67707 would lift it);
- v8 coverage precision (pool.ts:117; Node's docs say functions deserialized from the cache may
  report less precise coverage);
- the cache dir is temporary by design; persistent dirs stay user opt-in.
Threads pool and browser mode are not covered; #12135 gives no stated reason for threads.

## 3. vm-pool codeCache vs the default pools

vm pools reuse one worker for many files, so an in-memory map (id → source + cachedData, source
equality as the guard, cleared on V8 flag changes, entry dropped on rejection) suffices. Default
isolated pools start a fresh process per file, so the same idea needs disk storage. Node's compile
cache does not cover `vm.Script` (open issue #11836 by a user proposes exactly this, no maintainer
reply). No interaction with fsModuleCache today: fsModuleCache stores transform results on the main
side; the worker receives code strings.

## 4. Prototype and measurements

`packages/vitest/src/runtime/moduleRunner/inlineCodeCache.ts`: in the non-vm path, `vm.Script` with
`cachedData` from `<Module.getCompileCacheDir()>/vitest-inline/<sha1(filename, code)>`; on miss or
rejection, `createCachedData()` on the next timer turn (after evaluation, so lazily compiled
functions are included) and at worker `stop`, written atomically (tmp + rename). Active only while
Node's compile cache is, so it inherits NODE_COMPILE_CACHE, the automatic Linux forks cache, the
NODE_DISABLE_COMPILE_CACHE opt-out and the v8-coverage opt-out. `VITEST_INLINE_CODE_CACHE=0` = off.

CPU = user+sys of the whole run (bash `time`, includes forks). All runs passed.

Vitest `test/unit --project forks` (≈100 files, 3 workers), 7 interleaved rounds (3 for off):

| config | CPU median [range] s | wall median s |
|---|---|---|
| off (NODE_DISABLE_COMPILE_CACHE) | 58.96 [57.37-60.23] | 21.99 |
| persistent NCC | 52.06 [50.52-53.93] | 19.76 |
| persistent NCC + inline cache | 53.02 [50.79-57.28] | 20.00 |
| automatic temp NCC (main) | 53.11 [49.30-55.80] | 19.94 |
| automatic + inline cache | 54.13 [52.00-58.85] | 20.27 |

Inline cache: no gain here (+1-2%, within noise). The unit suite's inlined modules are small, so
hashing + one read per module costs about what compiling saves.

Synthetic fixture (`gen-fixture.py`: 60 forks files importing one 468 KB inlined module), 7 rounds:

| config | CPU median [range] s | wall median s |
|---|---|---|
| off | 11.01 [10.89-11.41] | 3.93 |
| persistent NCC | 10.12 [9.49-10.37] | 3.57 |
| NCC + inline cache (warm) | 9.02 [8.21-9.46] | 3.20 |
| NCC + inline cache (empty dir each run) | 8.93 [8.71-9.71] | 3.23 |

-11% CPU / -10% wall on top of NCC, also from an empty dir within one run. native-dom (t551,
Preact/Umbraco.UI browser mode, large inlined sources): -6% CPU with t551's equivalent patch.

## 5. Proposal sketch

- Change: in `VitestModuleEvaluator._runInlinedModule` non-vm path, use `vm.Script` with on-disk
  cachedData stored under Node's compile cache dir (`module.getCompileCacheDir()`), i.e. on exactly
  when Node's compile cache is on. Default: whatever NCC's default is (user opt-in, plus #12135's
  automatic Linux forks cache); no new option needed.
- Coverage: inherits pool.ts:117 (v8/custom coverage → NCC off → inline cache off).
- Store one entry per module (key = hash(env name, filename); header = hash(code)) so a persistent
  dir doesn't grow with every edit; the prototype's content-hash key needs pruning otherwise.
- Skip small modules (e.g. code < ~8-16 KB), where the read+hash costs what the compile saves
  (unit suite result); threshold unmeasured.
- Flush pending entries on worker stop (prototype does).
- Expected gain: large inlined sources (component libraries, inlined deps, big test files):
  6-11% CPU; small-module suites: ~0.
- Risks: disk growth/pruning; first-run write cost (as #10742); macOS/Windows file-per-entry cost
  (#12135's reason, same here; could share Node's eventual single-file layout); threads pool and
  browser mode: whether `getCompileCacheDir()` is set in worker threads was not tested; V8 flag
  changes are handled by `cachedDataRejected` (vm.Script doesn't throw, unlike SourceTextModule in
  #11031).

Not tested: Vitest's own test suites against the prototype beyond test/unit forks (passed), threads
pool, coverage-istanbul runs, Node < 22.8 fallback (guarded by `?.`).

## 6. Size threshold (follow-up, prototype 108adfada)

Inlined module sizes in one `test/unit --project forks` run (`VITEST_INLINE_CODE_CACHE_SIZES`):
768 modules, 2.4 MB; median 650 B, p90 7.0 KB, p99 41.7 KB; modules ≥4 KB are 15% of modules
and 74% of bytes.

test/unit forks, 7 interleaved rounds, warm caches, CPU median [range] vs NCC alone:
NCC 48.23 [45.44-53.39]; inline cache, no threshold 48.93 (+1.5%); 4 KB 50.06 (+3.8%);
16 KB 49.61 (+2.9%). All within the suite's ±7% spread: this suite can't resolve the effect.

Microbenchmark (`breakeven.mjs`): fresh process per sample, 50 distinct modules, compile + run,
median of 9, µs per module, plain vs cache (sha1 + read + cachedData):
256 B 34 vs 43; 1 KB 54 vs 45; 2 KB 82 vs 68; 4 KB 172 vs 97; 8 KB 257 vs 115;
16 KB 427 vs 104; 64 KB 1711 vs 300. Break-even ≈1 KB; below it the loss is ≤10 µs/module.
Not included: the one-time `createCachedData` + write on a miss.

Conclusion: a ~1-2 KB threshold removes the only measured per-module loss; on test/unit the
expected net effect is ~40 ms of 48 s CPU (0.1%), so "no detectable downside" there, and the gain
grows with inlined code size (fixture -11%, native-dom -6%). Default on wherever Node's compile
cache is on, with a 2 KB threshold, is supportable; always-on (outside NCC's gating) is not, for
the coverage and macOS/Windows reasons in section 5.

## 7. Real-world check: n8n `@n8n/design-system` (Vue 3 + jsdom, 168 files)

n8n-io/n8n b07cde41 (2026-12-10), Node 26.15.0, its Vitest 5.0.1 (default forks, isolate) with
`patch-vitest-5.0.1.cjs` (the prototype's logic, 2 KB threshold) applied to
dist/module-evaluator.js. Linux, 4 vCPU. `n8n-ab.sh`: warmup, then 5 interleaved rounds. All runs
168 files / 2451 tests passed.

| config | CPU median [range] s | wall median [range] s |
|---|---|---|
| no compile cache | 244.3 [235.7-264.3] (+6.1%) | 79.6 [76.7-86.0] (+6.6%) |
| persistent NCC | 230.2 [225.8-239.0] | 74.6 [73.6-77.0] |
| NCC + inline cache (≥2 KB) | 228.9 [217.8-234.7] (-0.5%) | 73.8 [70.5-76.0] (-1.1%) |

Inline cache: 855 modules ≥2 KB cached (11 MB of code cache); NCC: 3746 entries, 24 MB.
Result: within noise. Node's compile cache helps (-6%); the inline cache doesn't. Per file the
cost is jsdom setup, setup files, tests and Node-loaded deps (element-plus is loaded by Node
from its dist bundle, covered by NCC); the inlined Vue sources save only a few ms per file.
n8n is on Vitest 5.0.1, which predates #12135; on a Vitest with #12135, Linux runs get the NCC
gain automatically when files ≥ 10 × maxWorkers.

Caveat: Vitest 5.0.1 predates #12117 (parse once); not expected to change the conclusion.

## Overall conclusion

The inline code cache pays off only where per-file inlined code is very large (native-dom
browser mode -6%, synthetic -11%); Vitest's own suite and n8n's design system show no measurable
gain. Not worth an upstream proposal on current evidence. Node's compile cache (already automatic
on main for Linux isolated forks via #12135) is the part that matters: -6% (n8n), -12% (test/unit).
