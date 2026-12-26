#!/usr/bin/env python3
"""Patch only an isolated checkout, after optionally applying normal-switch-phase.patch."""
from pathlib import Path


def replace(path, old, new):
    content = path.read_text()
    assert content.count(old) == 1, (path, old)
    path.write_text(content.replace(old, new))


replace(Path("playwright.config.ts"), "export default defineConfig({", """const secondPort = Number(process.env.PIDONE_PHASE_SECOND_PORT);
const secondRoot = process.env.PIDONE_PHASE_SECOND_ROOT!;
if (!secondPort || port === secondPort || !secondRoot || httpsPort) throw new Error("Expected two isolated HTTP servers");
const server = {
  command: "pnpm exec tsx tests/e2e-server.ts",
  wait: { stdout: /PiDone E2E server ready/ },
  reuseExistingServer: false,
  timeout: 60_000,
};
export default defineConfig({""")
config = Path("playwright.config.ts")
old = config.read_text()
head, close = old.split("  webServer: {", 1)
assert close.endswith("  },\n});\n")
config.write_text(head + """  webServer: [server, {
    ...server, cwd: secondRoot, env: { PIDONE_E2E_PORT: String(secondPort) },
  }],
});
""")
fixture = Path("tests/browser/workbench-updates-benchmark.spec.ts")
replace(fixture, 'import { expect, test,', 'import { expect, request as apiRequest, test,')
replace(fixture, '''    const seed = await verifyFixture(request);
    const samples = [];
    for (let round = 1; round <= rounds; round++) {
      const result = await runRound(browser, baseURL, seed, rate);
      samples.push({ round, ...result });
      console.log(`workbench-updates ${rate}x CPU round ${round} recorded`);
    }
    await attach(info, `workbench-updates-${rate}x.json`, { environment: env, rounds: samples });
    if (!baseline) for (const data of samples) assertOptimized(data);''', '''    const primary = process.env.PIDONE_PHASE_PRIMARY!;
    const secondary = primary === "A" ? "C" : "A";
    const order = [...process.env.PIDONE_PHASE_ORDER!];
    const secondPort = Number(process.env.PIDONE_PHASE_SECOND_PORT);
    const secondURL = `http://127.0.0.1:${secondPort}`;
    const other = await apiRequest.newContext({ baseURL: secondURL });
    try {
      const owner = process.env.PIDONE_E2E_RUN!;
      const response = await other.get(`/__test/ready/${owner}`, { maxRedirects: 0 });
      expect(response.ok()).toBeTruthy();
      expect(await response.json()).toEqual({ port: secondPort, ownership: owner });
      const seeds = { [primary]: await verifyFixture(request), [secondary]: await verifyFixture(other) };
      const samples = [];
      for (const [index, version] of order.entries()) {
        const round = index + 1;
        console.log(`ROUND ${round} ${version} ${new Date().toISOString()}`);
        const result = await runRound(browser, version === primary ? baseURL : secondURL, seeds[version]!, rate);
        samples.push({ round, version, ...result });
        console.log(`workbench-updates ${rate}x CPU round ${round} recorded ${new Date().toISOString()}`);
      }
      await attach(info, `workbench-updates-${rate}x.json`, { environment: { ...env, rounds: order.length, primary }, rounds: samples });
      if (!baseline) for (const data of samples) assertOptimized(data);
    } finally { await other.dispose(); }''')
# The requested window runs more rounds than one stock test. Timeout is outside measurement.
replace(fixture, "    test.setTimeout(240_000);", "    test.setTimeout(300_000);")
