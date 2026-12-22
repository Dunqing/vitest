import json, os, re, resource, shutil, subprocess, sys, time
out, rounds, pool = sys.argv[1], int(sys.argv[2]), sys.argv[3]
root = '/home/user/tanstack-query'; V = '/home/user/benchdata/tq-variants'
files = ['packages/react-query/test-setup.ts', 'packages/react-query/src/__tests__/useInfiniteQuery.test.tsx']
sides = [('base', 'base'), ('change', 'change'), ('base2', 'base')]
env = dict(os.environ, PATH='/home/user/node/n22/bin:' + os.environ['PATH'], FORCE_COLOR='0', NX_NO_CLOUD='true')
env.pop('CI', None)
done = set()
if os.path.exists(out):
    for l in open(out): r = json.loads(l); done.add((r['round'], r['side']))
for rnd in range(rounds):
    for name, var in sides[rnd % 3:] + sides[:rnd % 3]:
        if (rnd, name) in done: continue
        for f in files: shutil.copyfile(f'{V}/{var}/{f}', f'{root}/{f}')
        b = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.monotonic()
        p = subprocess.run(['node', '../../node_modules/vitest/vitest.mjs', 'run'] + ([f'--pool={pool}'] if pool != 'default' else []),
                           cwd=f'{root}/packages/react-query', env=env, capture_output=True, text=True)
        w = time.monotonic() - t; a = resource.getrusage(resource.RUSAGE_CHILDREN)
        o = re.sub(r'\x1b\[[0-9;]*m', '', p.stdout + p.stderr)
        fl = re.search(r'Test Files\s+(.*)', o); ts = re.search(r'\n\s+Tests\s+(.*)', o)
        rec = dict(round=rnd, side=name, pool=pool, wall=round(w, 2), cpu=round(a.ru_utime - b.ru_utime + a.ru_stime - b.ru_stime, 2),
                   files=fl and fl.group(1).strip(), tests=ts and ts.group(1).strip(), rc=p.returncode)
        open(out, 'a').write(json.dumps(rec) + '\n')
for f in files: shutil.copyfile(f'{V}/change/{f}', f'{root}/{f}')
