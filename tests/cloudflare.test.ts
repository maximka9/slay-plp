// @vitest-environment node
import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
import { afterAll,beforeAll,expect,it,vi } from "vitest";
import type { Bindings } from "@/lib/env";
const binding=vi.hoisted(()=>({env:{} as Bindings}));
vi.mock("cloudflare:workers",()=>binding);

const app="http://localhost:3179",oid="100000000000000001",adminId="100000000000000099";
const voter="11111111-1111-4111-8111-111111111111",candidate="22222222-2222-4222-8222-222222222222";
const worker=new Miniflare({modules:true,script:"export default { fetch(){return new Response('test')} }",compatibilityDate:"2026-06-03",d1Databases:["DB"],kvNamespaces:["MEDIA"]});
let db:D1Database;
const run=(statement:string,...params:unknown[])=>db.prepare(statement).bind(...params).run();
beforeAll(async()=>{
  db=await worker.getD1Database("DB") as unknown as D1Database;
  const media=await worker.getKVNamespace("MEDIA") as unknown as KVNamespace;
  Object.assign(binding.env,{DB:db,MEDIA:media,APP_ORIGIN:app,DISCORD_CLIENT_ID:oid,DISCORD_CLIENT_SECRET:"test-only",ADMIN_DISCORD_IDS:adminId});
  const schema=readFileSync(new URL("../d1/migrations/0001_election.sql",import.meta.url),"utf8");
  await db.batch(schema.trim().split(/(?<=;)\s*\n(?=CREATE |INSERT )/).map(s=>db.prepare(s)));
  await run("INSERT INTO participants(id,discord_id,display_name) VALUES(?,?,?),(?,?,?)",voter,oid,"Voter",candidate,"100000000000000002","Candidate");
  await run("INSERT INTO nomination_candidates VALUES('slay-king',?),('slay-king',?)",voter,candidate);
},20_000);
afterAll(async()=>{await worker.dispose();});
const cookieValue=(response:Response,name:string)=>response.headers.getSetCookie().find(v=>v.startsWith(name+"="))?.split(";")[0]??"";
const request=(path:string,cookie="",init:RequestInit={})=>new Request(app+path,{...init,headers:{cookie,origin:app,...init.headers}});
async function attempt(next="/vote") {
  const {begin}=await import("@/lib/auth/discord");
  const response=await begin(request("/api/auth/discord?next="+next));
  const oauth=new URL(response.headers.get("location")!);
  expect(oauth.hostname).toBe("discord.com");
  return {state:oauth.searchParams.get("state")!,scope:oauth.searchParams.get("scope"),binding:cookieValue(response,"plp_oauth")};
}
const provider=(id:string,status=200,member?:Response)=>vi.fn(async (url:URL|string|Request)=>{
  if(String(url).endsWith("/member")) {
    if(!member) throw new Error("Unexpected Discord membership request");
    return member;
  }
  if(status!==200) return Response.json({},{status});
  return Response.json(String(url).endsWith("/token")?{access_token:"test"}:{id,username:"disc",global_name:null,avatar:null});
});

it("consumes OAuth state once, binds it to the browser and rejects expiry, cancellation and Discord errors",async()=>{
  const {callback}=await import("@/lib/auth/discord");
  const call=(state:string,cookie:string,extra="&code=ok",fetcher=provider(oid))=>callback(request("/api/auth/discord/callback?state="+state+extra,cookie),fetcher);
  const a=await attempt();
  expect((await call(a.state,"")).headers.get("location")).toContain("error=state");
  expect((await call(a.state,a.binding)).headers.get("location")).toBe(app+"/vote");
  expect((await call(a.state,a.binding)).headers.get("location")).toContain("error=state");
  const b=await attempt();
  expect((await call(b.state,b.binding,"")).headers.get("location")).toContain("error=code");
  const c=await attempt();
  expect((await call(c.state,c.binding,"&error=access_denied")).headers.get("location")).toContain("error=cancelled");
  const d=await attempt();
  await run("UPDATE oauth_states SET expires_at=1");
  expect((await call(d.state,d.binding)).headers.get("location")).toContain("error=state");
  const e=await attempt();
  expect((await call(e.state,e.binding,"&code=ok",provider(oid,429))).headers.get("location")).toContain("error=rate");
  const f=await attempt();
  expect((await call(f.state,f.binding,"&code=ok",provider(oid,500))).headers.get("location")).toContain("error=discord");
  const g=await attempt();
  expect((await call(g.state,g.binding,"&code=ok",provider("100000000000000005"))).headers.get("location")).toContain("error=denied");
  const h=await attempt("/admin");
  expect((await call(h.state,h.binding)).headers.get("location")).toContain("error=admin");
  const i=await attempt("/admin");
  const success=await call(i.state,i.binding,"&code=ok",provider(adminId));
  expect(success.headers.get("location")).toBe(app+"/admin");
  const {requireAdmin}=await import("@/lib/auth/session");
  expect((await requireAdmin(request("/api/admin/dashboard",cookieValue(success,"plp_session")))).discordId).toBe(adminId);
});

it("requires Discord membership and the configured role even for administrators who vote",async()=>{
  const {callback}=await import("@/lib/auth/discord");
  const {requireAdmin}=await import("@/lib/auth/session");
  const {POST}=await import("@/app/api/ballot/submit/route");
  const guild="100000000000000100",role="100000000000000101";
  const participantId="33333333-3333-4333-8333-333333333333";
  const memberUrl="https://discord.com/api/v10/users/@me/guilds/"+guild+"/member";
  const login=async(next:string,fetcher:ReturnType<typeof provider>)=>{
    const {state,scope,binding}=await attempt(next);
    expect(scope).toBe("identify guilds.members.read");
    return callback(request("/api/auth/discord/callback?state="+state+"&code=ok",binding),fetcher);
  };
  const submit=(session:Response)=>POST(request("/api/ballot/submit",cookieValue(session,"plp_session"),{
    method:"POST",body:JSON.stringify({votes:[{nominationId:"slay-king",candidateId:candidate}]}),
  }));
  Object.assign(binding.env,{DISCORD_GUILD_ID:guild,DISCORD_REQUIRED_ROLE_ID:role});
  try {
    await run("INSERT INTO participants(id,discord_id,display_name) VALUES(?,?,?)",participantId,adminId,"Admin voter");
    await run("UPDATE settings SET voting_status='open'");
    for (const membership of [Response.json({},{status:404}),Response.json({roles:[]})]) {
      const fetcher=provider(adminId,200,membership);
      const denied=await login("/vote",fetcher);
      expect(fetcher.mock.calls.map(([url])=>String(url))).toContain(memberUrl);
      expect(denied.headers.get("location")).toContain("error=membership");
      expect(cookieValue(denied,"plp_session")).toBe("");
    }
    const fetcher=provider(adminId);
    const adminSession=await login("/admin",fetcher);
    expect(adminSession.headers.get("location")).toBe(app+"/admin");
    expect(fetcher.mock.calls.map(([url])=>String(url))).not.toContain(memberUrl);
    expect((await requireAdmin(request("/api/admin/dashboard",cookieValue(adminSession,"plp_session")))).discordId).toBe(adminId);
    expect((await submit(adminSession)).status).toBe(403);
    expect(await db.prepare("SELECT count(*) n FROM ballots").first("n")).toBe(0);

    const verified=await login("/vote",provider(adminId,200,Response.json({roles:[role]})));
    expect(verified.headers.get("location")).toBe(app+"/vote");
    expect((await submit(verified)).status).toBe(201);
  } finally {
    delete binding.env.DISCORD_GUILD_ID;
    delete binding.env.DISCORD_REQUIRED_ROLE_ID;
    await run("UPDATE settings SET voting_status='preparation'");
    await run("DELETE FROM participants WHERE id=?",participantId);
  }
});

it("rolls back invalid ballots, serializes duplicate submissions and preserves publication",async()=>{
  const {callback}=await import("@/lib/auth/discord");
  const {POST}=await import("@/app/api/ballot/submit/route");
  const {publishedSnapshot}=await import("@/lib/election");
  const {POST:logout}=await import("@/app/api/auth/logout/route");
  const a=await attempt();
  const response=await callback(request("/api/auth/discord/callback?state="+a.state+"&code=ok",a.binding),provider(oid));
  const cookie=cookieValue(response,"plp_session");
  const submit=(votes:unknown[])=>POST(request("/api/ballot/submit",cookie,{method:"POST",body:JSON.stringify({votes})}));
  const vote={nominationId:"slay-king",candidateId:candidate};
  expect((await submit([vote])).status).toBe(409);
  await run("UPDATE settings SET voting_status='open'");
  await expect(run("DELETE FROM nomination_candidates WHERE nomination_id='slay-king'")).rejects.toThrow("CANDIDATES_FROZEN");
  await expect(run("INSERT INTO participants(id,discord_id,display_name) VALUES('duplicate',?,'D')",oid)).rejects.toThrow();
  expect((await submit([{...vote,candidateId:voter}])).status).toBe(400);
  expect((await submit([vote,{...vote,nominationId:"gamer"}])).status).toBe(400);
  expect((await db.prepare("SELECT count(*) n FROM ballots").first<{n:number}>())?.n).toBe(0);
  const racing=await Promise.all([submit([vote]),submit([vote])]);
  expect(racing.map(r=>r.status).sort()).toEqual([201,409]);
  await run("UPDATE settings SET voting_status='closed'");
  await expect(publishedSnapshot()).rejects.toThrow("ещё не опубликованы");
  await run("UPDATE settings SET voting_status='published'");
  const before=await publishedSnapshot();
  expect(before.results[0].winners[0]).toMatchObject({name:"Candidate",percentage:100,votes:1});
  await run("UPDATE participants SET display_name='Changed',active=0 WHERE id=?",candidate);
  expect(await publishedSnapshot()).toEqual(before);
  await run("UPDATE settings SET voting_status='preparation'");
  expect((await db.prepare("SELECT count(*) n FROM ballots").first<{n:number}>())?.n).toBe(0);
  expect((await logout(request("/api/auth/logout",cookie,{method:"POST"}))).status).toBe(200);
  expect((await submit([])).status).toBe(401);
});

it("rejects images and videos larger than the server upload limits",async()=>{
  const {avatar,uploadClip}=await import("@/lib/storage");
  const {clipMaxBytes,imageMaxBytes}=await import("@/lib/media-limits");
  const file=new File([new Uint8Array(imageMaxBytes+1)],"avatar.png",{type:"image/png"});
  await expect(avatar(file)).rejects.toMatchObject({status:413});
  const req=request("/api/admin/storage/clip-upload","",{method:"PUT",headers:{
    "Content-Type":"video/mp4","Content-Length":String(clipMaxBytes+1),
  }});
  await expect(uploadClip(req,"slay-king",adminId,clipMaxBytes)).rejects.toMatchObject({
    status:413,message:expect.stringContaining("Сожмите файл или используйте внешний видеохостинг"),
  });
});

it("reads private KV metadata and protects referenced files from cleanup",async()=>{
  const {cleanupStorage,serveObject}=await import("@/lib/storage");
  const media=binding.env.MEDIA;
  const key="avatars/test.png";
  await media.put(key,"0123456789",{metadata:{contentType:"image/png",size:10}});
  await run("INSERT INTO storage_cleanup(object_key,not_before) VALUES(?,unixepoch()+900)",key);
  await run("UPDATE participants SET avatar_object_key=? WHERE id=?",key,voter);
  await run("INSERT INTO storage_cleanup(object_key) VALUES(?)",key);
  expect((await cleanupStorage()).removed).toBe(0);
  const response=await serveObject(request("/api/media"),key);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-length")).toBe("10");
  expect(await response.text()).toBe("0123456789");
  await run("UPDATE participants SET avatar_object_key=NULL WHERE id=?",voter);
  expect((await cleanupStorage()).removed).toBe(1);
  expect(await media.get(key)).toBeNull();
});
it("serializes closure, candidate changes, deactivation and reset with ballot transactions",async()=>{
  const roster=()=>run("DELETE FROM nomination_candidates WHERE nomination_id='slay-king' AND participant_id=?",candidate);
  const reset=()=>run("UPDATE settings SET voting_status='preparation'");
  const open=()=>run("UPDATE settings SET voting_status='open'");
  const ballotId=crypto.randomUUID();
  const submit=()=>db.batch([
    db.prepare("INSERT INTO ballots(id,participant_id) VALUES(?,?)").bind(ballotId,voter),
    db.prepare("INSERT INTO votes(id,ballot_id,nomination_id,candidate_id) VALUES(?,?,'slay-king',?)").bind(crypto.randomUUID(),ballotId,candidate),
  ]);
  const count=async(table:"ballots"|"votes")=>(await db.prepare("SELECT count(*) n FROM "+table).first<{n:number}>())?.n;
  await run("UPDATE participants SET active=1");
  for (const change of [
    ()=>run("UPDATE settings SET voting_status='closed'"),
    ()=>run("UPDATE participants SET active=0 WHERE id=?",voter),
    ()=>run("UPDATE participants SET active=0 WHERE id=?",candidate),
    roster,reset,
  ]) {
    await reset();
    await run("UPDATE participants SET active=1");
    await open();
    const [modified,voted]=await Promise.allSettled([change(),submit()]);
    if(change===roster)expect(modified.status).toBe("rejected");
    else expect(modified.status).toBe("fulfilled");
    expect(await count("votes")).toBe(await count("ballots"));
    if(voted.status==="rejected")expect(await count("ballots")).toBe(0);
  }
  expect(await count("ballots")).toBe(0);
});
it("counts and freezes more than one thousand votes in D1",async()=>{
  await run("UPDATE settings SET voting_status='preparation'");
  await run("UPDATE participants SET active=1");
  await run("UPDATE settings SET voting_status='open'");
  await db.batch([
    db.prepare(`WITH RECURSIVE fixture(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM fixture WHERE n<1005)
      INSERT INTO participants(id,discord_id,display_name) SELECT 'fixture-'||n,'1200000000000'||printf('%05d',n),'Fixture '||n FROM fixture`),
    db.prepare("INSERT INTO ballots(id,participant_id) SELECT id,id FROM participants WHERE id LIKE 'fixture-%'"),
    db.prepare("INSERT INTO votes(id,ballot_id,nomination_id,candidate_id) SELECT id,id,'slay-king',? FROM ballots").bind(candidate),
  ]);
  await run("UPDATE settings SET voting_status='closed'");
  await run("UPDATE settings SET voting_status='published'");
  const {publishedSnapshot}=await import("@/lib/election");
  const award=(await publishedSnapshot()).results.find(row=>row.id==="slay-king");
  expect(award?.winners[0]).toMatchObject({votes:1005,percentage:100});
  await run("UPDATE settings SET voting_status='preparation'");
});
