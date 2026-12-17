import workerInit from './init-forks'
import { runVmTests, setupVmWorker } from './vm'
import './t835Prof'

workerInit({ runTests: runVmTests, setup: setupVmWorker })
