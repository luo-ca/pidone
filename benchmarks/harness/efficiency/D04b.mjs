assert.equal(id,"D04b");
  const requests = [];
  page.on("request",r=>{if(/^https?:/.test(r.url())) requests.push(r.method());});
  await page.context().setOffline(true);
  await click("#offline");
  assert.match(await text("#packageName"),/本地证据包/);
  const load = obj => q("#bundle").setInputFiles({name:"review.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(obj))});
  await load({version:2});
  await q("#problem").waitFor();
  assert.ok((await text("#problem")).trim());
  const [black,white,small,alpha] = await page.evaluate(()=>{
    const image = (w,c) => {
      const el=document.createElement("canvas");
      el.width=w; el.height=8;
      const ctx=el.getContext("2d");
      ctx.fillStyle="black"; ctx.fillRect(0,0,w,8);
      if(c) {ctx.clearRect(0,0,w/2,8); ctx.fillStyle=c; ctx.fillRect(0,0,w/2,8);}
      return el.toDataURL().split(",")[1];
    };
    return [image(8),image(8,"rgb(150,150,150)"),image(6),image(8,"transparent")];
  });
  const lines = "repeat\n".repeat(10000);
  const n = independent ? 79313 : 70201;
  const logs = Array.from({length:100000},(_,i)=>({timeMs:i*10,source:"ui",level:i===n?"error":"info",text:i===n?'failed,"'+i+'"':"ok "+i}));
  await load({version:1,files:[
    {path:"src/b.ts",oldPath:"a.ts",before:"same red word\nrepeat\nrepeat\nend\r\n",after:"same blue word\nrepeat\nrepeat\nnew\n"},
    {path:"long.txt",oldPath:"long.txt",before:lines,after:lines+"end"}
  ],logs,screens:[{name:"home",beforePNG:black,afterPNG:white},{name:"size",beforePNG:black,afterPNG:small},
    {name:"missing",beforePNG:"",afterPNG:black},{name:"alpha",beforePNG:black,afterPNG:alpha}]});
  await click("#files");
  await click('[data-path="long.txt"]');
  assert.ok(await q("[data-line]").count()<500);
  await click('[data-path="src/b.ts"]');
  await click("#inline");
  assert.ok((await q("mark").allTextContents()).some(s=>s.includes("blue") && !s.includes("same")));
  await q("#diff").press("n");
  await q('[data-line="4"][aria-current="true"]').waitFor();
  await field('[data-note="4"]',"会议批注");
  const notes = JSON.parse((await download("#notes")).toString());
  assert.ok(notes.some(r=>r.path==="src/b.ts" && r.line===4 && r.text==="会议批注"));
  await click("#logs");
  await q("#speed").selectOption("2");
  await click("#play");
  await page.waitForTimeout(200);
  await click("#play");
  assert.ok(Number(await q("#seek").inputValue())>0);
  await click("#nextError");
  await q('[data-time="'+(n*10)+'"]').waitFor();
  assert.ok(await q("#rows [data-time]").count()<500);
  await q("#level").selectOption("error");
  await field("#query",String(n));
  const csv = (await download("#csv")).toString().trim().replace(/^\uFEFF/,"");
  assert.deepEqual(csv.split(/\r?\n/),["timeMs,source,level,text",n*10+',ui,error,"failed,""'+n+'"""']);
  await click("#screens");
  for(const name of ["size","missing","alpha"]) {
    await q("#screen").selectOption(name);
    await q("#warning").waitFor();
    assert.ok((await text("#warning")).trim());
  }
  await q("#screen").selectOption("home");
  const ratio = async target => page.waitForFunction(expected=>parseFloat(document.querySelector("#ratio")?.textContent)===expected,target);
  await field("#threshold","160"); await ratio(0);
  await field("#threshold","25"); await ratio(50);
  const r = await q("#image").boundingBox();
  await drag(r.x+0.1,r.y+0.1,r.width*.5,r.height-.2);
  await ratio(0);
  const png = await download("#png");
  assert.equal(png.subarray(1,4).toString(),"PNG");
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[8,8]);
  assert.notEqual(png.toString("base64"),white);
  await click("#logs");
  assert.equal(await q("#query").inputValue(),String(n));
  await click("#language");
  assert.doesNotMatch(await text("#packageName"),/本地证据包/);
  assert.deepEqual(requests,[]);
