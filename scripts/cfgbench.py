import json, os, re, resource, subprocess, sys, time
out, rounds, pool = sys.argv[1], int(sys.argv[2]), sys.argv[3]
sides = [a.split('=', 1) for a in sys.argv[4:]]  # name=config
cwd = '/home/user/bench/query/packages/react-query'
env = dict(os.environ, PATH='/home/user/node/n22/bin:' + os.environ['PATH'], FORCE_COLOR='0')
for rnd in range(rounds):
    for name, cfg in sides[rnd % len(sides):] + sides[:rnd % len(sides)]:
        b = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.monotonic()
        p = subprocess.run(['node', '../../node_modules/vitest/vitest.mjs', 'run', '-c', cfg, f'--pool={pool}'], cwd=cwd, env=env, capture_output=True, text=True)
        w = time.monotonic() - t; a = resource.getrusage(resource.RUSAGE_CHILDREN)
        o = re.sub(r'\x1b\[[0-9;]*m', '', p.stdout + p.stderr)
        tests = re.search(r'\n\s+Tests\s+(.*)', o)
        rec = dict(round=rnd, side=name, pool=pool, wall=round(w, 2), cpu=round(a.ru_utime - b.ru_utime + a.ru_stime - b.ru_stime, 2), files='', tests=tests and tests.group(1).strip())
        open(out, 'a').write(json.dumps(rec) + '\n')
