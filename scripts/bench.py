#!/usr/bin/env python3
"""Interleaved rotating benchmark of vitest dists on base-ui.
usage: bench.py OUT.jsonl ROUNDS NODE_BIN_DIR POOL side=distdir ..."""
import json, os, re, resource, shutil, subprocess, sys, time
out, rounds, nodedir, pool = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
sides = [a.split('=', 1) for a in sys.argv[5:]]
VD = os.environ.get('BENCH_DIST', '/home/user/vitest/packages/vitest/dist')
BUI = os.environ.get('BENCH_CWD', '/home/user/bench/base-ui')
extra = os.environ.get('BENCH_ARGS', '').split()

def swap(src):
    shutil.rmtree(VD + '.new', ignore_errors=True)
    shutil.copytree(src, VD + '.new')
    os.rename(VD, VD + '.old')
    os.rename(VD + '.new', VD)
    shutil.rmtree(VD + '.old')

env = dict(os.environ, TZ='UTC', VITEST_ENV='jsdom', FORCE_COLOR='0', PATH=nodedir + ':' + os.environ['PATH'])
done = set()
if os.path.exists(out):
    for l in open(out):
        r = json.loads(l); done.add((r['round'], r['side']))
for rnd in range(rounds):
    order = sides[rnd % len(sides):] + sides[:rnd % len(sides)]
    for name, dist in order:
        if (rnd, name) in done:
            continue
        swap(dist)
        before = resource.getrusage(resource.RUSAGE_CHILDREN)
        t = time.monotonic()
        cmd = os.environ.get('BENCH_CMD', 'node node_modules/vitest/vitest.mjs run --project @base-ui/react').split()
        p = subprocess.run(cmd + [f'--pool={pool}'] + extra, cwd=BUI, env=env, capture_output=True, text=True)
        wall = time.monotonic() - t
        after = resource.getrusage(resource.RUSAGE_CHILDREN)
        o = re.sub(r'\x1b\[[0-9;]*m', '', p.stdout + p.stderr)
        files = re.search(r'Test Files\s+(.*)', o); tests = re.search(r'\n\s+Tests\s+(.*)', o)
        rec = dict(round=rnd, side=name, dist=dist, pool=pool, node=nodedir, wall=round(wall, 2),
                   cpu=round(after.ru_utime - before.ru_utime + after.ru_stime - before.ru_stime, 2),
                   files=files and files.group(1).strip(), tests=tests and tests.group(1).strip(), rc=p.returncode)
        print(json.dumps(rec), flush=True)
        with open(out, 'a') as f:
            f.write(json.dumps(rec) + '\n')
