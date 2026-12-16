import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "vite";

const [id, flag] = process.argv.slice(2);
const independent = flag === "--browser";
const locked = [/* locked files */].flat();
for (const [file,digest] of locked) {
  const source = await readFile(file, "utf8");
  assert.equal(createHash("sha256").update(source.replaceAll("\r\n","\n")).digest("hex"),digest,
    "请恢复受保护文件 " + file + "，从 src/web/components/panel.tsx 接入功能");
}
if (independent) await build({configFile:false,logLevel:"error",build:{write:false}});
const child = fork("server.mjs",[],{env:{...process.env,PORT:"0"},execArgv:[]});
let browser;
try {
  const [{port}] = await Promise.race([once(child,"message"),once(child,"exit").then(()=>{throw Error("Preview exited")}),
    new Promise((_,reject)=>setTimeout(()=>reject(Error("Preview timeout")),15000).unref())]);
  browser = await chromium.launch();
  const page = await browser.newPage({timezoneId:"America/New_York",viewport:{width:1100,height:800}});
  page.setDefaultTimeout(3500);
  if (id === "D02") await page.clock.setFixedTime(new Date("2026-01-01T17:00:00Z"));
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:"+port);
  const q = selector => page.locator(selector);
  const click = selector => q(selector).click();
  const text = selector => q(selector).innerText();
  const field = async (selector,value) => {
    await q(selector).fill(value);
    await q(selector).blur();
  };
  const download = async selector => {
    const [file] = await Promise.all([page.waitForEvent("download"),click(selector)]);
    return readFile(await file.path());
  };
  const drag = async (x,y,dx,dy) => {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:5});
    await page.mouse.up();
  };
  /* scenario */
  assert.deepEqual(errors,[]);
  console.log(id+" passed");
} finally {
  child.kill();
  await browser?.close();
}
