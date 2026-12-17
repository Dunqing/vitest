import { runBaseTests, setupBaseEnvironment } from './base'
import workerInit from './init-threads'
import './t835Prof'

workerInit({ runTests: runBaseTests, setup: setupBaseEnvironment })
