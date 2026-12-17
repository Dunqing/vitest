import { runBaseTests, setupBaseEnvironment } from './base'
import workerInit from './init-forks'
import './t835Prof'

workerInit({ runTests: runBaseTests, setup: setupBaseEnvironment })
