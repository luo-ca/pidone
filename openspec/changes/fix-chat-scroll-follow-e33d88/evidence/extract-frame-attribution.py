#!/usr/bin/env python3
"""Extract renderer evidence around recorded Chat switch and key frames.

Usage: python3 extract-frame-attribution.py /path/to/diagnostic-raw > frames.json
Each run directory contains the generated trace-frame-*.json and its
Playwright stock-shape.json from the diagnostic, not the stock benchmark.
"""
from collections import defaultdict
import json
from pathlib import Path
import re
import sys


def event_type(event):
    return event.get('args', {}).get('data', {}).get('type')


def payload(event, origin):
    row = {'name': event['name'], 'offsetUs': event['ts'] - origin}
    if 'dur' in event:
        row['durationUs'] = event['dur']
    if event_type(event):
        row['eventType'] = event_type(event)
    if event['name'] == 'Layout':
        data = event['args']['beginData']
        row.update({k: data[k] for k in ('dirtyObjects', 'totalObjects', 'partialLayout')})
    return row


def window(events, marks, start_event, end_mark):
    target = next(x for x in events if x['name'] == 'EventDispatch' and event_type(x) == start_event
                  and x['ts'] <= marks[0]['ts'] < x['ts'] + x.get('dur', 0))
    start = target['ts']
    end = end_mark['ts']
    return {
        'dispatch': payload(target, start),
        'markers': [payload(x, start) for x in marks],
        'renderer': [payload(x, start) for x in events if start <= x['ts'] <= end],
    }


def extract(path, phase):
    data = json.loads(path.read_text())
    trace = data['traceEvents']
    names = {'EventDispatch', 'Layout', 'UpdateLayoutTree', 'Paint', 'Commit', 'BeginMainThreadFrame', 'FireAnimationFrame'}
    marks = [x for x in trace if x.get('name', '').startswith(('frame:switch:', 'frame:key:'))]
    assert marks, path
    thread = (marks[0]['pid'], marks[0]['tid'])
    events = sorted((x for x in trace if x.get('name') in names and (x['pid'], x['tid']) == thread), key=lambda x: x['ts'])
    if 'switch' in phase:
        marks = sorted((x for x in marks if x['name'].startswith('frame:switch:')), key=lambda x: x['ts'])
        assert marks[0]['name'] == 'frame:switch:click' and marks[-1]['name'] == 'frame:switch:next', path
        return window(events, marks, 'click', marks[-1])
    # measureKeys installs a listener in each phase. The older mixed-phase
    # listener is still registered during the purely typist phase; count
    # only marks belonging to the requested run's own listener.
    text = 'draft' if phase == 'foreground-keys-only' else 'benchmarkdraft'
    by_key = defaultdict(dict)
    for x in marks:
        match = re.fullmatch(fr'frame:key:{text}:(\d+):(down|input|ready|next)', x['name'])
        if match:
            index, step = match.groups()
            by_key[int(index)][step] = x
    assert sorted(by_key) == list(range(len(text))), (path, sorted(by_key))
    return [window(events, [m[s] for s in ('down', 'input', 'ready', 'next')], 'keydown', m['next'])
            for _, m in sorted(by_key.items())]


root = Path(sys.argv[1])
result = {}
for raw in sorted(root.iterdir()):
    if not raw.is_dir():
        continue
    benchmark = json.loads((raw / 'stock-shape.json').read_text())
    trace = {}
    for path in sorted(raw.glob('trace-frame-*.json')):
        phase = path.stem.removeprefix('trace-frame-')
        trace[phase] = extract(path, phase)
    result[raw.name] = {'environment': benchmark['environment'], 'benchmark': benchmark['rounds'][0]['samples'], 'trace': trace}
print(json.dumps(result, ensure_ascii=False, indent=2))
