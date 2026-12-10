// Per-module cost of the inline code cache vs plain compile, by module size, in fresh
// processes (V8's in-isolate compilation cache would otherwise hide compile cost).
// node breakeven.mjs <dir>   -> spawns one child per (size, mode) round
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = process.argv[2]; mkdirSync(dir, { recursive: true })
const child = `
const vm=require('vm'),fs=require('fs'),crypto=require('crypto');
const [,,mode,size,dir,n]=process.argv; const N=+n; const fn=i=>'export_'+i;
function mod(seed){let s='';let i=0;while(s.length<size){s+='function f'+seed+'_'+i+'(a,b){let s=0;for(let k=0;k<a;k++){s+=(k*'+i+'%7)^b}return s+'+i+'}\\n';i++}return "'use strict';(async function(){{"+s+"\\nreturn f"+seed+"_0(2,1)}})"}
const codes=[];for(let j=0;j<N;j++)codes.push(mod(j));
if(mode==='prep'){for(let j=0;j<N;j++){const sc=new vm.Script(codes[j],{filename:'/m'+j+'.js'});sc.runInThisContext()();const k=crypto.createHash('sha1').update('/m'+j+'.js').update('\\0').update(codes[j]).digest('hex');fs.writeFileSync(dir+'/'+k,sc.createCachedData())}process.exit(0)}
const t=process.hrtime.bigint();
for(let j=0;j<N;j++){const f='/m'+j+'.js';let cd;
 if(mode==='cache'){const k=crypto.createHash('sha1').update(f).update('\\0').update(codes[j]).digest('hex');try{cd=fs.readFileSync(dir+'/'+k)}catch{}}
 const sc=new vm.Script(codes[j],{filename:f,cachedData:cd}); if(cd&&sc.cachedDataRejected)throw new Error('rejected'); sc.runInThisContext()()}
console.log(Number(process.hrtime.bigint()-t)/1e3/N)`
writeFileSync(dir + '/child.cjs', child)
const sizes = [256, 1024, 2048, 4096, 8192, 16384, 65536]
const N = 50
for (const size of sizes) {
  const d = `${dir}/c${size}`; mkdirSync(d, { recursive: true })
  execFileSync('node', [dir + '/child.cjs', 'prep', size, d, N])
  const r = { plain: [], cache: [] }
  for (let i = 0; i < 9; i++) for (const m of ['plain', 'cache']) r[m].push(+execFileSync('node', [dir + '/child.cjs', m, size, d, N]).toString())
  const med = a => a.sort((x, y) => x - y)[a.length >> 1]
  console.log(JSON.stringify({ size, plain_us: +med(r.plain).toFixed(1), cache_us: +med(r.cache).toFixed(1) }))
}
