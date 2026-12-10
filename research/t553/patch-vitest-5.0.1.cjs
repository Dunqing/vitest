// Applies the t553 inline code cache prototype (inlineCodeCache.ts at 108adfada) to an installed
// vitest 5.0.1 dist/module-evaluator.js. Same switches: active only while Node's compile cache is
// on; VITEST_INLINE_CODE_CACHE=0 off; VITEST_INLINE_CODE_CACHE_MIN bytes threshold.
// Writes a new file and renames it over the original (pnpm shares inodes). --revert restores.
const fs = require('fs'); const f = process.argv[2]; const orig = f + '.t553-orig'
if (process.argv[3] === '--revert') { if (fs.existsSync(orig)) { fs.copyFileSync(orig, f + '.tmp'); fs.renameSync(f + '.tmp', f) } process.exit(0) }
if (!fs.existsSync(orig)) fs.copyFileSync(f, orig)
let s = fs.readFileSync(orig, 'utf8')
const from = ': vm.runInThisContext(wrappedCode, options))(...argumentsValues);'
if (!s.includes(from)) throw new Error('pattern not found')
s = s.replace(from, ': __t553Run(wrappedCode, options))(...argumentsValues);')
s += `
import { createHash as __t553Hash } from 'node:crypto';
import * as __t553fs from 'node:fs';
import __t553Module from 'node:module';
import { join as __t553Join } from 'node:path';
let __t553Dir;
const __t553Min = Number(process.env.VITEST_INLINE_CODE_CACHE_MIN || 0);
const __t553Pending = [];
let __t553Scheduled = false;
function __t553GetDir() {
	if (__t553Dir === undefined) {
		__t553Dir = null;
		if (process.env.VITEST_INLINE_CODE_CACHE !== '0') {
			const base = __t553Module.getCompileCacheDir?.();
			if (base) { __t553Dir = __t553Join(base, 'vitest-inline'); try { __t553fs.mkdirSync(__t553Dir, { recursive: true }); } catch { __t553Dir = null; } }
		}
	}
	return __t553Dir;
}
function __t553Flush() {
	__t553Scheduled = false;
	for (const [script, file] of __t553Pending.splice(0)) {
		try { const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2); __t553fs.writeFileSync(tmp, script.createCachedData()); __t553fs.renameSync(tmp, file); } catch {}
	}
}
function __t553Run(code, options) {
	const dir = __t553GetDir();
	if (!dir || code.length < __t553Min) return vm.runInThisContext(code, options);
	const file = __t553Join(dir, __t553Hash('sha1').update(options.filename).update('\\0').update(code).digest('hex'));
	let cachedData; try { cachedData = __t553fs.readFileSync(file); } catch {}
	const script = new vm.Script(code, { ...options, cachedData });
	if (!cachedData || script.cachedDataRejected) {
		__t553Pending.push([script, file]);
		if (!__t553Scheduled) { __t553Scheduled = true; setTimeout(__t553Flush, 0).unref?.(); }
	}
	return script.runInThisContext();
}
`
fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); console.log('patched', f)
