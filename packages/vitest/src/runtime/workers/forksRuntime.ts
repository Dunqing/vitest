import { runBaseTests, setupBaseEnvironment } from './base'
import workerInit from './init-forks'

export default function startRuntime(earlyMessages: unknown[]): void {
  workerInit({ runTests: runBaseTests, setup: setupBaseEnvironment, earlyMessages })
}
