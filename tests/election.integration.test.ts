// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const migration = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const nomination = id(100);
const key = (n: number) => ({ participantId: id(n), hash: `hash-${n}`, hint: "••••" });
const issue = (items: ReturnType<typeof key>[]) => db.query<{ value: { id: string }[] }>("select public.issue_keys($1) value", [JSON.stringify(items)]);
const change = (keyId: string, action: string, hash?: string) => db.query("select public.change_key($1,$2,$3,'••••')", [keyId, action, hash ?? null]);
const candidates = (...people: number[]) => db.query("select public.replace_nomination_candidates($1,$2)", [nomination, people.map(id)]);
const submit = (person: number, keyId: string, candidate: number) => db.query("select public.submit_ballot($1,$2,$3)", [id(person), keyId, JSON.stringify([{ nominationId: nomination, candidateId: id(candidate) }])]);
type Snapshot = { locked?: boolean; submittedBallots: number; totalParticipants: number; results: Array<{ id: string; totalVotes: number; candidates: Array<{ votes: number; percentage: number }> }> };
const snapshot = async (publicView: boolean) => (await db.query<{ value: Snapshot }>("select public.election_snapshot($1) value", [publicView])).rows[0].value;

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  // PostgreSQL exposes gen_random_uuid in core. Supabase has pgcrypto installed.
  await db.exec(migration("202612090001_initial.sql").replace("create extension if not exists pgcrypto;", ""));
  await db.exec(migration("202612090002_integrity.sql"));
}, 30_000);

afterAll(async () => { await db.close(); });

it("preserves ballots and verifies atomic key and election operations in PostgreSQL", async () => {
  for (let n = 1; n <= 6; n++) await db.query("insert into public.participants(id,name) values($1,$2)", [id(n), `Person ${n}`]);
  await db.query("insert into public.nominations(id,title) values($1,'Integration')", [nomination]);
  await candidates(2, 3);
  const keys = (await issue([key(1), key(4), key(5)])).rows[0].value;
  await expect(issue([key(6), key(4)])).rejects.toThrow();
  expect((await db.query("select id from public.access_keys where participant_id=$1", [id(6)])).rows).toHaveLength(0);
  await expect(change(keys[0].id, "reissue", key(4).hash)).rejects.toThrow();
  expect((await db.query<{ status: string }>("select status from public.access_keys where id=$1", [keys[0].id])).rows[0].status).toBe("active");
  const conflicting = await Promise.allSettled([issue([key(6)]), issue([key(6)])]);
  expect(conflicting.filter(r => r.status === "fulfilled")).toHaveLength(1);
  await db.exec("select public.admin_change_voting('open')");
  await db.query("update public.participants set active=false where id=$1", [id(3)]);
  await expect(submit(1, keys[0].id, 3)).rejects.toThrow("INVALID_CANDIDATE");
  const duplicate = await Promise.allSettled([submit(1, keys[0].id, 2), submit(1, keys[0].id, 2)]);
  expect(duplicate.filter(r => r.status === "fulfilled")).toHaveLength(1);
  const login = async (hash: string) => (await db.query<{ value: { status: string } }>("select public.login_by_key('iphash',$1) value", [hash])).rows[0].value.status;
  expect(await login(key(4).hash)).toBe("ok");
  await change(keys[1].id, "revoke");
  expect(await login(key(4).hash)).toBe("invalid");
  for (let n = 0; n < 9; n++) expect(await login("unknown")).toBe("invalid");
  expect(await login(key(1).hash)).toBe("limited");
  await expect(submit(4, keys[1].id, 2)).rejects.toThrow("ACCESS_DENIED");
  const closing = await Promise.allSettled([db.exec("select public.admin_change_voting('close')"), submit(5, keys[2].id, 2)]);
  expect(closing[0].status).toBe("fulfilled");
  await expect(submit(5, keys[2].id, 2)).rejects.toThrow("VOTING_NOT_OPEN");
  await candidates(2, 3, 6);
  await expect(candidates(3, 6)).rejects.toThrow("CANDIDATE_HAS_VOTES");
  await db.query("update public.participants set active=false where id in ($1,$2)", [id(1), id(2)]);
  expect(await snapshot(true)).toEqual({ locked: true });
  const historical = await snapshot(false);
  expect(historical.totalParticipants).toBe(4);
  expect(historical.results.find(r => r.id === nomination)?.totalVotes).toBe(1);
  await db.exec(`
    insert into public.participants(id,name)
      select md5('participant'||i)::uuid, 'Fixture '||i from generate_series(1,1005) i;
    insert into public.access_keys(participant_id,key_hash,display_hint)
      select md5('participant'||i)::uuid, 'fixture-'||i, 'fixture' from generate_series(1,1005) i;
    insert into public.ballots(participant_id,access_key_id)
      select participant_id,id from public.access_keys where key_hash like 'fixture-%';
    insert into public.votes(ballot_id,nomination_id,candidate_id)
      select b.id,'${nomination}','${id(2)}' from public.ballots b join public.access_keys k on k.id=b.access_key_id where k.key_hash like 'fixture-%';
    select public.admin_change_voting('publish');
  `);
  const result = (await snapshot(true)).results.find(r => r.id === nomination);
  expect(result?.totalVotes).toBe(1006);
  expect(result?.candidates[0]).toMatchObject({ votes: 1006, percentage: 100 });
  expect(result).toEqual((await snapshot(false)).results.find(r => r.id === nomination));
  await db.exec("select public.admin_change_voting('reset')");
  expect((await snapshot(false)).submittedBallots).toBe(0);
}, 30_000);

it("freezes closed candidates and published names and avatars until reset", async () => {
  await db.exec(migration("202612090003_acceptance.sql"));
  const reserve = (path: string) => db.query(
    "insert into public.storage_cleanup(bucket,path,not_before,upload_pending) values('avatars',$1,now()+interval '15 minutes',true)", [path],
  );
  await reserve("original.png");
  await db.query("update public.participants set avatar_path='original.png', active=true where id=$1", [id(2)]);
  await db.exec("select public.admin_change_voting('open'); select public.admin_change_voting('close');");
  await expect(candidates(2, 6)).rejects.toThrow("CANDIDATES_FROZEN");
  await expect(db.exec("select public.admin_change_voting('open')")).rejects.toThrow("VOTING_ALREADY_CLOSED");
  await db.exec("select public.admin_change_voting('publish')");
  const original = (await snapshot(true)).results;
  expect(original.find(r => r.id === nomination)?.candidates).toContainEqual(expect.objectContaining({ name: "Person 2", avatar_path: "original.png" }));
  await reserve("replacement.png");
  await db.query("update public.participants set name='Renamed',avatar_path='replacement.png',active=false where id=$1", [id(2)]);
  expect((await snapshot(true)).results).toEqual(original);
  expect((await snapshot(false)).results).toEqual(original);
  const exportResult = await db.query<{ value: { election: Snapshot } }>("select public.export_election() value");
  expect(exportResult.rows[0].value.election.results).toEqual(original);
  const claim = (n: number) => db.query<{ path: string }>("select * from public.claim_storage_cleanup($1)", [id(n)]);
  expect((await claim(90)).rows).toEqual([]);
  await db.exec("select public.admin_change_voting('reset')");
  expect(await snapshot(true)).toEqual({ locked: true });
  expect((await claim(90)).rows).toEqual([{ bucket: "avatars", path: "original.png" }]);
  expect((await claim(91)).rows).toEqual([]);
  await expect(db.query("update public.participants set avatar_path='original.png' where id=$1", [id(2)])).rejects.toThrow("AVATAR_UPLOAD_EXPIRED");
  await candidates(6);
}, 30_000);
