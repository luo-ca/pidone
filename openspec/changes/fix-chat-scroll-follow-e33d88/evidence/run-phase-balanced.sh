#!/usr/bin/env bash
# Usage: bash evidence/run-phase-balanced.sh /path/to/pidone-native-reflow.yRmqsa NEW_OUTPUT_DIR
set -euo pipefail
D=$(realpath "$1")
R=$(realpath -m "$2")
E=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH" HOST=127.0.0.1 GIT_OPTIONAL_LOCKS=0
unset PORT PIDONE_E2E_PORT PIDONE_E2E_HTTPS_PORT PIDONE_E2E_RUN PIDONE_E2E_OUTPUT PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_CHAT_SCROLL_BASE PIDONE_CHAT_SCROLL_BENCH PIDONE_REOPEN_SHORT PIDONE_WORKBENCH_PREVIEW DEBUG PWDEBUG
export PIDONE_WORKBENCH_BENCH=1
mkdir "$R"
exec > >(tee "$R/progress.log") 2>&1
T=$(mktemp -d /tmp/pidone-phase-balanced.XXXXXX)
trap 'rm -rf -- "$T"' EXIT
mkdir "$T/tmp"
export TMPDIR="$T/tmp"
fixture=tests/browser/workbench-updates-benchmark.spec.ts
revision=4995a719b4731687f7f9a795fc17d4bdd7a630ae
versions() {
  for v in A C; do
    local src=A html=8066f746b35af49ebbaccc2ae465d48fdb5f8c860b27b98e324914b5d20b935a
    if [[ $v == C ]]; then src=app; html=281a7e9de1db208d0edd9fc7376a14105ed3fab49d7790b230db7ed66906ec4d; fi
    (cd "$D/$src"
      test "$(git rev-parse HEAD)" = "$revision"
      printf '%s HEAD %s\n' "$v" "$revision"
      sha256sum -c "$E/raw/native-reflow/assets-$v.sha256" - <<SUM
$html  dist/web/index.html
964c127d766aa9bad92619fe390724d8e0d4227b16dc306d504dcc04f7b27544  $fixture
42e7bc6fafe0a956382cae97b5a2aa0d6ac80168bee06e93f17f440093eff0b9  tests/browser/workbench-updates.fixture.ts
204b1d9f7ae7015477fa87535fe24e57c721bbe8d241628fd7c14760150ea1f4  tests/browser/chat-scroll.fixture.ts
3166af209690940cf59d21217cb9da279d6d4932cfb7ebfd5e699a7c0ef6d458  tests/e2e-server.ts
6250bf8e46cf68f70abbbc6d2da9a8e608133c4dab198561b272b8ed79171580  playwright.config.ts
10f49be3de6d9dc9e80dce349ee0c42493b8221573ff9726f733c1ed9fe9bc6c  scripts/isolated-playwright.ts
SUM
      rg -o '/assets/index-[^" ]+' dist/web/index.html
      sha256sum tests/{e2e-ownership,helpers,project-server,fakes}.ts
    )
  done
  diff -qr "$D/A/src/server" "$D/app/src/server"
  for f in tests/{e2e-ownership,helpers,project-server,fakes}.ts; do cmp "$D/A/$f" "$D/app/$f"; done
  for f in src/web/{components/chat.tsx,components/chat-scroll.ts,i18n/chat-ui.messages.ts,message-navigation.ts,workspace.css}; do
    cmp "$D/app/$f" "$E/../../../../$f"
    sha256sum "$D/app/$f"
  done
}
state() {
  date -Ins
  uptime
  ps -eo pid,ppid,stat,pcpu,comm --sort=-pcpu | awk 'NR<=12'
  taskset -pc $$
  for f in cpu.max cpu.stat cpu.pressure cpuset.cpus.effective; do
    if [[ -r $CG/$f ]]; then printf '%s:\n' "$f"; head -20 "$CG/$f"; fi
  done
}
CG="/sys/fs/cgroup$(awk -F: 'NR==1 {print $3}' /proc/self/cgroup)"
echo 'Fixed order S1 A C C A C A A C; P1 C A A C A C C A; P2 A C C A C A A C; S2 C A A C A C C A.'
state
uname -srmo
lscpu | grep -E '^(Model name:|CPU\(s\):)'
for f in /sys/devices/system/cpu/cpu{0,12,23}/cpufreq/scaling_{governor,min_freq,max_freq}; do printf '%s: ' "$f"; head -1 "$f"; done
node -v
pnpm -v
sha256sum "$E/phase-balanced-plan.md" "$E/run-phase-balanced.sh" "$E/prepare-phase-balanced.py" "$E/normal-switch-phase.patch"
versions
for mode in S P; do
  for v in A C; do
    src=A; [[ $v != C ]] || src=app
    cp -a --reflink=auto "$D/$src" "$T/$mode$v"
    (
      cd "$T/$mode$v"
      [[ $mode != P ]] || git apply "$E/normal-switch-phase.patch"
      python3 "$E/prepare-phase-balanced.py"
      echo "Prepared $mode$v"
      sha256sum "$fixture" playwright.config.ts
      sha256sum -c "$E/raw/native-reflow/assets-$v.sha256"
      pnpm exec playwright --version
    )
  done
  cmp "$T/${mode}A/$fixture" "$T/${mode}C/$fixture"
  cmp "$T/${mode}A/playwright.config.ts" "$T/${mode}C/playwright.config.ts"
done
free_port() {
  node -e 'const s=require("node:net").createServer(); s.listen(0,"127.0.0.1",()=>{console.log(s.address().port); s.close()})'
}
run() {
  local label=$1 primary=$2 secondary=$3 order=$4 mode=${1:0:1} p q rc=0
  p=$(free_port); q=$(free_port); [[ $p != "$q" ]]
  printf 'START %s primary=%s(%s) secondary=%s(%s) order=%s\n' "$label" "$primary" "$p" "$secondary" "$q" "$order"
  state
  (
    cd "$T/$mode$primary"
    export PIDONE_E2E_PORT="$p" PIDONE_PHASE_SECOND_PORT="$q" PIDONE_PHASE_SECOND_ROOT="$T/$mode$secondary"
    export PIDONE_PHASE_PRIMARY="$primary" PIDONE_PHASE_ORDER="$order"
    pnpm test:e2e "$fixture" --grep 'workbench production measurement at 1x CPU' --workers=1
  ) > "$R/$label.log" 2>&1 || rc=$?
  printf 'END %s rc=%s %s\n' "$label" "$rc" "$(date -Ins)"
  local listeners
  listeners=$(ss -Hlnt "sport = :$p or sport = :$q")
  if [[ -n $listeners ]]; then echo "Unexpected listener on trial ports $p/$q"; return 1; fi
  echo "CLOSED $p $q"
  ((rc == 0)) || return "$rc"
  local output
  output=$(python3 -c 'import json, sys; print(next(json.loads(l)["output"] for l in open(sys.argv[1]) if l.startswith("{\"port\":")))' "$R/$label.log")
  mapfile -t jsons < <(find "$output/results" -name workbench-updates-1x.json -type f)
  [[ ${#jsons[@]} == 1 ]]
  gzip -n -c "${jsons[0]}" > "$R/$label.json.gz"
  cmp "${jsons[0]}" <(gzip -dc "$R/$label.json.gz")
  sha256sum "${jsons[0]}"
}
run S1 A C ACCACAAC
run P1 C A CAACACCA
run P2 A C ACCACAAC
run S2 C A CAACACCA
state
versions
