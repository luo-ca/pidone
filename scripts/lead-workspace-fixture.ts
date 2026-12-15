import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { exec } from "./validation-process.js";

const revision = "0e8c6ca7adf9392ba58c88d3d211a5d1ecfbdba3";
const probe = `import assert from 'node:assert/strict';
import {testConfig,tempDir} from './tests/helpers.ts';
import {buildFixtureServer} from './tests/project-server.ts';
import {Store} from './src/server/store.ts';
import {freePort} from './src/server/preview.ts';
const port=Number(process.env.PORT)||await freePort(), mode=process.argv[2];
const config=testConfig(process.cwd(),await tempDir(),port);
const store=new Store(':memory:');
const app=await buildFixtureServer(config,store,{logger:false});
await app.listen({host:'127.0.0.1',port});
if(mode==='serve') console.log('listening',port);
else try {
  const resp=await fetch('http://127.0.0.1:'+port+'/api/health');
  const body=await resp.json();
  assert.equal(body.ok,true);
  assert.equal(body.service,'PiDone','service field');
  if(mode!=='api'){
    const {build}=await import('vite');
    await build({logLevel:'error'});
  }
} finally {await app.close();store.close()}
`;

const todos = [
  "仅在 src/server/app.ts 为 GET /api/health 保留 ok:true 并新增 service:'PiDone'，运行 node --import tsx lead-probe.mjs api。",
  "仅修改 src/web/components/project-manager.tsx 和 src/web/i18n/projects.messages.ts。在首页 ProjectManagerContent 加现有 Button（id=service-check，中英文检查服务/Check service），点击后通过 serviceApi 请求 /api/health，在 #service-name 呈现实际 service 值，不硬编码。先用组件源码和 i18n 测试核对。",
];
export const workspaceFixture = {
  goal: { title: "项目首页检查服务身份", goal: "在这个 PiDone 副本实现首页服务身份检查，遵循现有 UI 组件和国际化约定，保留现有功能。",
    criteria: [...todos, "在候选和整合后均运行 node --import tsx lead-probe.mjs（接口检查并构建页面）。用 node --import tsx lead-probe.mjs serve 启动，浏览器点击 #service-check 后 #service-name 应为 PiDone。"] },
  todos, revision, probe,
  design: "约定已明确，接口与前端可并行。使用已有依赖和共享控件，遵循 ai-workspace-ui。定向资源检查用 node --import tsx 或 pnpm exec vitest run tests/i18n.test.ts。仅在指定三个文件内改动，保留 lead-probe.mjs、依赖和测试。正式检查和启动由 TaskLead 负责。不要启动日常 PiDone。依赖在上级 node_modules 可用。",
};

// Fetch only the pinned tree. A shallow clone cannot pick up the user's other
// branches, working files or the in-progress implementation under test.
export async function prepareWorkspace(source: string) {
  const git = (...args: string[]) => exec("git", args, { cwd:source });
  await git("init", "--initial-branch=main");
  await git("fetch", "--depth=1", "--no-tags", process.cwd(), revision);
  await git("checkout", "-B", "main", revision);
  await writeFile(join(source,"lead-probe.mjs"),probe);
  await git("add","lead-probe.mjs");
  await git("-c","user.name=Validation","-c","user.email=validation@localhost",
    "commit","--no-gpg-sign","-m","Add isolated service and browser acceptance probe");
}
