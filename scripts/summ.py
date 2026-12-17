import json, sys, statistics as st, collections
rs = [json.loads(l) for l in open(sys.argv[1])]
base = sys.argv[2] if len(sys.argv) > 2 else 'base'
by = collections.defaultdict(dict)
for r in rs: by[r['round']][r['side']] = r
sides = sorted({r['side'] for r in rs})
print('| side | rounds | wall median s | CPU median s | wall ratio vs base (median, min–max) | CPU ratio vs base | files | tests |')
print('|---|---|---|---|---|---|---|---|')
for s in sides:
    xs = [r for r in rs if r['side'] == s]
    wr = [by[k][s]['wall'] / by[k][base]['wall'] for k in by if s in by[k] and base in by[k]]
    cr = [by[k][s]['cpu'] / by[k][base]['cpu'] for k in by if s in by[k] and base in by[k]]
    print(f"| {s} | {len(xs)} | {st.median(r['wall'] for r in xs):.1f} | {st.median(r['cpu'] for r in xs):.1f} | "
          f"{st.median(wr):.3f} ({min(wr):.3f}–{max(wr):.3f}) | {st.median(cr):.3f} ({min(cr):.3f}–{max(cr):.3f}) | "
          f"{', '.join(sorted({r['files'] for r in xs}))} | {', '.join(sorted({r['tests'] for r in xs}))} |")
