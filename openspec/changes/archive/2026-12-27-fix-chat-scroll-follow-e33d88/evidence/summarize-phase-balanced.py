#!/usr/bin/env python3
"""Validate and recompute all timing rounds, ABBA/BAAB contrasts, and diagnostic matches."""
import csv
import gzip
import json
import math
import sys
from pathlib import Path
from statistics import median

source = Path(sys.argv[1])
out = Path(sys.argv[2]) if len(sys.argv) > 2 else source
out.mkdir(parents=True, exist_ok=True)
order = {"S1": "ACCACAAC", "P1": "CAACACCA", "P2": "ACCACAAC", "S2": "CAACACCA"}
assets = {"A": {"index-Cp4jqEGH.js", "index-BO9Le3QG.css"}, "C": {"index-DpnqxqkJ.js", "index-Bb1NfhtT.css"}}
comparable = ("cpuRate", "revision", "node", "chromium", "playwright", "headless", "host", "viewport", "locale", "cache", "tailMs", "fixture")
switch_name = "keyboard-switch-during-30hz"
expected_phases = ["cold-standalone-chat", "task-tab-search-switch", "quiet-control", "text-burst-1", "text-burst-90", "text-30hz-3s",
                   "task-burst-without-workers", "task-burst-with-workers", "task-paced-without-workers", "task-paced-with-workers",
                   "foreground-keys-during-30hz", "foreground-keys-only", switch_name, "visible-split-and-team", "visible-tool-ends-paced"]
phase_names = ("<0", "[0,4)", ">=4")


def emit(name, keys, rows):
    with (out / f"{name}.csv").open("w", newline="") as file:
        writer = csv.DictWriter(file, keys, lineterminator="\n")
        writer.writeheader()
        writer.writerows({k: f"{v:.3f}" if isinstance(v, float) else v for k, v in row.items()} for row in rows)


def phase_bin(phase):
    return phase_names[0 if phase < 0 else 1 if phase < 4 else 2]


rounds = []
diagnostic = []
env_ref = None
for window, sequence in order.items():
    with gzip.open(source / f"{window}.json.gz", "rt") as file:
        report = json.load(file)
    env = report["environment"]
    assert env["primary"] == sequence[0] and set(env["productionAssets"]) == assets[sequence[0]]
    assert env["srcDirty"] == (sequence[0] == "C") and not env["baseline"] and env["rounds"] == len(sequence)
    invariant = {key: env[key] for key in comparable}
    if env_ref is None:
        env_ref = invariant
    assert invariant == env_ref
    assert env["cpuRate"] == 1 and env["tailMs"] == 600 and env["revision"] == "4995a719b4731687f7f9a795fc17d4bdd7a630ae"
    assert env["node"] == "v24.20.0" and env["playwright"] == "1.65.0" and env["chromium"] == "158.0.8127.18"
    assert env["viewport"] == {"width": 1440, "height": 1000} and env["locale"] == "zh-CN" and env["headless"]
    assert {k: env["fixture"][k] for k in ("main", "task", "history", "publicEvents")} == {"main": 124, "task": 100, "history": 15, "publicEvents": 500}
    assert [(r["round"], r["version"]) for r in report["rounds"]] == list(enumerate(sequence, 1))
    for row in report["rounds"]:
        rid = dict(window=window, block=1 + (row["round"] - 1) // 4, round=row["round"], version=row["version"])
        assert [s["name"] for s in row["samples"]] == expected_phases
        assert ("switchPhase" in row) == window.startswith("P")
        for sample in row["samples"]:
            phase, result, tasks = sample["name"], sample.get("result"), sample["longTasks"]
            assert tasks["count"] == len(tasks["entries"]) and all(t["duration"] >= 50 for t in tasks["entries"])
            assert tasks["longestMs"] == max((t["duration"] for t in tasks["entries"]), default=0)
            entry = dict(**rid, phase=phase, busy_ms=sample["rendererBusyMs"], long_task_count=tasks["count"], longest_task_ms=tasks["longestMs"],
                         action_ms=sample["actionMs"], wall_ms=sample["wallMs"], deltas=sample["replayReceived"].get("delta", 0),
                         same_writes=sample["storage"]["same"], changed_writes=sample["storage"]["changed"], key_count=None,
                         key_median_ms=None, switch_ms=None, delivery_ms=None)
            if phase in ("foreground-keys-during-30hz", "text-burst-90", "text-30hz-3s", switch_name):
                assert entry["deltas"] == 90
            if phase.startswith("foreground-keys-"):
                keys = result if isinstance(result, list) else result["keyToPaintMs"]
                count = 5 if phase == "foreground-keys-only" else 14
                assert len(keys) == entry["changed_writes"] == count and entry["same_writes"] == 0
                entry.update(key_count=count, key_median_ms=median(keys))
            if isinstance(result, dict):
                delivery = result.get("delivery", result.get("deliveryMs"))
                entry["delivery_ms"] = delivery["deliveryMs"] if isinstance(delivery, dict) else delivery
            if phase == switch_name:
                entry["switch_ms"] = result["switchToHistoryMs"]
                if window.startswith("P"):
                    p = row["switchPhase"]
                    assert math.isclose(p["secondNow"] - p["click"], entry["switch_ms"], abs_tol=1e-6)
                    assert isinstance(p["firstFound"], bool)
                    assert p["firstFound"] == (p["matchedRaf"] == p["firstRaf"])
                    offset = p["click"] - p["firstRaf"]
                    diagnostic.append(dict(**rid, bin=phase_bin(offset), phase_ms=offset, first_hit=p["firstFound"], switch_ms=entry["switch_ms"],
                                           click_ms=p["click"], first_raf_ms=p["firstRaf"], first_now_ms=p["firstNow"], match_raf_ms=p["matchedRaf"],
                                           confirm_raf_ms=p["secondRaf"], confirm_now_ms=p["secondNow"], click_to_first_now_ms=p["firstNow"] - p["click"],
                                           first_to_confirm_now_ms=p["secondNow"] - p["firstNow"], first_to_match_raf_ms=p["matchedRaf"] - p["firstRaf"],
                                           match_to_confirm_raf_ms=p["secondRaf"] - p["matchedRaf"], confirm_now_minus_raf_ms=p["secondNow"] - p["secondRaf"]))
            rounds.append(entry)

metric_names = ("switch_ms", "key_median_ms", "busy_ms", "long_task_count", "longest_task_ms", "delivery_ms", "action_ms", "wall_ms")
comparisons = []
for group in ("S1.1", "S1.2", "S1", "P1.1", "P1.2", "P1", "P2.1", "P2.2", "P2", "S2.1", "S2.2", "S2", "stock", "diagnostic"):
    def in_group(row):
        return (group in (row["window"], f"{row['window']}.{row['block']}") or
                (group == "stock" and row["window"].startswith("S")) or
                (group == "diagnostic" and row["window"].startswith("P")))

    for phase in expected_phases:
        samples = [r for r in rounds if in_group(r) and r["phase"] == phase]
        for metric in metric_names:
            data = [[r[metric] for r in samples if r["version"] == v and r[metric] is not None] for v in ("A", "C")]
            if not data[0]:
                assert not data[1]
                continue
            a, c = map(median, data)
            assert len(data[0]) == len(data[1])
            aa, cc = (d[1] - d[0] if len(d) == 2 else None for d in data)
            comparisons.append(dict(group=group, phase=phase, metric=metric, n_per_version=len(data[0]),
                                    A=a, C=c, C_minus_A=c-a, A2_minus_A1=aa, C2_minus_C1=cc))

matches = []
bins = []
matched = set()
for window in ("P1", "P2", "diagnostic"):
    for label in phase_names:
        selected = [r for r in diagnostic if r["bin"] == label and (r["window"] == window or window == "diagnostic")]
        a, c = ([r for r in selected if r["version"] == v] for v in ("A", "C"))
        a_ms, c_ms = (median(r["switch_ms"] for r in d) if d else None for d in (a, c))
        bins.append(dict(window=window, bin=label, A_n=len(a), C_n=len(c), A_ms=a_ms, C_ms=c_ms,
                         C_minus_A=c_ms-a_ms if a and c else None))
        if window == "diagnostic":
            continue
        candidates = sorted((abs(x["phase_ms"] - y["phase_ms"]), x["round"], y["round"], x, y) for x in a for y in c)
        for gap, i, j, x, y in candidates:
            if gap > 2:
                break
            if (window, i) in matched or (window, j) in matched:
                continue
            matched.update(((window, i), (window, j)))
            matches.append(dict(window=window, bin=label, A_round=i, C_round=j, A_phase_ms=x["phase_ms"], C_phase_ms=y["phase_ms"],
                                phase_gap_ms=gap, A_ms=x["switch_ms"], C_ms=y["switch_ms"], C_minus_A=y["switch_ms"]-x["switch_ms"]))

emit("rounds", tuple(rounds[0]), rounds)
emit("medians", tuple(comparisons[0]), comparisons)
emit("diagnostic", (*diagnostic[0], "matched"), [dict(**r, matched=(r["window"], r["round"]) in matched) for r in diagnostic])
emit("diagnostic-bins", tuple(bins[0]), bins)
emit("diagnostic-matches", ("window", "bin", "A_round", "C_round", "A_phase_ms", "C_phase_ms", "phase_gap_ms", "A_ms", "C_ms", "C_minus_A"), matches)
