// Research instrumentation (Dunqing/native-dom board task t835): CPU-profiles a
// worker in process when T835_PROF_DIR, or "prof" in /home/user/t835/switch.json,
// names a directory. Vitest stops forks with SIGTERM, which skips --cpu-prof's
// write, and realmPool's forks don't get NODE_OPTIONS from the harness, so this
// profiles in 15 s chunks and writes the last one on exit (same scheme as t829's
// fork-hook.cjs).
import fs from 'node:fs'
import inspector from 'node:inspector'
import { threadId } from 'node:worker_threads'
import { t835Switch } from '../moduleRunner/t835Trace'

const dir = process.env.T835_PROF_DIR || t835Switch.prof
if (dir) {
  fs.mkdirSync(dir, { recursive: true })
  // CPU and wall time the process spent before profiling starts: Node's
  // bootstrap and loading this worker entry's module graph
  fs.writeFileSync(
    `${dir}/w-${process.pid}-${threadId}-start.json`,
    JSON.stringify({
      sinceStartMs: performance.now(),
      cpu: process.cpuUsage(),
      nodeTiming: performance.nodeTiming.toJSON(),
    }),
  )
  const session = new inspector.Session()
  session.connect()
  session.post('Profiler.enable')
  session.post('Profiler.setSamplingInterval', {
    interval: Number(process.env.T835_PROF_US ?? 500),
  })
  session.post('Profiler.start')
  let chunk = 0
  let done = false
  const flush = (restart: boolean) => {
    session.post('Profiler.stop', (err, res) => {
      if (!err && res?.profile) {
        fs.writeFileSync(
          `${dir}/w-${process.pid}-${threadId}-${chunk++}.cpuprofile`,
          JSON.stringify(res.profile),
        )
      }
      if (restart) {
        session.post('Profiler.start')
      }
    })
  }
  const timer = setInterval(() => flush(true), 15000)
  timer.unref()
  const end = () => {
    if (!done) {
      done = true
      clearInterval(timer)
      flush(false)
    }
  }
  process.on('exit', end)
  process.on('SIGTERM', () => {
    end()
    process.exit(0)
  })
  process.on('disconnect', end)
}
