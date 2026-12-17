import json,glob,sys,collections
t=collections.Counter(); pk=collections.Counter()
for f in glob.glob(sys.argv[1]+'/*.json'):
    d=json.load(open(f))
    for k in ('contexts','resolve','resolveMs','compile'): t[k]+=d[k]
    pk.update(d['pkgs'])
n=t['contexts']
print(f"contexts(files) {n}  resolve calls {t['resolve']} ({t['resolve']/n:.0f}/file)  resolve ms {t['resolveMs']:.0f} ({t['resolveMs']/n:.1f} ms/file)  CJS modules compiled+run {t['compile']} ({t['compile']/n:.0f}/file)")
print('top CJS packages (module loads per file):', ', '.join(f"{k} {v/n:.0f}" for k,v in pk.most_common(12)))
