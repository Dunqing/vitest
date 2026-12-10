#!/usr/bin/env bash
# Interleaved A/B of Node compile cache (NCC) and the inline V8 code cache prototype (ICC)
# on test/unit --project forks. Usage: ab.sh <outdir> <rounds>
set -u
OUT=$1; ROUNDS=${2:-3}; mkdir -p $OUT; cd "$(dirname "$0")/../../test/unit"
V=../../packages/vitest/vitest.mjs
run() { # name, env...
  local name=$1; shift
  local s e; s=$(date +%s.%N)
  local t; t=$( { TIMEFORMAT='%U %S'; time env "$@" node $V run --project forks > $OUT/$name.log 2>&1; } 2>&1 )
  local rc=$?; e=$(date +%s.%N)
  local passed; passed=$(grep -m1 -E '^ +Tests ' $OUT/$name.log | tr -s ' ')
  echo "{\"cfg\":\"${name%%.*}\",\"round\":\"${name##*.}\",\"wall\":$(echo "$e - $s" | bc),\"user_sys\":\"$t\",\"tests\":\"$passed\"}" >> $OUT/runs.jsonl
}
read -r -a cfgs <<< "${CFGS:-off ncc ncc_icc auto auto_icc}"
C=${CACHE:-$OUT}
envs_off="NODE_DISABLE_COMPILE_CACHE=1"
envs_ncc="NODE_COMPILE_CACHE=$C/cache-ncc VITEST_INLINE_CODE_CACHE=0"
envs_ncc_icc="NODE_COMPILE_CACHE=$C/cache-both"
envs_auto="VITEST_INLINE_CODE_CACHE=0"
envs_auto_icc="VITEST_INLINE_CODE_CACHE=1"
envs_icc0="NODE_COMPILE_CACHE=$C/cache-both"
envs_icc4k="NODE_COMPILE_CACHE=$C/cache-both VITEST_INLINE_CODE_CACHE_MIN=4096"
envs_icc16k="NODE_COMPILE_CACHE=$C/cache-both VITEST_INLINE_CODE_CACHE_MIN=16384"
# warmup: fills fsModuleCache and the persistent caches
[ -n "${CACHE:-}" ] || for c in ncc ncc_icc; do v=envs_$c; run $c.warm ${!v}; done
for r in $(seq 1 $ROUNDS); do
  n=${#cfgs[@]}
  for i in $(seq 0 $((n-1))); do c=${cfgs[$(( (i + r) % n ))]}; v=envs_$c; run $c.$r ${!v}; done
done
