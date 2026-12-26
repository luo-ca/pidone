#!/usr/bin/env python3
"""Generate the isolated switch-only CDP stack diagnostic; leave dist untouched."""
from pathlib import Path
import runpy
import sys

runpy.run_path(str(Path(__file__).with_name('prepare-frame-attribution.py')))
root = Path('tests/browser')
source = (root / 'frame-attribution-diagnostic.spec.ts').read_text()


def replace(old, new):
    global source
    assert source.count(old) == 1, old
    source = source.replace(old, new)


replace('if (!/^(foreground-(switch-during-30hz|keys-during-30hz|keys-only)|keyboard-switch-during-30hz)$/.test(name))',
        'if (name !== "foreground-switch-during-30hz")')
categories = 'devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack'
if '--invalidations' in sys.argv:
    categories += ',disabled-by-default-devtools.timeline.invalidationTracking'
replace('devtools.timeline,blink.user_timing,input,latencyInfo,cc,benchmark,viz,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame', categories)
replace('`trace-frame-${name}.json`', '`trace-callsite-${name}.json`')
(root / 'switch-callsite-diagnostic.spec.ts').write_text(source)
