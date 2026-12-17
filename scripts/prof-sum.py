"""Shares of total worker samples under named frames (outermost occurrence only)."""
import json, sys, glob, collections
TARGETS = {
  'require.resolve (resolve in commonjs-executor)': lambda f: f['functionName'] == 'resolve' and 'vitest' in f['url'],
  'Module._resolveFilename': lambda f: f['functionName'] == 'Module._resolveFilename',
  'trySelf': lambda f: f['functionName'] == 'trySelf',
  'CodeCache.store': lambda f: f['functionName'] == 'store' and 'vitest' in f['url'],
  'Module.wrap': lambda f: f['functionName'] == 'wrap' and 'vitest' in f['url'],
}
tot = 0; hits = collections.Counter()
for p in glob.glob(sys.argv[1] + '/*.cpuprofile'):
    pr = json.load(open(p)); nodes = {n['id']: n for n in pr['nodes']}
    parent = {}
    for n in pr['nodes']:
        for c in n.get('children', []): parent[c] = n['id']
    cnt = collections.Counter(pr['samples'])
    memo = {}
    def tags(i):
        if i in memo: return memo[i]
        t = set(tags(parent[i])) if i in parent else set()
        f = nodes[i]['callFrame']
        for k, fn in TARGETS.items():
            if fn(f): t.add(k)
        memo[i] = frozenset(t); return memo[i]
    sys.setrecursionlimit(100000)
    for i, c in cnt.items():
        if nodes[i]['callFrame']['functionName'] in ('(idle)', '(program)', '(garbage collector)') and nodes[i]['callFrame']['functionName'] == '(idle)':
            continue
        tot += c
        for k in tags(i): hits[k] += c
print(f'non-idle samples: {tot}')
for k in TARGETS: print(f'{k}: {100*hits[k]/max(tot,1):.2f}%')
