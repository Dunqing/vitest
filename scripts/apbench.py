"""Rotating rounds: react-render-stream as published vs patched (lazy jsdom).
usage: apbench.py OUT.jsonl ROUNDS CWD RRS_DIST NODE_BIN -- CMD..."""
import json, os, re, resource, subprocess, sys, time
out, rounds, cwd, dist, nodebin = sys.argv[1:6]; rounds = int(rounds)
cmd = sys.argv[sys.argv.index('--') + 1:]
sides = [('base', 'restore'), ('patched', 'apply'), ('base2', 'restore')]
env = dict(os.environ, PATH=nodebin + ':' + os.environ['PATH'], FORCE_COLOR='0', TZ='UTC')
done = set()
if os.path.exists(out):
    for l in open(out): r = json.loads(l); done.add((r['round'], r['side']))
for rnd in range(rounds):
    for name, mode in sides[rnd % 3:] + sides[:rnd % 3]:
        if (rnd, name) in done: continue
        subprocess.run([sys.executable, '/home/user/benchscripts/patch-rrs.py', dist, mode], check=True, capture_output=True)
        b = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.monotonic()
        p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
        w = time.monotonic() - t; a = resource.getrusage(resource.RUSAGE_CHILDREN)
        o = re.sub(r'\x1b\[[0-9;]*m', '', p.stdout + p.stderr)
        f = re.search(r'Test (?:Suites|Files):?\s+(.*)', o); ts = re.search(r'\n\s*Tests:?\s+(.*)', o)
        rec = dict(round=rnd, side=name, wall=round(w, 2), cpu=round(a.ru_utime - b.ru_utime + a.ru_stime - b.ru_stime, 2),
                   files=f and f.group(1).strip(), tests=ts and ts.group(1).strip(), rc=p.returncode)
        print(json.dumps(rec), flush=True); open(out, 'a').write(json.dumps(rec) + '\n')
subprocess.run([sys.executable, '/home/user/benchscripts/patch-rrs.py', dist, 'restore'], check=True, capture_output=True)
