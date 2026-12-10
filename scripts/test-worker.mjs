import { Miniflare, Response } from "miniflare";
import { globSync,readFileSync } from "node:fs";
import { resolve } from "node:path";
const origin="http://localhost:3179";
const ids={admin:"100000000000000001",alice:"100000000000000002",bob:"100000000000000003",outside:"100000000000000004"};
async function outbound(request) {
  const url=new URL(request.url);
  if(url.origin!=="https://discord.com")return new Response(null,{status:404});
  if(url.pathname==="/api/v10/oauth2/token" && request.method==="POST"){
    const input=new URLSearchParams(await request.text());
    const code=input.get("code");
    if(!Object.hasOwn(ids,code)||!input.get("code_verifier"))return new Response(null,{status:400});
    return new Response(JSON.stringify({access_token:ids[code]}),{headers:{"Content-Type":"application/json"}});
  }
  if(url.pathname==="/api/v10/users/@me"){
    const access=request.headers.get("authorization")?.replace(/^Bearer /,"");
    const user=Object.entries(ids).find(([,id])=>id===access);
    if(user)return new Response(JSON.stringify({id:user[1],username:user[0],global_name:user[0],avatar:null}),{headers:{"Content-Type":"application/json"}});
  }
  return new Response(null,{status:404});
}
const mf=new Miniflare({
  modules:["index.js",...globSync("**/*.js",{cwd:"dist/server"}).filter(path=>path!=="index.js")].map(path=>({type:"ESModule",path:resolve("dist/server",path)})),
  modulesRoot:resolve("dist/server"),
  compatibilityDate:"2026-06-03",compatibilityFlags:["nodejs_compat"],
  host:"127.0.0.1",port:3179,outboundService:outbound,
  assets:{directory:"dist/client",binding:"ASSETS",routerConfig:{invoke_user_worker_ahead_of_assets:false,has_user_worker:true},assetConfig:{html_handling:"none"}},
  d1Databases:{DB:"acceptance-d1"},kvNamespaces:{MEDIA:"acceptance-kv"},
  bindings:{APP_ORIGIN:origin,DISCORD_CLIENT_ID:"100000000000000000",DISCORD_CLIENT_SECRET:"test-only-in-memory",ADMIN_DISCORD_IDS:ids.admin},
});
const db=await mf.getD1Database("DB");
const schema=globSync("d1/migrations/*.sql").sort().map(path=>readFileSync(path,"utf8")).join("\n");
const { execFileSync }=await import("node:child_process");
const { mkdtempSync,rmSync }=await import("node:fs");
const { tmpdir }=await import("node:os");
const { join }=await import("node:path");
const fixtureDir=mkdtempSync(join(tmpdir(),"plp-e2e-"));
try {
  const clip=join(fixtureDir,"fixture.mp4");
  execFileSync("ffmpeg",["-nostdin","-loglevel","error","-f","lavfi","-i","testsrc2=size=160x96:rate=15","-t","4","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart",clip]);
  await db.batch(schema.trim().split(/(?<=;)\s*\n(?=CREATE |INSERT )/).map(s=>db.prepare(s)));
  for(const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>{void mf.dispose().then(()=>{rmSync(clip,{force:true}); console.log("Test Worker stopped");process.exit(0);});});
  const health=await mf.dispatchFetch(origin+"/api/public/state");
  if(!health.ok) throw new Error("Worker state endpoint failed (HTTP "+health.status+")");
  console.log("Test Worker ready");
  // This fixture is read only by a separate Playwright process, via the child environment.
  const {spawn}=await import("node:child_process");
  const child=spawn(process.execPath,["node_modules/@playwright/test/cli.js","test",...process.argv.slice(2)],{
    stdio:"inherit",env:{...process.env,E2E_BASE_URL:origin,E2E_REAL_WORKER:"1",E2E_CLIP_PATH:clip},
  });
  const result=await new Promise((ok,reject)=>{child.on("exit",ok);child.on("error",reject);});
  process.exitCode=Number(result??1);
} finally {
  await mf.dispose();
  const { rmdirSync }=await import("node:fs");
  rmSync(join(fixtureDir,"fixture.mp4"),{force:true});
  rmdirSync(fixtureDir);
}
