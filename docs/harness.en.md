# Harness packages

[简体中文](harness.md) · [README](../README.md) · [Usage guide](usage.en.md) · [Validation guide](validation.en.md)

This guide owns Harness configuration, resource loading, activation and migration. For user operations see [Project Skills and Agent settings](usage.en.md#project-skills-and-agent-settings). Actual role methods live in the [Main, TaskLead and Worker packages](../src/harness/) and their `instructions.md`; tool parameters, state and delivery contracts are defined by the [Runtime](../src/server/runtime.ts), [shared contracts](../src/shared/) and [agent-harness specification](../openspec/specs/agent-harness/spec.md), not this overview.

Each project has its own Main / Task Layer, SDK sessions, role configuration and workspace. Global models, global Skills and Global memory are shared by the system user; Actors and project resources are not shared across projects. All roles retain native Pi file and command tools; Task collaboration tools are additional.

## Automatic and on-demand memory

The SDK temporarily adds applicable memory at the `context` stage of work requests, without adding it to SDK history. New sessions, continuations and continuation after compaction reselect it; a failed read does not reuse old content. Transport retries reuse that request's input; standalone summaries, compaction, connection tests and warmups do not trigger extra loading. Selection takes Project first, then Global in the same role group. Full Preferences have a 3,000 estimated-token budget, with 1,000 for the remaining index and a total of 4,000 including formatting. Search when the index is insufficient; explicit requests and confirmed boundaries override memory, and project preferences override global ones.

`search_memory` and `read_memory` read by role group; only Main may explicitly search another group and propose changes with `propose_memory`. A write requires user confirmation in the current Main session. Evidence of sent automatic material and active reads is stored in the receiving project; old memory and snapshots remain after upgrade. Before sending, the system checks the material's provenance marker and complete text and removes the temporary marker; identical text pasted by a user does not count as an automatic send. See [memory context](../src/server/memory-context.ts), [evidence history](../src/server/memory-history.ts) and the [agent-harness memory requirement](../openspec/specs/agent-harness/spec.md#requirement-default-roles-use-available-memory-as-reference-material). Memory service role restrictions are not a native-tool sandbox.

## Main's run and implementation boundary

The default Main's methods for starting, stopping, restarting and inspecting a project are maintained in [Main instructions](../src/harness/main/instructions.md). An explicit run request does not authorize project changes or formal delivery. See the [usage guide](usage.en.md), [agent-harness specification](../openspec/specs/agent-harness/spec.md) and [validation guide](validation.en.md) for operations and acceptance boundaries.

## Default packages and configuration

Default packages are `src/harness/main/`, `src/harness/task-lead/` and `src/harness/worker/`, each with `package.json`, extension `index.ts` and `instructions.md`. `roles.<role>.harness` selects a Pi local, npm or Git primary package; omission selects the corresponding default. Workers in a project share its Worker Harness and supplemental instructions; Workers within a task share the model and Skills that apply to that task. `packages` supplies supplemental resources, not automatic Skill access. Old `skillPaths` and package declarations retain their configuration text but do not bypass project selection. See [model settings](usage.en.md#model-settings) for global defaults and role overrides.

Example `config.json` in the project data directory:

```json
{
  "roles": {
    "main": { "harness": "./harnesses/main", "packages": [], "thinkingLevel": "low" },
    "taskLead": { "packages": [] },
    "worker": { "packages": [] }
  }
}
```

Primary package and supplemental `source` values beginning with `.` (such as `./harnesses/main`) resolve relative to the directory containing `config.json`, not the project root; other sources go to the Pi package manager. Each `packages` entry can be a source string or an object `{ "source": "...", "extensions": [], "skills": [], "prompts": [] }`; the three arrays are optional. These supply supplemental resources, but Skills still require explicit assignment. Main `thinkingLevel` defaults to `low` and TaskLead to `high`, both saved in project `config.json`. Worker thinking is required for every delegation and is not persisted as a Worker role setting. The model may constrain the effective level. An explicit primary package replaces the default; normal user and project extensions, prompt templates and project instructions still load. Old provider/model settings remain compatible before global model settings are enabled and are not rewritten automatically. Old `limits` are readable but no longer cause automatic pauses; users can still stop execution or pause a Task. For background stall, tool argument and recovery rules see the [Runtime](../src/server/runtime.ts) and [agent-harness specification](../openspec/specs/agent-harness/spec.md).

Command tools, SDK Git loading and extension subprocesses inherit the service's system Git environment. Host Git precedes SDK tools; built-in OpenSpec uses the current Server's Node and bundled entry point. The service clears inherited `BASH_ENV` and exported `git()` functions. On Windows Pi's native Git for Windows Bash discovery applies; explicit Pi `shellPath` and command prefixes remain configurable. See [System Git](usage.en.md#system-git).

## Project Skill resources

For operations see [Project Skills and Agent settings](usage.en.md#project-skills-and-agent-settings). The project root `AGENTS.md` provides common guidance; the application's role `AGENTS.md` supplements only that role and does not replace its primary package. Resource layout:

```text
~/.pidone/agent-resources/
  skills/S-<id>/resource.json
  skills/S-<id>/content/<native-skill-name>/SKILL.md
  .staging/  .removed/  external-selection.json
<dataDir>/agent-resources/
  skill-selections.json
  instructions/<role>/AGENTS.md
```

The managed library and loaded global external directories are shared among projects of the same system user; project external directories belong only to their bound project. `resource.json` stores stable ID, native name, import directory name and metadata version; name and description come from the main instructions. Native directories and relative references are preserved, not copied per Task. Global loading and project role selection are independent; there are no global role defaults.

The daemon discovers `.claude/skills`, `.codex/skills`, `.agents/skills` and `.config/agents/skills` from `os.homedir()`. `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `XDG_CONFIG_HOME` replace the respective default base directories; Shared `.agents` is unaffected. Project discovery uses only `.claude/skills`, `.codex/skills` and `.agents/skills` under the bound root; each scope can be manually refreshed. Only valid `SKILL.md` directories and metadata are discovered, without preloading bodies or support files. Links within allowed roots are deduplicated by real path with their sources retained; out-of-bounds, cyclic, broken, internal, dependency and cache directories are skipped. Discovery runs no scripts, installs no dependencies and does not scan the whole home directory.

External identity consists of scope, project ownership and real directory. Management is read-only and paths are revalidated on read. `external-selection.json` stores confirmed global external loads without copying content. Unloading retains unavailable role references; only reloading the same identity restores them, not a same-name replacement. Project discoveries need no global loading but must still be explicitly assigned to a role in that project; global external entries must be loaded before assignment. Resource API path validation does not restrict native file or command tools or prevent other processes changing source files.

Creation generates minimal valid instructions. Import writes to `.staging`, checks paths, root `SKILL.md`, native parsing, name and size limits, then publishes by rename without overwriting existing resources. Bytes are preserved; text can be edited and binary files are identified. The file API accepts only resource ID and relative path, rejects escapes, conflicts and symlink escapes, and validates the read version on save and delete. The main instructions cannot be deleted separately or renamed implicitly. Deletion atomically moves the directory to `.removed` first; old selections can no longer load the resource. A later cleanup failure still reports that deletion took effect. Temporary directories are not available library entries; there is no recycle bin or background recovery.

Each role selects managed, loaded global external or current-project discovered entries. Only one Skill of a given name is enabled per role; changing source requires confirmation and atomic replacement. Creation, import, discovery and loading never assign automatically. The SDK uses `includeDefaults: false` and indexes only valid explicit selections. The system prompt contains name, description and path; the Agent reads the main instructions when needed, then support files on demand. With explicit delegated `skillIds`, Runtime validates the snapshot and passes each distinct ID's main instructions and directory in the first request; unavailable or unreadable entries fail rather than substituting a same-name entry. Explicit Chat `$` references are also validated by ID; an invalid reference reports an error rather than selecting a same-name replacement. If a model call fails after a delegation carrying Skill text, the failure summary is reported to TaskLead and the public log, not retried with another source. Omission or an empty array retains on-demand loading. The default Main package's `openspec-explore` and `openspec-propose` are stage-specific workflow resources, separate from the project Skill index and requiring no assignment.

The Main-only `search_skills` compares the current SDK loadout with saved state on demand and can rescan supported sources without returning Skill bodies or changing configuration. `propose_skill_action` creates a card in the original chat only from an input actually received from the user; chat replies and question answers cannot decide it. The server consumes the decision once and rechecks source, version and eligibility. A same-name replacement atomically replaces only this project's Main assignment. Load-only adds to the global selection and may restore existing references; it does not add an assignment. A combined decision reports each actual commit separately and does not undo a global load if project assignment fails. See the [default Main package](../src/harness/main/instructions.md#在-main-会话中使用-skill) and the [user guide](usage.en.md#project-skills-and-agent-settings).

Configuration alone makes no model request. Use-once and confirmed enable-and-use continue the original request once in the same chat at an available idle boundary after accepted inputs finish. The call uses the original SDK user input and the revalidated instructions and directory of the exact Skill. Temporary materials do not join the standing index or `$` suggestions; their instructions are projected into the continuation only, not written to the SDK history. An unavailable source is not replaced by name; continuation failure is shown separately from the saved result. Stop and restart do not replay the continuation. Explicit-only Skills still require the user to request their use.

Confirmation of a reviewed new task writes the actual model identities and Skill ID lists for TaskLead and Worker into the project database. This also records the defaults when nothing was changed; an empty list does not inherit. Older tasks without a binding still inherit; viewing does not backfill a record. Only **Apply to this task** creates or replaces both role selections together. The server validates connection and Skill identities, availability, scope and same-role name conflicts, then compares the saved team at commit. A stale, removed or invalid submission does not partially write or substitute a source by name. Main is unaffected. Personal presets can be applied across projects, but tasks do not track their source preset. Changing defaults, presets or project role assignments, or confirming a goal revision, does not reselect a team. Tasks do not copy credentials, instructions or Skill files. Harness packages, role instructions and existing thinking settings are not part of the selection.

A new idle call checks the selected connection and current resources. An unavailable connection does not fall back to another model. Unavailable Skills are excluded from new indexes and reported in the Task log with their role and identity; explicit invalid IDs are rejected. Task Chat `$` candidates use the TaskLead catalog. The `task_start` index, TaskLead's `read_scope` and actual delegation use the Worker catalog. Selection or discovery is not recorded as use; Skills that are not passed explicitly remain available to read on demand.

Applying configuration does not make a model request. At the next new idle TaskLead call, preparation takes model and Skills from the same selection and compares the resource key. Calls already initializing, executing, handling tools or queued for continuation retain their accepted configuration. Ordinary Worker assignments and review checks use the selection at batch acceptance. Accepted work still waiting to start retains its selection, including old-task assignments without explicit Skills admitted before the first application. New assignments use the selection at their acceptance even if delegated by a still-running TaskLead call on the old configuration. Previously sent prompts, member records, logs and delivery history are not backfilled. The resource management API rejects content edits or deletion of managed entries referenced by an active call; changing only selection or instructions does not trigger that protection. External sources can change through other processes: an accepted call does not switch selection live, but on-demand reads do not freeze bytes. Role instructions are appended after normal project/user context, not accumulated per turn; empty content means no supplement.

Specification boundary: the [Delete a shared Skill scenario](../openspec/specs/project-skills/spec.md#scenario-delete-a-shared-skill) says the entry is removed from selections. The [implementation](../src/server/agent-resources.ts) moves the managed directory away, making it unloadable and absent from library and role lists, but does not actively clear saved selection IDs in each project. Unavailable external entries, by contrast, can appear as unavailable; do not conflate the two. Reimporting a managed entry does not restore selection of the old ID. This records the difference without changing code or specification.

<a id="managed-mcp"></a>

## Managed MCP

See the [user guide](usage.en.md#mcp-servers) for setup. PiDone uses the locked **Pi SDK / `@earendil-works/pi-mcp` 1.0.2**: independent tests use `McpClient` with the native `StdioTransport` and `StreamableHttpTransport`; role sessions use `createMcpExtension`, `createToolSearchExtension`, native connection management and tool registration. PiDone owns managed configuration, lifecycle and authorization filtering. It checks raw tool names and stable server identities at registration and before sending, rather than inferring grants from SDK aliases. Native default MCP files, repository MCP files and dynamic registration are not authority sources; resource entry points and indirect tool dispatch are not exposed. Native non-MCP tools, Skills, Memory and collaboration keep their existing role wiring.

Production sessions default to `deferred`: authorized servers may connect and list tools in the background at session startup, but the initial model request does not get all tool definitions. `tool_search` exposes matching definitions. `direct` exposes definitions immediately and `hidden` cannot be discovered or called; these are tested policy boundaries, not exposure options in Settings. Model requests, searches and history restore cannot start unauthorized servers. An explicitly confirmed independent test needs no role grant, but calls no business tool. Server descriptions, results and ordinary chat do not confer authority.

- **Main:** `mcp_status` reads redacted status and current project assignments. `propose_mcp_action` only creates a card in the original session. Saving, testing and granting from the actual inventory use a separate user decision route; they do not start another model turn or create a task. The ceiling is captured when admitting a new ordinary user request. Supplements, system follow-ups and restoration do not acquire new permissions.
- **TaskLead / Worker:** the initial task ceiling comes from the project grants shown on the proposal and still valid at confirmation. For an existing task, only an explicit MCP apply by the user can update that ceiling (stable server identities, connection versions and tool names). New project grants, pause/resume, goal changes, restart and further delegation do not fill it in. MCP has its own save version and is validated and written independently of models and Skills. An old task without a saved MCP selection has no access; its first grant does not pin inherited models or Skills. Personal presets neither read nor write MCP.
- **Admission and revocation:** the ceiling is captured before asynchronous initialization, when TaskLead starts a new call after becoming idle or when a Worker assignment is accepted, not when queued work starts. Initializing, running, bound continuations and accepted queued work gain no new access. A task role gets only the intersection of its admitted scope, the latest task ceiling and current effective project role grants, subject to current server state and the real inventory. Discovery, loading, connection, reconnection and every dispatch are checked. Task or project revocation immediately blocks future sends. Restoring a removed task grant does not restore it to the same already accepted work.
- **Connection shutdown:** Disabling, deleting or changing the connection target blocks further calls. Already-issued work is not rolled back and uncertain outcomes are not replayed. Actor disposal and project shutdown drain both pending and established connections; late callbacks cannot restore access. Linux cleanup also covers the managed STDIO process group; see the [validation guide](validation.en.md#native-mcp-validation) for actual platform coverage.

Model recovery keeps the same execution's MCP ceiling and still checks current grants. It retries only the failed model request, not a tool with a recorded result. If an MCP operation may have run but its result is uncertain, the turn can still report that uncertainty normally. If the following model call fails, the turn does not retry or recover through compaction. This does not authorize a new request or mean the original operation did not run.

Credential values stay in the service-side library and, as needed to connect, in memory, the restricted child environment or request headers. Known sensitive values are filtered before SDK registration, progress and results; raw STDERR and server logging notifications are not relayed directly. Task snapshots contain no connection configuration or credentials, and task exports are filtered separately. This is neither general secret detection for arbitrary third-party output nor an OS sandbox. See the [Pi SDK 1.0.2 probe notes](../tests/fixtures/mcp-native/sdk-1.0.2.md) for the underlying integration and controlled probe.

## Author a primary Harness

A primary package must declare at least one enabled extension. Use the [Main manifest](../src/harness/main/package.json), [extension example](../src/harness/main/index.ts) and [instructions](../src/harness/main/instructions.md) as concrete references: `package.json` declares `index.ts` in `pi.extensions`; the extension reads nonempty `instructions.md` at initialization and sets `event.systemPromptOptions.sections.pidone_harness` on `before_agent_start`. The fixed section retains base system instructions and other resources without repeated per-turn appends. `pi.prompts` are on-demand command templates and do not automatically apply default instructions. Other extensions and prompts can use the native `pi` manifest. The default Main extension also supplies the actual paths of its two stage resources.

## Changes, activation and recovery

After changing a local package, recreate or reload the Agent; active calls and factory-cached Actors do not hot-switch. Finish or abort the current call first, then reload. Restarting the workbench rebuilds subsequent Actors and retains session history; interrupted Tasks are not guaranteed to resume automatically. After changing a default package run `pnpm build`, which copies complete resources to `dist/harness/`. Development startup reads `src/harness/`; deployments must include the built directory. Default sources resolve relative to the application module; external npm/Git packages use Pi's installation mechanism. See the [validation guide](validation.en.md) for loading checks and separate real-model acceptance.

## Runtime input facts

Runtime supplies facts, not another role prompt. The fields and tool contracts for `task_created`, `task_start`, `task_continue`, `worker_assignment`, `task_paused`, `task_failed`, `task_delivered`, `lead_request`, `goal_update`, `goal_update_failed` and `question_answer` are defined by the [Runtime](../src/server/runtime.ts), [shared types](../src/shared/) and [specification](../openspec/specs/agent-harness/spec.md). `read_scope` supports summaries and detail by Worker / check ID. Check truncation, goal revision and actual code version against the workspace. Workers do not read other members' private sessions.

When TaskLead uses `ask_main` to pass on information or request a decision, `lead_request` goes to the Task’s originating conversation. If the recipient uses the default Main package, the notification keeps the original message and a snapshot of the Task, goal revision, status, goal update controls and delivery blockers at notification time. It omits `scope.results` and `scope.checks`. Main can use `get_task` with the Task ID to read current public details. A custom Main still receives the original notification with both sets of details.

If the originating conversation has an unanswered question, Runtime only records the request in Task events. It does not wake Main or replace the question. The notification is neither a user decision nor authorization to resume.

### Strategy and start

Default methods are in [TaskLead instructions](../src/harness/task-lead/instructions.md); Runtime validates strategy, first action and goal revision. See the [specification](../openspec/specs/agent-harness/spec.md) for compatibility with old Tasks and custom packages.

### Multi delegation and continuation

`delegate_worker` assignments can declare dependencies, owned paths, acceptance criteria and expected artifacts. A structured Worker submits status and a nonempty summary separately via `submit_work_item_result`. A public summary does not prove a candidate version or successful delivery. The [Runtime](../src/server/runtime.ts) and [specification](../openspec/specs/agent-harness/spec.md) define the interface, settlement and recovery; role methods belong to their packages.

## Delivery and acceptance

Collaboration and evidence methods live in [TaskLead instructions](../src/harness/task-lead/instructions.md); code and the [formal specification](../openspec/specs/agent-harness/spec.md) enforce state prerequisites, versions, evidence and authorization. Candidate checks do not replace independent verification after integration. See the [validation guide](validation.en.md).

### Source, candidate and submission

`prepare_delivery` prepares an isolated candidate and `submit_delivery` submits managed evidence; `run_delivery` can run applicable steps consecutively. Parameters and prerequisites are defined by implementation and specification.

### Original session during review

Human authorization comes from the valid acceptance page, not chat. Review requests are bound to the original TaskLead, delivery version and user request. See the [usage guide](usage.en.md) and specification for state and operations.

### Apply, revalidate and finish

The managed path independently verifies after synchronization and finishes the Task. Check the actual version and latest required results; handle failures and stops according to actual state, not old evidence.

## Main session preview

The default Main's prototype methods are in [Main instructions](../src/harness/main/instructions.md); the server validates preview ownership and input. HTML can use `window.piPreview.view` and `window.piPreview.setView(...)` for local view state. The sandbox blocks native form submission; use button and Enter handlers for interactions while preserving input-method composition. After a design is adopted, read its actual shared-material paths; a prototype is not delivery evidence.

## Structured questions

The bundled Explore Skill owns the [default Main's scope-writing guidance](../src/harness/main/skills/openspec-explore/SKILL.md#撰写范围卡): lead with a specific title and a brief conclusion, use sections as needed for complex requests, and avoid a template for simple ones. This guides the author; it is not a new tool validation rule. Only explicit confirmation of the current scope card authorizes drafting a proposal. Creating a Task still requires separate confirmation of that proposal.

`ask_user` is session-bound for Main and TaskLead; Worker does not register it. An answer is not implementation authorization. Parameters, answer validation and waiting state are defined by the [shared contracts](../src/shared/) and [specification](../openspec/specs/agent-harness/spec.md). Default Main reads bundled `openspec-explore` and `openspec-propose` at the exploration and proposal stages, handing off through managed scope and planning entry points. Ordinary answers do not automatically create a Task or change its goal. For a new plan, Main supplies a short English `actionSlug` expressing the action and object. The first segment uses only lowercase letters, followed by at least one lowercase alphanumeric segment. Single hyphens separate the segments and count toward the 32 ASCII character limit. Overlong phrases are rejected before creating a draft directory, never truncated. The system appends six random lowercase hexadecimal digits; the confirmed Task ID prefixes the complete Change Name with `T-`. Historical proposals retain their original identity rule, including phrases of up to 48 characters with eight-digit suffixes and earlier independent IDs.

## Legacy inline prompt migration

A configuration without `harness` uses the default package. Empty `roles.<role>.prompt` means no content; a nonempty field blocks that role's call and identifies the configuration location, without rewriting the file. Move its content to your package's instructions or a supplemental package extension, configure the primary package and clear the old field. Other roles need not be deleted. Verify loading before cleaning up your backup. Old project-managed Skills migrate only when that project opens: same-name, same-content entries reuse the global resource; same-name, different-content entries retain old files and selections with a conflict warning. Other projects are not scanned.
