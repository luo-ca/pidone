import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

function workflow(name) {
  return parse(readFileSync(new URL("../.github/workflows/" + name, import.meta.url), "utf8"));
}

it("keeps ordinary CI read-only and has an explicit reusable candidate build", () => {
  const ci = workflow("native-package.yml");
  expect(Object.keys(ci.on).sort()).toEqual(["pull_request", "push", "workflow_call", "workflow_dispatch"]);
  expect(ci.permissions).toEqual({ contents: "read" });
  expect(Object.keys(ci.jobs).sort()).toEqual(["native", "npm-install", "npm-pack"]);
  expect(ci.on.workflow_call.inputs.candidate.required).toBe(true);
  expect(ci.on.workflow_call.outputs.npm_sha256.value).toContain("jobs.npm-pack.outputs.sha256");
  for (const job of Object.values(ci.jobs)) {
    expect(job.steps[0].with.ref).toContain("inputs.candidate || github.sha");
    expect(job.steps.some(step => step.run?.includes("artifacts.mjs checkout"))).toBe(true);
  }
  const installer = ci.jobs["npm-install"];
  expect(installer.strategy.matrix.include).toHaveLength(4);
  expect(installer.needs).toBe("npm-pack");
  const check = installer.steps.findIndex(step => step.run?.includes("artifacts.mjs npm-check"));
  expect(check).toBeGreaterThan(0);
  expect(installer.steps[check].env.EXPECTED_NPM_SHA256).toContain("needs.npm-pack.outputs.sha256");
  expect(installer.steps[check + 1].run).toContain("verify-package.mjs");
  expect(ci.jobs.native.strategy.matrix.include).toHaveLength(2);
});

it("only explicitly dispatched version workflows can publish, with scoped permissions", () => {
  const prepare = workflow("prepare-release.yml");
  const publish = workflow("publish-npm.yml");
  expect(Object.keys(prepare.on)).toEqual(["workflow_dispatch"]);
  expect(Object.keys(publish.on)).toEqual(["workflow_dispatch"]);
  expect(prepare.jobs.prepare.permissions).toEqual({ contents: "write", actions: "write" });
  expect(prepare.on.workflow_dispatch.inputs.publish_npm.default).toBe(true);
  expect(publish.on.workflow_dispatch.inputs.publish_npm.default).toBe(true);
  expect(publish.jobs.inspect.permissions).toEqual({ contents: "read", actions: "read" });
  expect(publish.jobs.packages.uses).toBe("./.github/workflows/native-package.yml");
  expect(publish.jobs.packages.with.candidate).toContain("github.sha");
  expect(publish.jobs["github-release"].needs).toEqual(["inspect", "packages"]);
  expect(publish.jobs["github-release"].if).toContain("needs.packages.result == 'success'");
  expect(publish.jobs["github-release"].if).toContain("needs.inspect.outputs.build == 'false'");
  expect(publish.jobs["github-release"].if).toContain("!cancelled()");
  expect(publish.jobs["github-release"].permissions).toEqual({ contents: "write", actions: "read" });
  const npm = publish.jobs["npm-release"];
  expect(npm.needs).toBe("github-release");
  expect(npm.if).toBe("inputs.publish_npm");
  expect(npm.permissions).toEqual({ contents: "read", actions: "read", "id-token": "write" });
  const intent = npm.steps.findIndex(step => step.name === "Persist publication intent before submitting");
  const submit = npm.steps.findIndex(step => step.name === "Submit verified npm archive");
  expect(intent).toBeGreaterThan(0);
  expect(submit).toBe(intent + 1);
  expect(npm.steps[submit].if).toBe("steps.decide.outputs.action == 'submit'");
  expect(npm.steps.find(step => step.name === "Verify public npm version, tag and download").if).toContain("'observe'");
});
