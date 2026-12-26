#!/usr/bin/env python3
"""Join Playwright protocol calls to renderer trace intervals (diagnostic only)."""

import argparse
from collections import Counter
from datetime import datetime
import gzip
import json
from pathlib import Path
import re


def join(trace, log, protocol_output=None):
    clocks, calls, api = [], [], []
    inflight, metrics, excerpt = {}, [], []
    for line in log.read_text().splitlines():
        if line.startswith('WB-CLOCK '):
            clocks.append(json.loads(line.removeprefix('WB-CLOCK ')))
            excerpt.append(line)
        if len(clocks) != 1:
            continue
        response = re.search(r'RECV \{"id":(\d+),"result":\{"metrics":\[', line)
        if response and 'LOG TRUNCATED' not in line:
            data = json.loads(line[line.index('{'):])
            report = {m['name']: m['value'] * 1000 for m in data['result']['metrics']}
            if 'Timestamp' in report and 'TaskDuration' in report:
                metrics.append({'id': data['id'], 'traceMs': report['Timestamp'], 'busyMs': report['TaskDuration']})
                excerpt.append(line)
        if line[24:].startswith(' pw:api '):
            excerpt.append(line)
            api.append({'epochMs': datetime.fromisoformat(line[:24]).timestamp() * 1000, 'message': line[32:]})
        sent = re.search(r'SEND ► \{"id":(\d+),"method":"Runtime.evaluate".*?(captureSnapshot\([^)]*\))', line)
        if sent:
            epoch = datetime.fromisoformat(line[:24]).timestamp() * 1000
            inflight[sent[1]] = {'id': int(sent[1]), 'sentEpochMs': epoch, 'call': sent[2].replace('\\', '')}
            excerpt.append(line)
        received = re.search(r'RECV \{"id":(\d+).*?"wallTime":(\d+),"collectionTime":([\d.]+)', line)
        if received and received[1] in inflight:
            calls.append({**inflight.pop(received[1]), 'snapshotEpochMs': int(received[2]), 'collectionMs': float(received[3]),
                          'receivedEpochMs': datetime.fromisoformat(line[:24]).timestamp() * 1000})
            # Preserve protocol ID and the snapshot's two timing fields only.
            excerpt.append(f'{line[:24]} pw:protocol ◀ RECV {{"id":{received[1]},"wallTime":{received[2]},"collectionTime":{received[3]}}}')
    if protocol_output:
        protocol_output.write_text('\n'.join(excerpt) + '\n')
    begin, end = clocks
    # BOTH RTT bounds must be consistent, allowing 1 ms Date.now() truncation.
    lower = max(clock['start'] - clock['traceMs'] for clock in clocks)
    upper = min(clock['end'] + 1 - clock['traceMs'] for clock in clocks)
    assert lower <= upper, clocks
    offset = (lower + upper) / 2
    text = gzip.decompress(trace.read_bytes()).decode() if trace.suffix == '.gz' else trace.read_text()
    events = json.loads(text)['traceEvents']
    renderer = {(e['pid'], e['tid']) for e in events if e['name'] == 'thread_name' and e['args']['name'] == 'CrRendererMain'}
    wall = lambda us: us / 1000 + offset
    duration = lambda e: e['dur'] / 1000
    rows = sorted((e for e in events if (e['pid'], e['tid']) in renderer and e['ph'] == 'X'), key=lambda e: (e['ts'], -e['dur']))
    evaluators = Counter((e['pid'], e['tid']) for e in rows if e['name'] == 'EvaluateScript')
    pid, tid = evaluators.most_common(1)[0][0] if evaluators else max(renderer, key=lambda t: sum(e['dur'] for e in rows if t == (e['pid'], e['tid'])))
    rows = [e for e in rows if (e['pid'], e['tid']) == (pid, tid)]
    scripts = [e for e in rows if e['name'] == 'EvaluateScript']
    assert len(scripts) == len(calls), (len(scripts), len(calls))
    # Match in order, requiring each snapshot's CDP request/response and in-page
    # wallTime to overlap the traced execution (allow 2 ms clock rounding).
    for script, call in zip(scripts, calls):
        start, finish = wall(script['ts']), wall(script['ts'] + script['dur'])
        assert call['sentEpochMs'] - 2 <= start <= finish <= call['receivedEpochMs'] + 2, (script, call)
        assert abs(finish - call['snapshotEpochMs']) <= 2, (script, call)
        call.update(traceStartMs=round(script['ts'] / 1000 - begin['traceMs'], 3), traceDurationMs=duration(script),
                    finishMinusSnapshotMs=round(finish - call['snapshotEpochMs'], 3))

    def measure(group):
        return {'count': len(group), 'ms': round(sum(map(duration, group)), 3)}

    tasks, active = [], None
    for event in rows:
        if event['name'] == 'RunTask' and (active is None or event['ts'] >= active['ts'] + active['dur']):
            active = event
            tasks.append((event, []))
        elif active is not None and event['ts'] < active['ts'] + active['dur']:
            tasks[-1][1].append(event)
    buckets = {name: [] for name in ('snapshot', 'nativeInput', 'rendering', 'streamTimers', 'other')}
    for task, children in tasks:
        names = {e['name'] for e in children}
        if 'EvaluateScript' in names:
            bucket = 'snapshot'
        elif any(e['name'] == 'EventDispatch' and e.get('args', {}).get('data', {}).get('type') == 'input' for e in children):
            bucket = 'nativeInput'
        elif names & {'PrePaint', 'Paint', 'UpdateLayoutTree', 'Layout', 'FireAnimationFrame', 'Commit'}:
            bucket = 'rendering'
        elif 'TimerFire' in names:
            bucket = 'streamTimers'  # includes other timers, notably the tail deadline
        else:
            bucket = 'other'
        buckets[bucket].append(task)
    # The official TaskDuration endpoints are the first two metric replies
    # between the begin/end sync calls. Exclude the latter sync response.
    start_metric, stop_metric, end_sync = metrics
    assert end_sync['traceMs'] == end['traceMs'], metrics
    in_busy = lambda e: start_metric['traceMs'] <= e['ts'] / 1000 < stop_metric['traceMs']
    costs = {name: measure([e for e in rows if e['name'] == name]) for name in (
        'Layout', 'UpdateLayoutTree', 'PrePaint', 'Paint', 'ScrollLayer', 'MajorGC', 'MinorGC', 'V8.GC_MC_INCREMENTAL', 'EvaluateScript')}
    gc = [{'name': e['name'], 'startMs': round(e['ts'] / 1000 - begin['traceMs'], 3), 'ms': duration(e), **e.get('args', {})}
          for e in rows if e['name'] in {'MajorGC', 'MinorGC'}]
    return {'clockBoundsEpochMinusTraceMs': [lower, upper], 'clocks': clocks, 'renderer': [pid, tid],
            'protocolSnapshots': calls, 'apiCalls': api, 'costs': costs, 'gc': gc,
            'exclusiveTopLevelTasks': {name: measure(group) for name, group in buckets.items()},
            'metricWindow': {'start': start_metric, 'stop': stop_metric,
                             'rendererBusyMs': round(stop_metric['busyMs'] - start_metric['busyMs'], 3),
                             'bucketsByTaskStart': {name: measure([event for event in group if in_busy(event)])
                                                    for name, group in buckets.items()},
                             'snapshotEvalByStart': measure([e for e in scripts if in_busy(e)])}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('trace', type=Path)
    parser.add_argument('protocol_log', type=Path)
    parser.add_argument('--protocol-output', type=Path, help='retain only the correlated protocol evidence')
    args = parser.parse_args()
    print(json.dumps(join(args.trace, args.protocol_log, args.protocol_output), indent=2, ensure_ascii=False))
