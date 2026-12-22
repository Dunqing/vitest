"""Make react-render-stream load jsdom only for render streams created with
snapshotDOM: true (loaded when the stream is created, before rendering).
usage: patch-rrs.py DIST_DIR apply|restore. Writes new files and renames them over
the originals, so hard-linked store copies stay untouched."""
import os, shutil, sys
d, mode = sys.argv[1], sys.argv[2]
def put(name, text):
    tmp = os.path.join(d, name + '.tmp'); open(tmp, 'w').write(text); os.replace(tmp, os.path.join(d, name))
def sub(s, a, b):
    assert s.count(a) == 1, a; return s.replace(a, b)
for name in ('pure.cjs', 'pure.js'):
    orig = os.path.join(d, name + '.orig')
    if mode == 'restore':
        if os.path.exists(orig): put(name, open(orig).read())
        continue
    if not os.path.exists(orig): shutil.copyfile(os.path.join(d, name), orig)
    s = open(orig).read()
    if name == 'pure.cjs':
        s = sub(s, 'var import_jsdom = require("jsdom");\n',
                'var __jsdom;\nfunction __loadJsdom() { return __jsdom ??= require("jsdom"); }\n')
        s = sub(s, '    const virtualConsole = new import_jsdom.VirtualConsole();',
                '    const import_jsdom = __loadJsdom();\n    const virtualConsole = new import_jsdom.VirtualConsole();')
    else:
        s = sub(s, 'import { JSDOM, VirtualConsole } from "jsdom";\n',
                'import { createRequire as __createRequire } from "node:module";\nvar __jsdom;\nfunction __loadJsdom() { return __jsdom ??= __createRequire(import.meta.url)("jsdom"); }\n')
        s = sub(s, '    const virtualConsole = new VirtualConsole();',
                '    const { JSDOM, VirtualConsole } = __loadJsdom();\n    const virtualConsole = new VirtualConsole();')
    s = sub(s, '} = {}) {\n  const stream = {};', '} = {}) {\n  if (snapshotDOM) __loadJsdom();\n  const stream = {};')
    put(name, s)
print(mode, d)
