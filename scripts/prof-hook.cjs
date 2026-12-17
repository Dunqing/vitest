// Profiles each vitest worker in-process and writes a chunk every 15 s,
// because workers are terminated without a chance to write at exit.
const { isMainThread, threadId } = require('node:worker_threads')
const inspector = require('node:inspector')
const fs = require('node:fs')
const dir = process.env.PROF_DIR
if (dir && !(isMainThread && !process.send)) {
  const s = new inspector.Session()
  s.connect()
  let n = 0
  const id = `${process.pid}-${threadId}`
  const start = () => {
    s.post('Profiler.enable')
    s.post('Profiler.setSamplingInterval', { interval: 500 })
    s.post('Profiler.start')
  }
  const flush = () => {
    s.post('Profiler.stop', (err, res) => {
      if (!err) fs.writeFileSync(`${dir}/${id}-${n++}.cpuprofile`, JSON.stringify(res.profile))
    })
  }
  start()
  setInterval(() => { flush(); start() }, Number(process.env.PROF_CHUNK_MS || 15000)).unref()
  process.on('exit', flush)
}
