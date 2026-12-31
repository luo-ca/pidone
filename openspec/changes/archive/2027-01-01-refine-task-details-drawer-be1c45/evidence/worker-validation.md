# Worker validation

Tested the working tree based on `ddeb1349556a959c327069f427c6ad5f5b1c0979` with Node 24.2.0, pnpm 10.29.2 and headless Chromium 158.0.8127.18. Builds passed with Rollup's dependency-annotation and chunk-size warnings. No external model or routine project data was used.

- Baseline: `pnpm install --frozen-lockfile` and `pnpm build`, before any change to `src/web`. Ran the capture command in [README.md](README.md) with `PIDONE_DELIVERY_OUTPUT_DIR` set to `evidence/before/` (absolute path). The only local code changes were the test seed and capture code; the direct Task route was opened with the ID from the isolated fixture. 1 passed.
- Working tree: `git diff --check`, `pnpm typecheck`, `pnpm exec vitest run tests/i18n.test.ts` (5 passed), `pnpm build` passed. The layout, copy, reading and proposal regression commands were:

```sh
HOST=127.0.0.1 pnpm test:e2e tests/browser/task-detail-context.spec.ts tests/browser/task-details-reader.spec.ts tests/browser/task-detail-reflow.spec.ts tests/browser/task-elapsed-layout.spec.ts tests/browser/prototype-reader-layout.spec.ts tests/browser/task-identifiers.spec.ts \
  --grep-invert 'split Chat keeps the current prototype|legacy review with empty saved|proposal reader keeps limited|historical proposal keeps a long|proposal expanded material switch|proposal browsing keeps the real' --workers=1
HOST=127.0.0.1 pnpm test:e2e tests/browser/task-detail-context.spec.ts --workers=1
```

The first command passed 27 and failed the three then-new tab-surface assertions (the test incorrectly converted a shortened `#fff` CSS value). The second command reran those three after correcting the assertions, and all passed with no product changes between the two commands. Coverage included exact clipboard read-back, target hit areas, stable tab geometry and original review/chat behavior; real prototype new windows from preview and source in both layers; document selection across readers; refresh; ZIP contents; log and elapsed context; and unaffected proposal and Chat surfaces in the nine-case reader matrix.

The final seeded task walkthrough used a separate isolated service:

```sh
HOST=127.0.0.1 PIDONE_PROTOTYPE_READER_PREVIEW=1 \
  PIDONE_DRAWER_CAPTURE_VERSION="working tree based on $(git rev-parse --short HEAD)" \
  PIDONE_DELIVERY_OUTPUT_DIR=/tmp/pidone-drawer-be1c45-after \
  pnpm test:e2e tests/browser/prototype-reader-walkthrough.spec.ts \
  --grep 'seeded task|task detail same-scene comparison' --workers=1
```

4 passed, with both languages at 1440, 360 and 390 CSS px, and an intermediate 800px side-by-side layout with tools on a separate row. The task redirect was checked in the browser; after PNGs and scene JSON are in the output directory above. Checked independent source and Change scrolling, tool and tab positions, menu/directory/modality exits, return focus, and source/preview/Change continuity. Touch was emulated; no physical touch device, screen reader or separate browser engine was checked. No Git commit, formal candidate or post-merge verification in this worker run. All worker preview services have stopped.
