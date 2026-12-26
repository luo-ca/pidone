#!/usr/bin/env bash
# bash run-composited-history.sh /tmp/pidone-native-reflow.yRmqsa NEW_OUTPUT_DIR AC
set -euo pipefail
D=$(realpath "$1")
R=$(realpath -m "$2")
order=${3:-AC}
[[ $order == AC || $order == CA ]]
E=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH" HOST=127.0.0.1 GIT_OPTIONAL_LOCKS=0
unset PORT PIDONE_E2E_PORT PIDONE_E2E_HTTPS_PORT PIDONE_E2E_RUN PIDONE_E2E_OUTPUT PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_CHAT_SCROLL_BASE PIDONE_CHAT_SCROLL_BENCH PIDONE_REOPEN_SHORT PIDONE_WORKBENCH_PREVIEW DEBUG PWDEBUG
export PIDONE_WORKBENCH_BENCH=1
mkdir "$R"
exec > >(tee "$R/progress.log") 2>&1
T=$(mktemp -d /tmp/pidone-composited-history.XXXXXX)
trap 'rm -rf -- "$T"' EXIT
mkdir "$T/tmp" "$R/frames"
export TMPDIR="$T/tmp" PIDONE_COMPOSITE_RAW="$R/frames"
export PIDONE_PHASE_PRIMARY=${order:0:1} PIDONE_PHASE_ORDER=$order
fixture=tests/browser/workbench-updates-benchmark.spec.ts
revision=4995a719b4731687f7f9a795fc17d4bdd7a630ae
state() {
  date -Ins
  uptime
  taskset -pc $$
  ps -eo pid,ppid,stat,pcpu,comm --sort=-pcpu | awk 'NR<=12'
  cg="/sys/fs/cgroup$(awk -F: 'NR==1 {print $3}' /proc/self/cgroup)"
  if [[ -r "$cg/cpu.pressure" ]]; then head -2 "$cg/cpu.pressure"; fi
}
state
uname -srmo
lscpu | grep -E '^(Model name:|CPU\(s\):)'
node -v
pnpm -v
sha256sum "$E"/{composited-history-plan.md,run-composited-history.sh,prepare-phase-balanced.py,normal-switch-phase.patch,prepare-composited-history.py,composited-history-capture.ts}
for v in A C; do
  src=A html=8066f746b35af49ebbaccc2ae465d48fdb5f8c860b27b98e324914b5d20b935a
  if [[ $v == C ]]; then src=app; html=281a7e9de1db208d0edd9fc7376a14105ed3fab49d7790b230db7ed66906ec4d; fi
  cp -a --reflink=auto "$D/$src" "$T/$v"
  (
    cd "$T/$v"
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
    git apply "$E/normal-switch-phase.patch"
    python3 "$E/prepare-phase-balanced.py"
    python3 "$E/prepare-composited-history.py"
    cp "$E/composited-history-capture.ts" tests/browser/
    sha256sum "$fixture" playwright.config.ts tests/browser/composited-history-capture.ts
    pnpm exec playwright --version
  )
done
diff -qr "$T/A/src/server" "$T/C/src/server"
for f in "$fixture" playwright.config.ts tests/{e2e-ownership,helpers,project-server,fakes}.ts; do cmp "$T/A/$f" "$T/C/$f"; done
for f in src/web/{components/chat.tsx,components/chat-scroll.ts,i18n/chat-ui.messages.ts,message-navigation.ts,workspace.css}; do
  cmp "$T/C/$f" "$E/../../../../$f"
  sha256sum "$T/C/$f"
done
free_port() {
  node -e 'const s=require("node:net").createServer(); s.listen(0,"127.0.0.1",()=>{console.log(s.address().port); s.close()})'
}
p=$(free_port); q=$(free_port); [[ $p != "$q" ]]
export PIDONE_E2E_PORT=$p PIDONE_PHASE_SECOND_PORT=$q PIDONE_PHASE_SECOND_ROOT="$T/${order:1:1}"
printf 'START %s at %s/%s\n' "$order" "$p" "$q"
rc=0
(
  cd "$T/$PIDONE_PHASE_PRIMARY"
  pnpm test:e2e "$fixture" --grep 'workbench production measurement at 1x CPU' --workers=1
) > "$R/playwright.log" 2>&1 || rc=$?
printf 'END %s rc=%s %s\n' "$order" "$rc" "$(date -Ins)"
[[ -z $(ss -Hlnt "sport = :$p or sport = :$q") ]]
echo "CLOSED $p $q"
((rc == 0)) || exit "$rc"
output=$(python3 -c 'import json,sys; print(next(json.loads(l)["output"] for l in open(sys.argv[1]) if l.startswith("{\"port\":")))' "$R/playwright.log")
mapfile -t jsons < <(find "$output/results" -name workbench-updates-1x.json -type f)
[[ ${#jsons[@]} == 1 ]]
gzip -n -c "${jsons[0]}" > "$R/workbench-updates-1x.json.gz"
cmp "${jsons[0]}" <(gzip -dc "$R/workbench-updates-1x.json.gz")
sha256sum "${jsons[0]}"
for v in A C; do (cd "$T/$v" && sha256sum -c "$E/raw/native-reflow/assets-$v.sha256"); done
state
