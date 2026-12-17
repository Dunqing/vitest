vm pools load CommonJS dependencies (react, react-dom, scheduler, jest-dom) again in every test file's context, and two parts of that load repeat work that is the same for the whole worker:

- `require.resolve` always passes `conditions` to Node, and passing options skips Node's own resolve cache. So every `require` call was resolved again for each test file, including the `package.json` lookups for self-references. Resolutions are now cached per worker, keyed like Node's cache by the requiring directory and the request. Calls with `paths` and failed resolutions are not cached.
- The compiled CommonJS script is already shared per worker, so its V8 code cache entry was never read, but each test file still wrapped the module text and compared it with the stored copy. CommonJS now skips the code cache.

Like the script cache, the resolve cache lives as long as the worker, which doesn't outlive a run. Within a run, Node's own path cache already keeps resolved paths for the process.

TanStack Query's `react-query` package (447 tests, all passing on every side) with `--pool=vmThreads` on 4 vCPUs, median of 15 interleaved rounds, as a ratio to `main`:

| | jsdom wall | jsdom CPU | happy-dom wall | happy-dom CPU |
| --- | --- | --- | --- | --- |
| `main` again | 0.994 | 0.998 | 1.025 | 1.014 |
| this PR | 0.940 | 0.947 | 0.942 | 0.937 |

In a CPU profile of the workers, `require.resolve` went from 9.1% to 3.4% of samples and the code cache store from 1.9% to 0.1%. Node 24 shows the same direction (0.967 on jsdom). Base UI's `@base-ui/react` project, where running the tests dominates, is within noise (0.99).

The new test checks that resolution depends on the requiring directory and that a failed resolution is retried.
