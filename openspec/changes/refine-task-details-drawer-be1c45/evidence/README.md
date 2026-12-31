# Task details: same-scene workbench evidence

`before/` contains the three actual Chromium screenshots and `task-details-scenes.json`. The web bundle was built from unchanged `ddeb1349556a959c327069f427c6ad5f5b1c0979` before editing `src/web`; the only local changes then were the controlled seed and screenshot test. The views are the board's ordinary Task overview and v1 rendered prototype at 1440 × 900 (Simplified Chinese), and the same prototype at 390 × 844 (English, emulated touch). The sample has the same task title, goal, pause reason, five tags, real registered prototype files and eight read-only checklist items (three complete). The sample ID and temporary project name are generated each run and may differ between captures; metadata records the actual task ID. No everyday project data was used.

## Capture the candidate and integrated workbench

Use a separate absolute output directory for each build. In a managed check, use its `PIDONE_DELIVERY_OUTPUT_DIR` instead of assigning another one:

```sh
pnpm install --frozen-lockfile
pnpm build
HOST=127.0.0.1 PIDONE_PROTOTYPE_READER_PREVIEW=1 \
  PIDONE_DRAWER_CAPTURE_VERSION="$(git rev-parse HEAD)" \
  PIDONE_DELIVERY_OUTPUT_DIR=/absolute/path/to/evidence \
  pnpm test:e2e tests/browser/prototype-reader-walkthrough.spec.ts \
  --grep 'task detail same-scene comparison captures' --workers=1
```

The runner picks a free loopback port and shuts down the disposable fixture. It fetches `/__test/prototype-reader/preview`, opens `/projects/P-000000000001?task=<task.id>` with the returned ID, captures `task-details-overview.png`, `task-details-wide.png`, `task-details-narrow.png`, and exports `task-details-scenes.json`. At 100% reader scale, the two reading shots show the first `task-reader-v1/` attachment from its initial view. For a user walkthrough, build first, then run `HOST=127.0.0.1 PIDONE_PROTOTYPE_READER_PREVIEW=1 pnpm exec tsx tests/e2e-server.ts` with the managed `PORT` (or set it to a free loopback port). Use `/__test/prototype-reader/task` as the stable Task entry. The preview root `/` still opens Chat. Never expose the test server beyond loopback.
