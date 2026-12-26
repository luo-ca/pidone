#!/usr/bin/env python3
"""Summarize unchanged workbench timing and optional CDP key traces."""

import argparse
import json
from pathlib import Path
from statistics import median


def timing(files):
    rows = []
    for path in files:
        report = json.loads(path.read_text())
        for run in report['rounds']:
            phases = {}
            for phase in run['samples']:
                name = phase['name']
                if name not in {'foreground-keys-during-30hz', 'foreground-keys-only', 'keyboard-switch-during-30hz'}:
                    continue
                result = phase['result']
                keys = result if isinstance(result, list) else result.get('keyToPaintMs')
                phases[name] = {
                    'rendererBusyMs': round(phase['rendererBusyMs'], 2),
                    'keyToPaintMs': keys,
                    'keyToPaintMedianMs': round(median(keys), 2) if keys else None,
                    'switchToHistoryMs': result.get('switchToHistoryMs') if isinstance(result, dict) else None,
                    'longTasks': phase['longTasks'],
                    'delivery': result.get('delivery') if isinstance(result, dict) else None,
                    'replayReceived': phase['replayReceived'],
                    'storage': phase['storage'],
                }
            rows.append({'file': path.name, 'assets': report['environment']['productionAssets'], 'round': run['round'], 'phases': phases})
    return rows


def trace(path):
    events = json.loads(path.read_text())['traceEvents']
    renderers = {(e['pid'], e['tid']) for e in events
                 if e['name'] == 'thread_name' and e.get('args', {}).get('name') == 'CrRendererMain'}
    rows = [e for e in events if (e['pid'], e['tid']) in renderers and e['ph'] == 'X' and 'dur' in e]
    pid, tid = max(renderers, key=lambda thread: sum(e['dur'] for e in rows if (e['pid'], e['tid']) == thread and e['name'] == 'RunTask'))
    rows = [e for e in rows if (e['pid'], e['tid']) == (pid, tid)]

    def measure(group):
        return {'count': len(group), 'ms': round(sum(e['dur'] for e in group) / 1000, 2)}

    events_by_name = {name: measure([e for e in rows if e['name'] == name]) for name in
                      ('RunTask', 'EvaluateScript', 'Layout', 'UpdateLayoutTree', 'PrePaint', 'Paint', 'ScrollLayer')}
    ordered = sorted(rows, key=lambda e: (e['ts'], -e['dur']))
    top_tasks = [task for task in ordered if task['name'] == 'RunTask'
                 and not any(outer['name'] == 'RunTask' and outer['ts'] <= task['ts']
                             and outer['ts'] + outer['dur'] >= task['ts'] + task['dur'] and outer['dur'] > task['dur']
                             for outer in ordered)]
    buckets = {name: [] for name in ('nativeInput', 'evaluation', 'rendering', 'other')}
    for task in top_tasks:
        children = [e for e in ordered if e is not task and task['ts'] <= e['ts']
                    and e['ts'] + e['dur'] <= task['ts'] + task['dur']]
        names = {e['name'] for e in children}
        if any(e['name'] == 'EventDispatch' and e.get('args', {}).get('data', {}).get('type') == 'input' for e in children):
            bucket = 'nativeInput'
        elif 'EvaluateScript' in names:
            bucket = 'evaluation'
        elif names & {'PrePaint', 'Paint', 'UpdateLayoutTree', 'Layout', 'FireAnimationFrame', 'Commit'}:
            bucket = 'rendering'
        else:
            bucket = 'other'
        buckets[bucket].append(task)
    return {'events': events_by_name, 'exclusiveTopLevelTasks': {key: measure(tasks) for key, tasks in buckets.items()}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reports', type=Path, nargs='+')
    parser.add_argument('--trace', type=Path, action='append', default=[])
    args = parser.parse_args()
    print(json.dumps({'timing': timing(args.reports), 'traces': {path.name: trace(path) for path in args.trace}}, indent=2))
