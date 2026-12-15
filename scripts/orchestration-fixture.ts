const server = `import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
createServer((req,res)=>{
  res.setHeader('content-type','text/html');
  res.end(readFileSync('index.html'));
}).listen(+process.env.PORT,process.env.HOST);`;
const acceptance = "运行 node test.mjs 做正式检查和整合后复验。node server.mjs 启动后真实点击 #go，#out 应显示 Ready。";
const page = '<!doctype html><meta charset="utf-8"><button id="go">Go</button><output id="out"></output>';
const test = `import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync('index.html','utf8');
assert(html.includes('Ready'));`;

export function orchestrationFixture(scenario: "local" | "parallel" | "chain") {
  const files: Record<string, string> = {
    "index.html": page + `<script>document.querySelector('#go').onclick=()=>document.querySelector('#out').textContent='Ready'</script>`,
    "server.mjs": server, "test.mjs": test,
  };
  const criteria: string[] = [];
  let critical = "";
  if (scenario === "local") {
    files["index.html"] = files["index.html"]!.replace("Ready", "Wait");
    criteria.push("仅修复 index.html 的按钮结果，点击 Go 显示 Ready。");
    critical = "index.html";
  } else if (scenario === "parallel") {
    for (let i = 1; i <= 8; i++) {
      files["unit" + i + ".mjs"] = "export default x => x;";
      criteria.push(`独立修改 unit${i}.mjs，将输入数值加 ${i} 后返回，用 node test.mjs ${i} 复测。`);
    }
    files["test.mjs"] += `
for(let i=1;i<=8;i++){
  if(process.argv[2] && +process.argv[2]!==i)continue;
  const fn=(await import('./unit'+i+'.mjs')).default;
  assert.equal(fn(7),7+i);
}`;
    critical = "unit1.mjs";
  } else {
    files["index.html"] = page;
    files["test.mjs"] = `import assert from 'node:assert/strict';
const {key}=await import('./contract.mjs');
assert.equal(key,'state');
if(process.argv[2]!=='contract'){
  const {save,load}=await import('./store.mjs');
  const map=new Map(); save(map,'Ready'); assert.equal(map.get(key),'Ready'); assert.equal(load(map),'Ready');
  if(process.argv[2]!=='store'){
    const {label}=await import('./api.mjs'); assert.equal(label(),'Ready');
  }
}`;
    files["server.mjs"] = "import {label} from './api.mjs';\n" +
      server.replace("res.setHeader", "if(req.url==='/state')return res.end(label());\n  res.setHeader");
    criteria.push(
      "contract.mjs 导出 key 为 state，运行 node test.mjs contract。",
      "store.mjs 使用契约提供 save(map,value) 与 load(map)，实际写入和读回，运行 node test.mjs store。",
      "api.mjs 导出同步 label()，用存储接口写入和读取 Ready，运行 node test.mjs。",
      "index.html 点击 Go 后读服务端 GET /state 的纯文本填入 #out，不写死结果。");
    critical = "store.mjs";
  }
  const todos = [...criteria];
  criteria.push(acceptance);
  const goal = { title: "交付独立示例 " + scenario, goal: "按清单完成这个无依赖的 Node 应用，保留既有测试和服务。", criteria };
  return { files, goal, todos, critical, design: "遵循现有文件及接口。各模块按真实依赖分工，已有测试不可削弱。\n" + criteria.join("\n") };
}
