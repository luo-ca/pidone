#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const [base, candidate] = process.argv.slice(2);
if (!base || !candidate) {
  console.error('Usage: node scripts/soft-hover-report.mjs BASE_DIR CANDIDATE_DIR > report.md');
  process.exit(1);
}
const files = ['desktop-zh.json', 'split-zh.json', 'narrow-zh.json', 'narrow-en.json', 'team.json'];
const same = resolve(base) === resolve(candidate);
const fmt = value => value == null ? '—' : String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const id = node => node ? `${node.tag}.${node.className || ''}[${node.aria || ''}]` : 'missing';
function summarise(r) {
  const enter = r.phases?.enter?.frames, leave = r.phases?.leave?.frames;
  if (!enter?.length || !leave?.length) throw new Error(`${r.label}: missing enter/leave frames`);
  const frames = [...enter, ...leave];
  // Portals are document-wide, so timing is explicitly provisional, not target attribution.
  const tip = f => (f.tips || []).find(t => t.visible) || (f.after?.visible && !['none', 'normal', '""'].includes(f.after.content) ? f.after : null);
  const first = enter.find(f => tip(f));
  const full = enter.find(f => Number(tip(f)?.effectiveOpacity) >= .999);
  const styles = ['surface', 'before', 'after'].map(key => {
    const vals = [...new Set(enter.map(f => `${f[key]?.background}/${f[key]?.opacity}/${f[key]?.radius}`))];
    const mid = vals.length > 2 ? vals[Math.floor(vals.length / 2)] : 'no distinct intermediate sampled';
    return `${key}: ${vals[0]} → ${vals.at(-1)}; mid ${mid}`;
  }).join('; ');
  const focus = [...new Set(frames.map(f => id(f.focus)))].join(' → ');
  const rects = frames.map(f => f.target?.rect).filter(r => r && r.width > 0 && r.height > 0);
  const dx = rects.length ? Math.max(...rects.map(r => Math.abs(r.x - rects[0].x))) : null;
  const dy = rects.length ? Math.max(...rects.map(r => Math.abs(r.y - rects[0].y))) : null;
  const scroll = frames.flatMap(f => (f.scrollports || []).map(p => `${id(p.node)}:${p.left},${p.top} (${p.width}×${p.height}/${p.clientWidth}×${p.clientHeight})`));
  const windows = frames.map(f => `${f.windowScroll?.x},${f.windowScroll?.y}`);
  return { timing: `${fmt(first?.t)} / ${fmt(full?.t)} ms`, styles, focus, geometry: dx == null ? 'no mounted rect' : `max Δx/y ${dx.toFixed(1)}/${dy.toFixed(1)} px; mounted ${rects.length}/${frames.length}`, scroll: `window ${[...new Set(windows)].join('; ')}; ports ${[...new Set(scroll)].join('; ') || 'none'}` };
}
console.log('# Soft hover observational comparison\n');
console.log(same ? '**PARSER SELF-CHECK: identical input; NOT a candidate comparison.**\n' : `Baseline: \`${base}\`; candidate: \`${candidate}\`.\n`);
console.log('Times are first sampled visible / first sampled effective opacity ≥ 0.999, relative to pointer event; not exact thresholds. Tips include document-wide known portals and ::after; association, clipping and occlusion require checking text, position, hit records and PNGs. Native titles are not measured. Colors/radii list target and pseudo surfaces, not an automatic determination of the painted surface. No pass/fail is implied.\n');
for (const file of files) {
  const datasets = [base, candidate].map(dir => JSON.parse(readFileSync(join(dir, file), 'utf8')));
  console.log(`## ${file}\n`);
  datasets.forEach((d, i) => console.log(`- ${i ? (same ? 'Repeated baseline input' : 'Candidate input') : 'Baseline'}: SHA ${d.sha}, browser ${d.browser}, viewport ${d.viewport?.width}×${d.viewport?.height}, locale ${d.locale || 'not recorded'}, split ${d.split ?? 'not recorded'}`));
  const labels = new Set(datasets.flatMap(d => d.report.map(r => r.label)));
  for (const label of labels) {
    console.log(`\n### ${label}\n`);
    for (let i = 0; i < 2; i++) {
      const r = datasets[i].report.find(r => r.label === label);
      if (!r) { console.log(`- ${i ? (same ? 'Repeated baseline' : 'Candidate') : 'Baseline'}: MISSING`); continue; }
      const s = summarise(r);
      console.log(`- **${i ? (same ? 'Repeated baseline' : 'Candidate') : 'Baseline'}**: tip ${fmt(s.timing)}; ${fmt(s.styles)}. Focus: ${fmt(s.focus)}. Geometry: ${s.geometry}. Scroll: ${fmt(s.scroll)}.`);
    }
  }
  console.log();
}
console.log('Inspect target-specific PNGs and JSON frame tips/text/rect, pointerHit and hitAtTargetCenter; absence of a mounted rectangle is excluded from geometry, not proof of stability. Scroll reports sampled offsets and scroll/client extents, not continuous motion. Focus identity is tag/class/aria only; distinct matching nodes cannot be distinguished. Compare scenarios and actual painted surface manually, including 7px exceptions and state changes.');
