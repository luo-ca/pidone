# Isolated native MCP fixture

`server.mjs` is test-only. It serves a synthetic, in-memory ledger with no upstream account, filesystem tools, or production data. It uses only Node built-ins; the tests connect with the workspace's pinned Pi MCP SDK.

- **STDIO:** configure an absolute Node executable as `command`, with args `[ABSOLUTE_SERVER_MJS, "stdio", ABSOLUTE_TEMP_JSONL]`. Set the working directory you want to verify. Standard output is reserved for MCP. Close stdin using the client to stop it.
- **Streamable HTTP:** run `node tests/fixtures/mcp-native/server.mjs http ABSOLUTE_TEMP_JSONL`. It listens on `127.0.0.1` with an OS-assigned port and prints its `/mcp` URL on stdout. Use that address exactly; there is no outside dependency. Close the MCP client (the fixture records HTTP `DELETE` with `known: true`), then stop the HTTP fixture with Ctrl+C or terminate its exact process and wait for exit.
- Use a new temporary directory and separate JSONL file per server/test. The fixture appends start, protocol method, ledger-write, and exit events; it does not record arguments or credential values. The HTTP fixture's in-memory count is shared across sessions **within the same fixture process** so repeated writes remain visible after a reconnect; isolated tests start separate processes. Delete temporary records when finished. `fixture_read` returns `count` and the server's `cwd` (for HTTP that is the HTTP fixture's own cwd).

| Input | Observable behavior |
| --- | --- |
| `fixture_read` (`{}`) | Read ledger and cwd without changing the count. |
| `fixture_write` (`{}`) | Increment once and return the count. |
| `fixture_write` (`{"reveal":true}`) | Increment and notify `tools/list_changed`; future lists include `fixture_late`. |
| `fixture_write` `behavior` | `hang`, `disconnect`, `session-expired` (HTTP 404) and `unavailable` (HTTP 503) all record a write **before** withholding/failing the reply. Use to count sends and verify no replay after an uncertain result. Each new invocation increments. |
| `fixture_echo` (`{}`) | Echo a fixture marker in structured data, long text, progress/log notifications, and STDIO stderr. Progress requires the client to request it. HTTP carries notifications in the response SSE; STDIO emits separate messages. |
| Resources | The real server advertises an inert `fixture://native/ledger` resource to detect unwanted resource discovery/listing. |
| `MCP_FIXTURE_STARTUP` | `zero`, `hang-init`, `hang-list`, `fail-init`, `disconnect-init` (default `ok`). Set in the server's environment. |
| Synthetic echo value | STDIO `MCP_FIXTURE_SECRET=fixture-secret-demo`, or HTTP `Authorization: Bearer fixture-secret-demo`. Use only fixture-specific synthetic values matching `fixture-secret-[a-z0-9-]{1,60}`. The fixture never echoes other environment/header values. |

The [STDIO import template](examples/stdio.json) uses three absolute-path placeholders; the [HTTP import template](examples/http.json) uses a sample loopback address. Do not test the literal placeholders or the sample port. `pnpm exec tsx scripts/preview-native-mcp.ts global` starts the same HTTP fixture on a free loopback port and prints a temporary `examples` directory. Import the generated `stdio.json` and `http.json` there without editing. Confirming a test starts/stops the STDIO process, or opens/closes an HTTP MCP session; the separate HTTP fixture process exits when the preview stops. `pnpm exec tsx scripts/verify-native-mcp.ts --fixtures` checks both generated imports through the real PiDone HTTP routes and asserts the test/cleanup ledger. See the [validation guide](../../../docs/validation.en.md#native-mcp-validation) for build, preview, live Main and evidence boundaries.

`controlled-main` also prepares the list-only [`capture-tools` fixture](../../browser/fixtures/team-mcp-server.mjs) for the two-role task matrix. Its screenshot tool is an inventory entry, not a screenshot service. Use the printed task links and the browser walkthrough in the [English](../../../docs/validation.en.md#native-mcp-validation) or [Chinese](../../../docs/validation.md#native-mcp-validation) validation guide. The task fixtures and scripted loopback model do not use daily model settings or credentials.

Run `pnpm exec vitest run tests/mcp-native-probe.test.ts`. The model responses in that suite are scripted Anthropic-shaped responses from a separate loopback server. The SDK and MCP transports are real; this does not verify a real upstream model or PiDone's role/UI integration.
