GitHub code search (2026-12-22): package.json files mentioning react-render-stream -> 59 repos (repos-stars.txt: stars, fork, name, last push).
Checked repos above 100 stars:
- TanStack/query: Vitest+jsdom, global import in packages/react-query/test-setup.ts -> affected (measured 22-26% faster without it).
- apollographql/apollo-client: Jest+jsdom env, global setup -> testing/matchers/index -> toRerenderWithSimilarSnapshot.ts value import -> likely affected (not measured).
- reduxjs/redux-toolkit: one test file only -> not affected.
- octanejs/octane: vendors TanStack react-query tests incl. test-setup.ts (Vitest+jsdom) -> same pattern.
- apollographql/apollo-client-integrations: dynamic import of /pure inside a helper that already loads global-jsdom -> not affected.
- testing-library/react-render-stream-testing-library: the library itself.
