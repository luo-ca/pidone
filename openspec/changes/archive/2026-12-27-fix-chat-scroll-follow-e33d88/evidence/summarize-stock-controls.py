"""Check stock attachments and emit every phase/round plus paired medians (CSV)."""
import argparse
import csv
import json
from pathlib import Path
from statistics import median

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('raw', type=Path, help='new raw/stock-controls directory')
p.add_argument('historical', type=Path, help='previous raw/native-reflow directory')
p.add_argument('out', type=Path, help='output directory (will not overwrite CSV files)')
p.add_argument('--reverse', action='store_true', help='require one reverse 1x block')
a = p.parse_args()

metrics = ['key_to_paint_ms', 'switch_to_history_ms', 'busy_ms', 'long_count', 'longest_ms']
assets = {'A': ['index-BO9Le3QG.css', 'index-Cp4jqEGH.js'], 'C': ['index-Bb1NfhtT.css', 'index-DpnqxqkJ.js']}
reference = {mode: json.loads((a.historical / f'AC-A-{mode}-4x.json').read_text()) for mode in ('wb', 'fg')}
rows, pairs = [], []

def read_run(path, suite, mode, cpu, version, run):
    data = json.loads(Path(f'{path}.json').read_text())
    log = Path(f'{path}.log').read_text()
    env = data['environment']
    assert '1 passed' in log and log.count(f'{cpu}x CPU round ') == 3, path
    assert env['baseline'] is False and env['cpuRate'] == cpu and env['rounds'] == 3, path
    assert env['productionAssets'] == assets[version] and env['srcDirty'] == (version == 'C'), path
    for k, v in reference[mode]['environment'].items():
        if k not in ('productionAssets', 'srcDirty', 'collectedAt', 'cpuRate'):
            assert env[k] == v, (path, k)
    assert [r['round'] for r in data['rounds']] == [1, 2, 3], path
    expected = [s['name'] for s in reference[mode]['rounds'][0]['samples']]
    measured = {name: [] for name in expected}
    for r in data['rounds']:
        assert [s['name'] for s in r['samples']] == expected, path
        for s in r['samples']:
            name = s['name']
            result = s.get('result') or {}
            keys = result if isinstance(result, list) else result.get('keyToPaintMs', [])
            storage = s['storage']
            count, longest, entries = (s['longTasks'][k] for k in ('count', 'longestMs', 'entries'))
            assert count == len(entries) and longest == max((e['duration'] for e in entries), default=0), (path, name)
            if (mode == 'fg' and name.startswith('foreground-')) or name in (
                'text-burst-90', 'text-30hz-3s', 'foreground-keys-during-30hz', 'keyboard-switch-during-30hz',
            ):
                assert s['replayReceived']['delta'] == 90, (path, name)
            if name == 'foreground-keys-during-30hz':
                assert len(keys) == storage['changed'] == 14, path
            if name == 'foreground-keys-only':
                assert len(keys) == storage['changed'] == 5, path
            if name == 'foreground-follow-30hz-3s':
                assert len(keys) == 12, path
                if version == 'C' and result['distanceFromBottom'] != 0:
                    print(f"Nonzero C follow distance: {path.name}, round {r['round']}: {result['distanceFromBottom']}")
            switch = None if isinstance(result, list) else result.get('switchToHistoryMs')
            if name.endswith('switch-during-30hz'):
                assert isinstance(switch, (int, float)) and 0 < switch <= 10000, path
            values = [median(keys) if keys else None, switch, s['rendererBusyMs'], count, longest]
            measured[name].append(values)
            rows.append([suite, run, env['collectedAt'], version, mode, cpu, name, r['round'], *values])
    return measured


def compare(root, suite, mode, cpu, sides):
    left, right = (read_run(root / label, suite, mode, cpu, v, label) for label, v in sides)
    compare_samples(suite, mode, cpu, sides[0][0], sides[1][0], left, right)
    return left, right


def compare_samples(suite, mode, cpu, l_label, r_label, left, right):
    for name in left:
        for metric, xs, ys in zip(metrics, zip(*left[name]), zip(*right[name])):
            if xs[0] is not None:
                m, n = median(xs), median(ys)
                pairs.append([suite, mode, cpu, name, metric, l_label, r_label, m, n, n - m])

for block in ('B1', 'B2'):
    for mode in ('wb', 'fg'):
        pooled = {}
        for v in ('A', 'C'):
            first, second = compare(a.raw / 'controls', f'{block}-{v}{v}', mode, 4,
                                    [(f'{block}.{n}-{v}-{mode}-4x', v) for n in (1, 2)])
            pooled[v] = {name: first[name] + second[name] for name in first}
        compare_samples(f'{block}-pooled-AC', mode, 4, f'{block}.1+.2-A-{mode}-4x',
                        f'{block}.1+.2-C-{mode}-4x', pooled['A'], pooled['C'])
for mode in ('wb', 'fg'):
    compare(a.raw / 'controls', 'AC-1x', mode, 1, [(f'AC-{v}-{mode}-1x', v) for v in 'AC'])
    if a.reverse:
        compare(a.raw / 'reverse-1x', 'CA-1x', mode, 1, [(f'CA-{v}-{mode}-1x', v) for v in 'CA'])
    for order in ('AC', 'CA'):
        compare(a.historical, f'{order}-prior-4x', mode, 4, [(f'{order}-{v}-{mode}-4x', v) for v in order])

for filename, header, data in [
    ('rounds.csv', ['pair', 'run', 'collected_at', 'build', 'mode', 'cpu', 'phase', 'round', *metrics], rows),
    ('medians.csv', ['pair', 'mode', 'cpu', 'phase', 'metric', 'left', 'right', 'left_median', 'right_median', 'right_minus_left'], pairs),
]:
    with (a.out / filename).open('x', newline='') as file:
        writer = csv.writer(file, lineterminator='\n')
        writer.writerow(header)
        writer.writerows([f'{x:.2f}' if isinstance(x, float) else x for x in row] for row in data)
print(f'Validated {len(rows)} round/phase rows and {len(pairs)} median comparisons.')
