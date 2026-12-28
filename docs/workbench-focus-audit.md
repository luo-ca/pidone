# Workbench focus surface audit

This scoped audit distinguishes source inspection, local browser checks and formal delivery. It does not imply that every control state was exercised. Check the delivery record for the tests and screenshots bound to the candidate and integrated revisions.

| Surface | Inspection and retained semantics |
| --- | --- |
| Board | The search shell owns editing focus, including the keyboard shortcut. The rounded card pseudo-element keeps the existing hit area and owns the entry outline, not the title. Tags keep their tone, weight and pressed state without an inset shadow; in forced colors, underlining distinguishes selection. |
| Sessions and Chat | Search, rename and composer use the editing node to mark the shell; row `:focus-within` remains for action visibility. Message landing outlines identify the destination and are not ordinary focus rings. |
| Memory | Search uses the icon shell, title is an input, and the CodeMirror host owns its editing edge. CodeMirror content is not restyled. |
| Projects and files | Existing search shells share geometry; file navigation and search events remain unchanged. Project directory and context menu retain their own row and highlight behavior. |
| Settings and onboarding | Skills, export, MCP and execution preset search shells share geometry. Native select menus retain native behavior; errors and disabled states have separate meaning. |
| Answers | Textarea focus owns its perimeter; choices and validation retain selection and error semantics. |
| Navigation and lists | Base keyboard outline is 2px inset. Local button and row outlines are flush or inset so they can fit at scroll boundaries. Row focus-within backgrounds control action visibility rather than another outline. |
| Details, evolution, dialogs and reader | Local keyboard outlines and message landing frames preserve independent semantics. Reader navigation, details and dialog behavior were exercised by existing tests, but not every focus outline or scroll edge was measured. |

## Browser evidence and limits

`workbench-focus.spec.ts` tests focus ownership for board, sessions, composer, memory and settings, including Ctrl+K and action-button focus. `workbench-focus-surfaces.spec.ts` checks 390px navigation with normal and forced colors, and measures the complete 2px reader control outline against clipping ancestors at a scroll boundary. The existing `soft-hover-surfaces`, `soft-hover-settings`, `interaction-layout`, `message-center`, `evolution` and `task-details-reader` suites cover representative hover, menu, dialog, message and reader behavior. Run `task-identifiers` in its own isolated service; its tasks-count assertions assume no tasks from other suites. In-app service imports in `mcp-settings` and `skills-unified-list` require a current Node 24 patch in this environment (24.20.0; Node 24.2.0 can fail during test initialization).

`tests/browser/workbench-focus-evidence.spec.ts` captures 12 PNG/JSON pairs across 1440px split Chat (zh), 360px pointer input (en), 390px touch emulation (zh) and Chromium forced colors. It records the active element and its outline, the card pseudo-element, visible tags and their pressed state, search icon/input/actions, the document width and scrollports. After `pnpm build`, rerun `PIDONE_DELIVERY_OUTPUT_DIR=/tmp/pidone-focus-capture FOCUS_EVIDENCE_SHA=$(git rev-parse HEAD) pnpm test:e2e tests/browser/workbench-focus-evidence.spec.ts --workers=1`. Use a separate directory for each revision. For the before build (`41e85f1`), carry only the capture test over to an isolated checkout. This is observational capture; the separate focus and behavior tests supply assertions. Browser touch, forced colors and composition-event tests are not physical-device, OS theme or native IME testing.

At 1440px, session search grew from 30px to 32px. Relative to the outside edge (including the 1px border), the icon moved from 9px to 11px and the input from 29px to 32px. The 14px icon and 7px gap now match the board. Instead of an input outline plus the shell edge, clicking draws a single fine shell edge. The narrow board field remains 32px for mouse and 36px for coarse pointer, with its 32px touch action. Document width stayed at viewport width in all matched captures; the individual scrollports still scroll independently.

The card uses only its rounded 2px inset perimeter; the title has no outline. Exact selected tags retain `aria-pressed=true` and lose the 1px inset shadow. In the forced-colors capture the active composer attachment control shows a 2px outline, without an additional composer ring. The narrow reader assertion covers clipping, and the navigation assertion checks for focus-induced geometry changes.

Two existing issues reproduced on the unchanged build and were left outside this change: the desktop Skills journey's list left-alignment assertion, and the first-run empty-discovery rescan hint assertion, both in Chinese and English. Related search, filter, draft and keyboard paths are tested separately.

The checks target representative controls rather than every control at every viewport. In particular, the intentional `[data-landing]` message outline is a navigation result, not a second outline on action buttons. Query, draft, selection, reading position and return focus are covered in the behavior suites; the screenshots do not by themselves verify those contracts.
