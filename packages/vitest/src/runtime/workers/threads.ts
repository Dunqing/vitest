import { parentPort } from 'node:worker_threads'
import { bootstrap } from './bootstrap'

await bootstrap(
  {
    on: (callback) => parentPort!.on('message', callback),
    off: (callback) => parentPort!.off('message', callback),
  },
  () => import('./threadsRuntime'),
)
