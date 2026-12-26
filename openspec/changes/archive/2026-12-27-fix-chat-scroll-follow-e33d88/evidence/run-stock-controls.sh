#!/usr/bin/env bash
# Usage: bash evidence/run-stock-controls.sh /path/to/pidone-native-reflow.yRmqsa OUTPUT_DIR [controls|reverse-1x]
set -eu -o pipefail
D=$(realpath "$1")
R=$(realpath -m "$2")
phase=${3:-controls}
E=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
export HOST=127.0.0.1
unset PIDONE_E2E_PORT PIDONE_E2E_HTTPS_PORT PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_CHAT_SCROLL_BASE PIDONE_WORKBENCH_BENCH PIDONE_CHAT_SCROLL_BENCH
# Refuse to overwrite a prior phase, even on a rerun.
mkdir -p "$R"
mkdir "$R/$phase"
R="$R/$phase"
exec > >(tee "$R/progress.log") 2>&1
fixture=tests/browser/workbench-updates-benchmark.spec.ts
state() {
  date -Ins
  uptime
  ps -eo pid,ppid,stat,pcpu,comm --sort=-pcpu | head -12 || true
}
verify() {
  local ver=$1 dir=$2
  (
    cd "$dir"
    git rev-parse HEAD
    sha256sum -c "$E/raw/native-reflow/assets-$ver.sha256"
    sha256sum dist/web/index.html
    printf '%s  %s\n' 964c127d766aa9bad92619fe390724d8e0d4227b16dc306d504dcc04f7b27544 "$fixture" | sha256sum -c -
    sha256sum "$fixture" tests/browser/{workbench-updates.fixture,chat-scroll.fixture}.ts tests/e2e-server.ts playwright.config.ts scripts/isolated-playwright.ts
    rg -o '/assets/index-[^" ]+' dist/web/index.html
    pnpm exec playwright --version
  )
}
run() {
  local block=$1 ver=$2 mode=$3 cpu=$4
  local dir="$D/A" name='workbench production measurement' key=PIDONE_WORKBENCH_BENCH file=workbench-updates
  local label="$block-$ver-$mode-${cpu}x" rc=0 jsonrc=0
  [[ $ver != C ]] || dir="$D/app"
  if [[ $mode == fg ]]; then name='chat foreground scroll measurement'; key=PIDONE_CHAT_SCROLL_BENCH; file=chat-foreground; fi
  echo "START $label"
  state
  (cd "$dir" && env "$key=1" pnpm test:e2e "$fixture" --grep "$name at ${cpu}x CPU" --workers=1) > "$R/$label.log" 2>&1 || rc=$?
  node - "$R/$label.log" "$file-${cpu}x.json" "$R/$label.json" <<'NODE' || jsonrc=$?
const fs = require('node:fs');
const path = require('node:path');
const [log, name, dest] = process.argv.slice(2);
const invocations = fs.readFileSync(log, 'utf8').split('\n').filter(l => l.startsWith('{"port":')).map(l => JSON.parse(l));
const matches = invocations.flatMap(({output}) => fs.readdirSync(output, { recursive: true }).filter(f => path.basename(f) === name).map(f => path.join(output, f)));
if (matches.length !== 1) throw new Error(`Expected one result attachment, found ${matches.length}`);
fs.copyFileSync(matches[0], dest);
console.log(`JSON ${matches[0]}`);
NODE
  printf 'END %s rc=%s json_rc=%s %s\n' "$label" "$rc" "$jsonrc" "$(date -Ins)"
  if ((rc || jsonrc)); then failed=1; fi
}
failed=0
case "$phase" in
  controls) echo 'Plan: 4x block 1 WB A1 A2 C1 C2 then FG C1 C2 A1 A2; block 2 FG A1 A2 C1 C2 then WB C1 C2 A1 A2; 1x WB A C then FG A C.' ;;
  reverse-1x) echo 'Conditional 1x check, only if initial 1x A/C has a direction disagreement on a previously flagged metric: FG C A then WB C A.' ;;
  *) exit 2 ;;
esac
state
uname -srmo
node -v
pnpm -v
verify A "$D/A"
verify C "$D/app"
if [[ $phase == controls ]]; then
  for m in wb fg; do
    order=(A C); [[ $m == wb ]] || order=(C A)
    for v in "${order[@]}"; do for n in 1 2; do run "B1.$n" "$v" "$m" 4; done; done
  done
  for m in fg wb; do
    order=(C A); [[ $m == wb ]] || order=(A C)
    for v in "${order[@]}"; do for n in 1 2; do run "B2.$n" "$v" "$m" 4; done; done
  done
  for m in wb fg; do for v in A C; do run AC "$v" "$m" 1; done; done
else
  for m in fg wb; do for v in C A; do run CA "$v" "$m" 1; done; done
fi
verify A "$D/A"
verify C "$D/app"
exit "$failed"
