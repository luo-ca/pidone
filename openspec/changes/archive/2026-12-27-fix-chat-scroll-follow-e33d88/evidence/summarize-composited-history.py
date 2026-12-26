#!/usr/bin/env python3
"""Index every recorded PNG using its round's exact lossless marker crop, offline (Pillow)."""
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw


def load(file):
    return json.loads(file.read_text())


def write_csv(path, rows):
    with path.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def ms(value):
    return round(value, 3)


def index_round(path):
    capture = load(path / "capture.json")
    reference = load(path / "reference.json")
    frames = capture["frames"]
    assert capture["receivedFirst"] and not capture["ackErrors"]
    assert [f.name for f in sorted(path.glob("frame-*.png"))] == [f["file"] for f in frames]
    assert reference["dpr"] == 1
    text, clip = reference["text"], reference["clip"]
    x, y, r, b = (text[k] for k in ("left", "top", "right", "bottom"))
    box = (math.floor(x), math.floor(y), math.ceil(r), math.ceil(b))
    panel = (box[0] - 8, box[1] - 5, box[2] + 8, box[3] + 6)
    assert clip["left"] <= panel[0] < panel[2] <= clip["right"]
    assert clip["top"] <= panel[1] < panel[3] <= clip["bottom"]
    reference_img = Image.open(path / "reference.png").convert("RGB")
    target = reference_img.crop(box)
    assert sum(1 for pixel in target.getdata() if max(pixel) < 150) > 0
    strip = Image.new("RGB", (548, 38 * (len(frames) + 1)), "white")
    draw = ImageDraw.Draw(strip)
    strip.paste(reference_img.crop(panel), (320, 0))
    draw.text((0, 6), "Reference: prepared target history", fill="black")

    phase, input_time = capture["phase"], capture["input"]
    assert input_time["trusted"] and input_time["clickTrusted"]
    input_ms, click = input_time["key"], phase["click"]
    second = phase["secondNow"] - click
    sample = capture["switchSample"]
    replay_done = sample["result"]["replayDoneMs"] - input_ms
    assert abs(second - sample["result"]["switchToHistoryMs"]) < 0.001
    assert sample["replayReceived"]["delta"] == 90
    origin = capture["before"]["before"]["origin"]
    offsets = []
    for side in ("before", "after"):
        reading = capture[side]
        assert reading["before"]["origin"] == origin == reading["after"]["origin"]
        monotonic = reading["monotonicSeconds"] * 1000
        offsets.append((monotonic - reading["after"]["now"], monotonic - reading["before"]["now"]))
    offset_lo, offset_hi = max(lo for lo, _ in offsets), min(hi for _, hi in offsets)
    assert offset_lo <= offset_hi

    rows = []
    previous = None
    for i, frame in enumerate(frames, 1):
        file = path / frame["file"]
        image = Image.open(file).convert("RGB")
        assert image.size == (reference["width"], reference["height"])
        match = ImageChops.difference(target, image.crop(box)).getbbox() is None
        meta = frame["metadata"]
        monotonic = meta["monotonicTimestamp"] * 1000
        assert previous is None or previous < monotonic
        epoch = meta["timestamp"] * 1000
        lo, hi = monotonic - offset_hi - input_ms, monotonic - offset_lo - input_ms
        epoch_relative = epoch - origin - input_ms
        assert lo <= epoch_relative <= hi
        rows.append(dict(round=path.name, png=file.relative_to(path.parent.parent), exact_marker=int(match),
                         monotonic_after_enter_lower_ms=ms(lo), monotonic_after_enter_upper_ms=ms(hi),
                         epoch_after_enter_ms=ms(epoch_relative), receipt_minus_frame_epoch_ms=ms(frame["receivedEpochMs"] - epoch),
                         previous_frame_gap_ms="" if previous is None else ms(monotonic - previous),
                         sha256=hashlib.sha256(file.read_bytes()).hexdigest()))
        previous = monotonic
        strip.paste(image.crop(panel), (320, i * 38))
        label = "target" if match else "not target"
        draw.text((0, i * 38 + 6), f"{file.stem}    {epoch_relative:+.2f} ms    {label}", fill="black")
    strip.save(path / "preview-strip.png")
    positive = next(i for i, row in enumerate(rows) if row["exact_marker"])
    first = rows[positive]
    assert positive > 0 and rows[0]["monotonic_after_enter_upper_ms"] < 0
    assert any(row["exact_marker"] for row in rows[positive + 1:])
    assert not rows[-1]["exact_marker"] and rows[-1]["monotonic_after_enter_lower_ms"] > replay_done
    confirm_from_enter = second + click - input_ms
    return rows, dict(round=path.name, frames=len(rows), first_observed_target_png=first["png"],
                      click_after_enter_ms=ms(click - input_ms), first_check_hit=int(phase["firstFound"]),
                      click_minus_first_raf_arg_ms=ms(click - phase["firstRaf"]),
                      enter_to_first_check_ms=ms(phase["firstNow"] - input_ms),
                      click_to_stock_confirmation_ms=ms(second),
                      earliest_target_after_enter_lower_ms=first["monotonic_after_enter_lower_ms"],
                      earliest_target_after_enter_upper_ms=first["monotonic_after_enter_upper_ms"],
                      earliest_target_after_enter_epoch_ms=first["epoch_after_enter_ms"],
                      target_minus_stock_confirmation_lower_ms=ms(first["monotonic_after_enter_lower_ms"] - confirm_from_enter),
                      target_minus_stock_confirmation_upper_ms=ms(first["monotonic_after_enter_upper_ms"] - confirm_from_enter),
                      target_minus_previous_frame_ms=first["previous_frame_gap_ms"],
                      replay_done_after_enter_ms=ms(replay_done), replay_deltas=sample["replayReceived"]["delta"],
                      switch_busy_ms=ms(sample["rendererBusyMs"]),
                      long_tasks=sample["longTasks"]["count"], longest_ms=sample["longTasks"]["longestMs"])


def main(path):
    frames, rounds = [], []
    for folder in sorted((path / "frames").iterdir()):
        images, row = index_round(folder)
        frames.extend(images)
        rounds.append(row)
    write_csv(path / "frame-index.csv", frames)
    write_csv(path / "rounds.csv", rounds)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
