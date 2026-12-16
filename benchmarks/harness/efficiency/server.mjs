import { build, preview } from "vite";

const config = { configFile:false, logLevel:"error", build:{ outDir:"dist/preview",
  rollupOptions:{input:"preview.html"} } };
await build(config);
const server = await preview({ ...config, appType:"mpa",
  preview:{ host:"127.0.0.1", port:Number(process.env.PORT || 3000), strictPort:true },
  plugins:[{name:"entry",configurePreviewServer(s) {
    s.middlewares.use((req,_res,next)=>{ if(req.url==="/") req.url="/preview.html"; next(); });
  }}] });
process.send?.({port:server.httpServer.address().port});
process.on("disconnect",()=>process.exit());
