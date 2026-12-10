# Synthetic fixture for t553: 60 forks test files importing one 468 KB inlined module
# (4000 small exported functions). Run from test/: python3 ../research/t553/gen-fixture.py
# then symlink node_modules to ../unit/node_modules.
import os
os.makedirs('t553-fixture/src', exist_ok=True); os.makedirs('t553-fixture/test', exist_ok=True); os.chdir('t553-fixture')
parts=[f"export function f{i}(a,b){{ let s=0; for (let k=0;k<a;k++){{ s+=(k*{i}%7)^b; if(s>{i*3}) s-=b; }} return s+{i} }}" for i in range(4000)]
parts.append("export const all=["+",".join(f"f{i}" for i in range(4000))+"]")
open('src/big.ts','w').write("\n".join(parts))
for t in range(60):
  open(f'test/t{t}.test.ts','w').write(f"import {{ test, expect }} from 'vitest'\nimport {{ all, f{t} }} from '../src/big'\ntest('x', () => {{ expect(all.length).toBe(4000); expect(typeof f{t}(3,1)).toBe('number') }})\n")
open('vitest.config.ts','w').write("import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { pool: 'forks' } })\n")
open('package.json','w').write('{"name":"t553-fixture","private":true,"type":"module"}\n')
