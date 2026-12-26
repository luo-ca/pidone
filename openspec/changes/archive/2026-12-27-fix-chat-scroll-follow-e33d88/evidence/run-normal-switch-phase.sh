#!/usr/bin/env bash
# Usage: bash evidence/run-normal-switch-phase.sh /path/to/pidone-native-reflow.yRmqsa NEW_OUTPUT_DIR
set -eu -o pipefail
D=$(realpath "$1")
R=$(realpath -m "$2")
E=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
export HOST=127.0.0.1
unset PIDONE_E2E_PORT PIDONE_E2E_HTTPS_PORT PIDONE_E2E_RUN PIDONE_E2E_OUTPUT PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_CHAT_SCROLL_BASE PIDONE_CHAT_SCROLL_BENCH
mkdir "$R"
exec > >(tee "$R/progress.log") 2>&1
T=$(mktemp -d /tmp/pidone-normal-switch.XXXXXX)
trap 'rm -rf -- "$T"' EXIT
fixture=tests/browser/workbench-updates-benchmark.spec.ts
stock_hash=964c127d766aa9bad92619fe390724d8e0d4227b16dc306d504dcc04f7b27544
state() { date -Ins; uptime; }
verify() {
  local ver=$1
  git rev-parse HEAD
  sha256sum -c "$E/raw/native-reflow/assets-$ver.sha256"
  sha256sum dist/web/index.html "$fixture" tests/browser/{workbench-updates.fixture,chat-scroll.fixture}.ts tests/e2e-server.ts playwright.config.ts scripts/isolated-playwright.ts
}
echo 'Plan: 1x diagnostic only; AC-A, AC-C; CA-C, CA-A; 3 stock rounds per command.'
state
uname -srmo
lscpu | grep '^Model name:'
node -v
pnpm -v
sha256sum "$E/normal-switch-phase.patch"
for ver in A C; do
  src=A; [[ $ver != C ]] || src=app
  echo "Original $ver"
  (cd "$D/$src"; verify "$ver"; printf '%s  %s\n' "$stock_hash" "$fixture" | sha256sum -c -)
  cp -a --reflink=auto "$D/$src" "$T/$ver"
  (
    cd "$T/$ver"
    git apply "$E/normal-switch-phase.patch"
    echo "Diagnostic $ver"
    verify "$ver"
    pnpm exec playwright --version
  )
done
failed=0
for label in AC-A AC-C CA-C CA-A; do
  rc=0; jsonrc=0
  echo "START $label"
  state
  (cd "$T/${label##*-}"; PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e "$fixture" --grep 'workbench production measurement at 1x CPU' --workers=1) > "$R/$label.log" 2>&1 || rc=$?
  node - "$R/$label.log" "$R/$label.json" <<'NODE' || jsonrc=$?
const fs = require('node:fs');
const path = require('node:path');
const [log, dest] = process.argv.slice(2);
const runs = fs.readFileSync(log, 'utf8').split('\n').filter(line => line.startsWith('{"port":')).map(line => JSON.parse(line));
const attachments = runs.flatMap(({output}) => fs.readdirSync(output, { recursive: true }).filter(f => path.basename(f) === 'workbench-updates-1x.json').map(f => path.join(output, f)));
if (attachments.length !== 1) throw new Error(`Expected one report, found ${attachments.length}`);
fs.copyFileSync(attachments[0], dest);
console.log(`JSON ${attachments[0]}`);
NODE
  printf 'END %s rc=%s json_rc=%s %s\n' "$label" "$rc" "$jsonrc" "$(date -Ins)"
  if ((rc || jsonrc)); then failed=1; fi
done
for ver in A C; do
  src=A; [[ $ver != C ]] || src=app
  echo "Post-run original $ver"
  (cd "$D/$src"; verify "$ver"; printf '%s  %s\n' "$stock_hash" "$fixture" | sha256sum -c -)
done
exit "$failed"
