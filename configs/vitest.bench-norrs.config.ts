// Copied into TanStack/query at 635aad6 (packages/react-query) by the real-world
// harness. Typecheck is off: tsc does not touch the DOM and dominated the run.
import { mergeConfig } from "vitest/config";
import base from "./vite.config";

const config = mergeConfig(base, {
  test: {
    environment: "jsdom",
    typecheck: { enabled: false },
    coverage: { enabled: false }
  }
});

config.test!.setupFiles = ['test-setup-norrs.ts']
export default config
