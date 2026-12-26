#!/usr/bin/env python3
"""Recompute per-round timings and paired medians from the diagnostic attachments."""
import csv
import json
import math
from pathlib import Path
from statistics import median
import sys

root = Path(sys.argv[1])
fields = ("total_ms", "click_to_first_now_ms", "first_to_confirm_now_ms", "click_to_first_raf_ms",
          "first_raf_to_match_raf_ms", "match_raf_to_confirm_raf_ms", "first_now_minus_raf_ms",
          "confirm_now_minus_raf_ms", "busy_ms", "long_task_count", "longest_task_ms")
rounds = []
for label in ("AC-A", "AC-C", "CA-C", "CA-A"):
    report = json.loads((root / f"{label}.json").read_text())
    env = report["environment"]
    assert env["cpuRate"] == 1 and env["node"] == "v24.20.0" and env["rounds"] == 3
    assert {"A": "index-Cp4jqEGH.js", "C": "index-DpnqxqkJ.js"}[label[-1]] in env["productionAssets"]
    assert [row["round"] for row in report["rounds"]] == [1, 2, 3]
    for row in report["rounds"]:
        p = row["switchPhase"]
        stage = next(s for s in row["samples"] if s["name"] == "keyboard-switch-during-30hz")
        total = stage["result"]["switchToHistoryMs"]
        assert stage["replayReceived"]["delta"] == 90
        assert math.isclose(p["secondNow"] - p["click"], total, abs_tol=1e-6)
        assert isinstance(p["firstFound"], bool)
        if p["firstFound"]:
            assert p["matchedRaf"] == p["firstRaf"]
        values = (total, p["firstNow"] - p["click"], p["secondNow"] - p["firstNow"],
                  p["firstRaf"] - p["click"], p["matchedRaf"] - p["firstRaf"],
                  p["secondRaf"] - p["matchedRaf"], p["firstNow"] - p["firstRaf"],
                  p["secondNow"] - p["secondRaf"], stage["rendererBusyMs"],
                  stage["longTasks"]["count"], stage["longTasks"]["longestMs"])
        rounds.append({"run": label, "round": row["round"], "first_found": p["firstFound"], **dict(zip(fields, values))})


def emit(filename, header, rows):
    with (root / filename).open("w", newline="") as out:
        writer = csv.DictWriter(out, header, lineterminator="\n")
        writer.writeheader()
        writer.writerows({k: f"{v:.3f}" if isinstance(v, float) else v for k, v in row.items()} for row in rows)


emit("rounds.csv", ("run", "round", "first_found", *fields), rounds)
medians = []
for order in ("AC", "CA"):
    for metric in fields:
        a, c = (median(r[metric] for r in rounds if r["run"] == f"{order}-{v}") for v in ("A", "C"))
        medians.append(dict(order=order, metric=metric, A=a, C=c, C_minus_A=c-a))
emit("medians.csv", ("order", "metric", "A", "C", "C_minus_A"), medians)
