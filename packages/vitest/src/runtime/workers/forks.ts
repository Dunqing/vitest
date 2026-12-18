import { bootstrap } from './bootstrap'

await bootstrap(
  {
    on: (callback) => process.on('message', callback),
    off: (callback) => process.off('message', callback),
  },
  () => import('./forksRuntime'),
)
