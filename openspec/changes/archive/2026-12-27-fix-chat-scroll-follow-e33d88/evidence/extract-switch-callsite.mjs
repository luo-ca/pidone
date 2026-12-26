// Run from the repository (to look up the existing Vite source-map dependency):
// node <script> <trace.json> <tested assets dir> <hidden-map assets dir>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

const [tracePath, assets, mappedAssets] = process.argv.slice(2);
const local = createRequire(join(process.cwd(), 'package.json'));
const { TraceMap, originalPositionFor, sourceContentFor } = createRequire(local.resolve('vite/package.json'))('@jridgewell/trace-mapping');
const events = JSON.parse(readFileSync(tracePath)).traceEvents;
const markers = events.filter(event => event.name.startsWith('frame:switch:'));
const mark = markers.find(event => event.name === 'frame:switch:click');
const contains = (outer, inner) => outer.pid === inner.pid && outer.tid === inner.tid &&
  outer.ts <= inner.ts && inner.ts + (inner.dur ?? 0) <= outer.ts + outer.dur;
const dispatches = events.filter(event => event.name === 'EventDispatch' && event.args?.data?.type === 'click' && contains(event, mark));
if (dispatches.length !== 1) throw new Error('Expected one native click containing the switch marker');
const [dispatch] = dispatches;
const clickEvents = events.filter(event => contains(dispatch, event));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const bundles = new Map();

function mapFrame(frame) {
  const asset = basename(new URL(frame.url).pathname);
  let bundle = bundles.get(asset);
  if (!bundle) {
    const tested = readFileSync(join(assets, asset));
    if (!tested.equals(readFileSync(join(mappedAssets, asset))))
      throw new Error(`Map build differs from tested asset: ${asset}`);
    bundle = { hash: sha256(tested), lines: tested.toString().split('\n'),
      map: new TraceMap(readFileSync(join(mappedAssets, `${asset}.map`), 'utf8')) };
    bundles.set(asset, bundle);
  }
  const line = frame.lineNumber;
  const column = frame.columnNumber - 1; // trace is 1-based; source-map columns are 0-based (UTF-16).
  const original = originalPositionFor(bundle.map, { line, column });
  const text = sourceContentFor(bundle.map, original.source);
  const generatedLine = bundle.lines[line - 1];
  return { asset, line, column: column + 1, function: frame.functionName,
    generated: generatedLine.slice(Math.max(0, column - 24), column + 48),
    original: { ...original, source: original.source.replace(/^.*?(?=(src\/|node_modules\/))/, ''), column: original.column + 1,
      text: text?.split('\n')[original.line - 1]?.trim() } };
}

const layout = clickEvents.filter(event => event.name === 'Layout' || event.name === 'UpdateLayoutTree');
const main = layout.filter(event => event.name === 'Layout').reduce((a, b) => a.dur > b.dur ? a : b);
const invalidationsThroughMain = clickEvents.filter(event => event.ts <= main.ts + main.dur &&
  /InvalidationTracking$|^InvalidateLayout$|^StyleResolver::ResolveStyle$/.test(event.name));
const count = (events, key) => Object.fromEntries(Object.entries(events.reduce((counts, event) => {
  const k = key(event);
  counts[k] = (counts[k] ?? 0) + 1;
  return counts;
}, {})).sort(([a], [b]) => a.localeCompare(b)));
const rows = layout.map(event => {
  const { stackTrace, dirtyObjects, totalObjects, elementCount } = event.args.beginData;
  return { event: event.name, clickOffsetUs: event.ts - dispatch.ts, durationUs: event.dur, dirtyObjects,
    totalObjects, elementCount, roots: event.args.endData?.layoutRoots?.map(root => ({ name: root.nodeName, depth: root.depth })),
    stack: stackTrace?.slice(0, 3).map(mapFrame) };
});
console.log(JSON.stringify({ assets: Object.fromEntries(Array.from(bundles, ([asset, bundle]) => [asset, bundle.hash])),
  click: { pid: dispatch.pid, tid: dispatch.tid, ts: dispatch.ts, durationUs: dispatch.dur },
  markers: markers.map(event => ({ name: event.name, clickOffsetUs: event.ts - dispatch.ts })),
  rows, invalidationsThroughMain: count(invalidationsThroughMain, event => event.name),
  layoutInvalidationGroups: count(invalidationsThroughMain.filter(event => event.name === 'LayoutInvalidationTracking'), event => {
    const { reason, nodeName } = event.args.data;
    return `${reason} | ${nodeName?.replace(/S-[0-9a-f]+/g, 'S-<fixture>')}`;
  }) }, null, 2));
