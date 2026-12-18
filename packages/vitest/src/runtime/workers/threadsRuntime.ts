import { runBaseTests, setupBaseEnvironment } from './base'
import workerInit from './init-threads'

export default function startRuntime(earlyMessages: unknown[]): void {
  workerInit({ runTests: runBaseTests, setup: setupBaseEnvironment, earlyMessages })
}
