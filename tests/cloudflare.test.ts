// @vitest-environment node
import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
import { afterAll,beforeAll,expect,it,vi } from "vitest";
import type { Bindings } from "@/lib/env";
const binding=vi.hoisted(()=>({env:{} as Bindings}));
vi.mock("cloudflare:workers",()=>binding);

const app="http://localhost:3179",oid="100000000000000001",adminId="100000000000000099";
const voter="11111111-1111-4111-8111-111111111111",candidate="22222222-2222-4222-8222-222222222222";
const worker=new Miniflare({modules:true,script:"export default { fetch(){return new Response('test')} }",compatibilityDate:"2026-06-03",d1Databases:["DB"],r2Buckets:["MEDIA"]});
let db:D1Database;
const run=(statement:string,...params:unknown[])=>db.prepare(statement).bind(...params).run();
beforeAll(async()=>{
  db=await worker.getD1Database("DB") as unknown as D1Database;
  const media=await worker.getR2Bucket("MEDIA") as unknown as R2Bucket;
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
  return {state:oauth.searchParams.get("state")!,binding:cookieValue(response,"plp_oauth")};
}
const provider=(id:string,status=200)=>vi.fn(async (url:URL|string|Request)=>status!==200?
  Response.json({},{status}):Response.json(String(url).endsWith("/token")?{access_token:"test"}:{id,username:"disc",global_name:null,avatar:null})) as unknown as typeof fetch;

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

it("serves private R2 ranges and protects referenced files from cleanup",async()=>{
  const {cleanupStorage,serveObject}=await import("@/lib/storage");
  const media=binding.env.MEDIA;
  const key="avatars/test.png";
  await media.put(key,"0123456789",{httpMetadata:{contentType:"image/png"}});
  await run("INSERT INTO storage_cleanup(object_key,not_before) VALUES(?,unixepoch()+900)",key);
  await run("UPDATE participants SET avatar_object_key=? WHERE id=?",key,voter);
  await run("INSERT INTO storage_cleanup(object_key) VALUES(?)",key);
  expect((await cleanupStorage()).removed).toBe(0);
  const response=await serveObject(request("/api/media","",{headers:{Range:"bytes=3-5"}}),key);
  expect(response.status).toBe(206);
  expect(response.headers.get("content-range")).toBe("bytes 3-5/10");
  expect(await response.text()).toBe("345");
  expect((await serveObject(request("/api/media","",{headers:{Range:"bytes=99-"}}),key)).status).toBe(416);
  await run("UPDATE participants SET avatar_object_key=NULL WHERE id=?",voter);
  expect((await cleanupStorage()).removed).toBe(1);
  expect(await media.head(key)).toBeNull();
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
