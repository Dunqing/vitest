// Copied into TanStack/query at 635aad6 (packages/react-query) by the real-world
// harness. Typecheck is off: tsc does not touch the DOM and dominated the run.
import { mergeConfig } from "vitest/config";
import base from "./vite.config";

export default mergeConfig(base, {
  test: {
    environment: "happy-dom",
    typecheck: { enabled: false },
    coverage: { enabled: false }
  }
});
