import type { BenchmarkTask } from "./tasks.js";

// The two scopes in each family start from the same broken core. No solution
// from the smaller task is carried into the larger one's repository.
const evidence = {
  title: "Validate the evidence for a versioned release",
  criteria: [
    "In release/materials.mjs implement selectFiles(release, entries). Skip null and malformed entries. Only keep entries with matching task and version, a nonblank string id and title, and an exact file key present in release.files with matching digest. Keys are relative slash-separated paths. Reject empty, dot, parent and backslash segments. Return unique ids in first valid order. Invalid rows do not reserve ids.",
    "In release/checks.mjs implement failures(release, events, phase). For each name in release.required, use only the last check (type='check') in input order matching task, version, phase and name. Only ok === true passes. Return missing or failing names in required order, ignoring unrelated checks.",
    "In release/report.mjs implement inspect(release, entries, events) returning exactly {ids, failed, eligible}. Use both modules for the candidate phase. Eligibility requires at least one valid file and no failed or missing checks. Preserve every caller-owned input, including nested data.",
  ],
  files: {
    "release/materials.mjs": `export function selectFiles(release, entries) {
  return entries.filter(row => row?.version === release.version).map(row => row.id);
}
`,
    "release/checks.mjs": `export function failures(release, events, phase) {
  return release.required.filter(name => !events.some(e => e.name === name && e.ok));
}
`,
    "release/report.mjs": `import { selectFiles } from './materials.mjs';
import { failures } from './checks.mjs';
export function inspect(release, entries, events) {
  const ids = selectFiles(release, entries);
  const failed = failures(release, events, 'candidate');
  return { ids, failed, eligible: !failed.length };
}
`,
  },
};
const navigation = {
  title: "Keep request history and chat state isolated in a workspace",
  criteria: [
    "In panel/requests.mjs implement requests(rows, work, source). Keep only this work's rows. Deduplicate by id with the largest integer revision winning, last row wins ties, retaining first-seen id order. Apply the source filter AFTER deduplication ('all' means any source). Preserve caller data.",
    "In panel/navigation.mjs implement navigate(state, event) as a pure reducer. The initial state has {work, screen:'chat', draft, focus, service}. An open event from chat enters 'list', saves the original focus as returnFocus, sets focus to 'requests' and list to {source:'all',page:1,scroll:0}. Position events on the list replace list with event.list. Detail from list sets screen='detail', id=event.id and focus='result'.",
    "Back from detail removes id and restores list with focus='requests'. Back from list or close from either panel restores the exact original chat state. Preserve draft, service and unrelated fields. Events for another work, unsupported types and transitions from the wrong screen are no-ops. Never cancel a request on navigation.",
  ],
  files: {
    "panel/requests.mjs": `export function requests(rows, work, source) {
  return rows.filter(row => row.work === work && (source === 'all' || row.source === source));
}
`,
    "panel/navigation.mjs": `export function navigate(state, event) {
  if (event.type === 'open') return { ...state, screen: 'list' };
  if (event.type === 'detail') return { ...state, id: event.id, screen: 'detail' };
  return { ...state, screen: 'chat' };
}
`,
  },
};

export const moduleTasks = {
  T09: evidence,
  T10: {
    title: "Deliver a version-bound release review and replay pipeline",
    criteria: [
      ...evidence.criteria,
      "In release/review.mjs implement replay(release, entries, events). Use event.type for actions approve, apply and return. Process events in order for this task and version only. Start with the supplied entries and no checks. Use inspect to determine eligibility as events arrive. Append events {type:'append',entry} add evidence as they arrive. Check events have type='check'. Recompute eligibility after each update. Before applying, report 'blocked' while ineligible and 'review' when eligible. An eligible auto release is 'ready' immediately.",
      "For mode='human', only an approve event while eligible that names the exact current base (event.base === release.base) makes it 'ready'. Questions, stale approvals and early approvals have no effect. A failed required candidate check invalidates approval even after retest. An eligible return event before application makes this version terminal 'returned'. Only a matching-base apply event while ready advances to 'applied'.",
      "While applied accept only integrated checks. Ignore checks sent before application for this phase. All required latest integrated checks must pass for 'completed'. A failing retest reopens 'applied'. Duplicate apply and approval events must not reset results. replay returns exactly {status, ids, pending} with ids from accepted materials and pending equal to candidate failures before apply, integrated failures after. Do not mutate any input.",
      "In release/inbox.mjs implement inbox(bundles) for {release, entries, events} items. Keep the highest numeric version per task before filtering, last wins ties, preserving first task order. Return only status='review' as {task, version, ids}. In cli.mjs read an array of bundles from stdin and print exactly one JSON line with {results, inbox}. Results are replay outputs in input order. Support empty input arrays. Use the library modules.",
    ],
    files: {
      ...evidence.files,
      "release/review.mjs": `import { inspect } from './report.mjs';
export function replay(release, entries, events) {
  const {eligible, ids, failed} = inspect(release, entries, events);
  return { status: eligible ? 'ready' : 'blocked', ids, pending: failed };
}
`,
      "release/inbox.mjs": `import { replay } from './review.mjs';
export function inbox(bundles) {
  return bundles.map(({release, entries, events}) => replay(release, entries, events));
}
`,
      "cli.mjs": `import {readFileSync} from 'node:fs';
import {inbox} from './release/inbox.mjs';
console.log(JSON.stringify(inbox(JSON.parse(readFileSync(0, 'utf8')))));
`,
    },
  },
  T11: navigation,
  T12: {
    title: "Coordinate workspace navigation, concurrent settings saves and command execution",
    criteria: [
      ...navigation.criteria,
      "Implement edit(state,event) in settings/editor.mjs. State is a dictionary keyed by file. Edit events {type:'edit',file,text} create or update {text, revision, saved, pending, error}. Start revision at 1 and saved at 0. Increment each edit, keep the pending request, clear error to null. Initially pending=null. Save events {type:'save',file,token} snapshot the current dirty revision into pending={token,revision}, replacing older requests. Clean saves and unknown files are no-ops.",
      "A matching {type:'ack',file,token,ok} clears pending. On success advance saved only to the sent revision and clear error. On failure preserve saved and set error='failed'. Never lose newer edits, mix files, or accept stale acknowledgements. Expose dirty(state) as sorted file names whose revision exceeds saved. Use immutable updates.",
      "Implement search(commands,work,query) in commands/palette.mjs. Include allowed===true commands for this work before global commands (work=null), stable within groups. Every whitespace-separated query token must occur in the combined id and label, case insensitive. Return ids. Implement key(ids,index,event) returning {index,run,close}. ArrowDown/ArrowUp wrap, Enter runs the indexed id and closes, Escape closes. Ignore composition events (isComposing), other keys and missing selections. For empty lists index=-1. Default run=null and close=false.",
      "Implement update(state,event) in workspace.mjs for {panel,editor,commands,query,index,executed}. Ignore events whose work differs from panel.work. Route navigation and editor events to the two reducers. On type='key' events (event.key is the key name) rerun search and key using the current permissions. Enter may execute only if the selected id also equals event.expectedId. Stale Enter is a no-op. Append successful ids to executed. Closing sets query=null and index=-1. Ignore keys while closed. Preserve all other state, including drafts during navigation. Keep modules usable independently.",
    ],
    files: {
      ...navigation.files,
      "settings/editor.mjs": `export function edit(state, event) {
  return { ...state, [event.file]: {text: event.text, revision: 1, saved: 0} };
}
export function dirty(state) { return Object.keys(state); }
`,
      "commands/palette.mjs": `export function search(commands, work, query) {
  return commands.filter(c => c.label.includes(query)).map(c => c.id);
}
export function key(ids, index, event) {
  return {index, run: ids[index], close: true};
}
`,
      "workspace.mjs": `import {navigate} from './panel/navigation.mjs';
import {edit} from './settings/editor.mjs';
import {search, key} from './commands/palette.mjs';
export function update(state, event) {
  return {...state, panel: navigate(state.panel, event)};
}
`,
    },
  },
} satisfies Record<string, BenchmarkTask>;
