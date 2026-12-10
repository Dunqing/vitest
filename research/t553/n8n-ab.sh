#!/usr/bin/env bash
# Interleaved A/B on n8n packages/frontend/@n8n/design-system (vitest 5.0.1 patched with
# patch-vitest-5.0.1.cjs). Usage: n8n-ab.sh <outdir> <rounds>; needs Node 26 on PATH.
set -u
OUT=$1; ROUNDS=${2:-5}; mkdir -p $OUT; cd /home/user/n8n-io/n8n/packages/frontend/@n8n/design-system
run() { local name=$1; shift; local s e t; s=$(date +%s.%N)
  t=$( { TIMEFORMAT='%U %S'; time env "$@" npx vitest run > $OUT/$name.log 2>&1; } 2>&1 ); e=$(date +%s.%N)
  echo "{\"cfg\":\"${name%%.*}\",\"round\":\"${name##*.}\",\"wall\":$(echo "$e - $s" | bc),\"user_sys\":\"$t\",\"tests\":\"$(grep -m1 -E '^ +Tests ' $OUT/$name.log | tr -s ' ')\"}" >> $OUT/runs.jsonl; }
envs_off="NODE_DISABLE_COMPILE_CACHE=1"
envs_ncc="NODE_COMPILE_CACHE=$OUT/cache-ncc VITEST_INLINE_CODE_CACHE=0"
envs_icc2k="NODE_COMPILE_CACHE=$OUT/cache-icc VITEST_INLINE_CODE_CACHE_MIN=2048"
cfgs=(off ncc icc2k)
for c in ncc icc2k; do v=envs_$c; run $c.warm ${!v}; done
for r in $(seq 1 $ROUNDS); do for i in 0 1 2; do c=${cfgs[$(( (i + r) % 3 ))]}; v=envs_$c; run $c.$r ${!v}; done; done
