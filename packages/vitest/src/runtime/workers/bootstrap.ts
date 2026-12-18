// The entry of fork and thread workers. Node resolves an ES module's whole
// static graph before running any of it, so a resolve hook registered by the
// runtime itself would come too late for the runtime's own modules. This entry
// imports nothing but the resolution cache: it waits for the pool's first
// message ('start', which carries the cache), registers the hook, and only then
// loads the runtime, handing it every message that arrived meanwhile.
import type { WorkerRequest } from '../../node/pools/types'
import { installResolveCache } from './resolveCache'

interface Channel {
  on: (callback: (message: unknown) => void) => void
  off: (callback: (message: unknown) => void) => void
}

export async function bootstrap(
  channel: Channel,
  loadRuntime: () => Promise<{ default: (earlyMessages: unknown[]) => void }>,
): Promise<void> {
  const earlyMessages: unknown[] = []
  let onFirst!: () => void
  const first = new Promise<void>((resolve) => (onFirst = resolve))
  const buffer = (message: unknown) => {
    earlyMessages.push(message)
    onFirst()
  }
  channel.on(buffer)
  await first

  const start = earlyMessages[0] as Partial<Extract<WorkerRequest, { type: 'start' }>> | undefined
  if (start?.type === 'start' && start.resolveCache) {
    installResolveCache(start.resolveCache)
  }

  const { default: startRuntime } = await loadRuntime()
  // the runtime attaches its own listener synchronously, so no message falls in between
  channel.off(buffer)
  startRuntime(earlyMessages)
}
