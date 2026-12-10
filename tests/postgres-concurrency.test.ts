// @vitest-environment node
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  const target = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(target.hostname) || target.port !== "54322" || target.pathname !== "/postgres") throw new Error("Concurrency tests require disposable local Supabase");
}
const suite = url ? it : it.skip;
const pool = url ? new Pool({ connectionString: url, max: 8 }) : null;
const uuid = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  if (!pool) return;
  const seed = await pool.query("select 1 from public.participants where id='00000000-0000-4000-8000-000000000001' and name='Local Test Participant'");
  if (!seed.rowCount) throw new Error("Local test seed missing");
  await pool.query("select public.admin_change_voting('reset')");
  await pool.query("delete from public.nominations where id=$1", [uuid(10)]);
  await pool.query("delete from public.participants where id::text like '20000000-%'");
  await pool.query("insert into public.participants(id,name) values ($1,'Race voter'),($2,'Race candidate')", [uuid(1), uuid(2)]);
  await pool.query("insert into public.nominations(id,title) values ($1,'Race award')", [uuid(10)]);
  await pool.query("insert into public.nomination_candidates(nomination_id,participant_id) values ($1,$2)", [uuid(10), uuid(2)]);
  await pool.query("select public.issue_keys($1::jsonb)", [JSON.stringify([{ participantId: uuid(1), hash: "pg-race-key", hint: "••••" }])]);
  await pool.query("select public.admin_change_voting('open')");
});

afterAll(async () => {
  if (!pool) return;
  try {
    const seed = await pool.query("select 1 from public.participants where id='00000000-0000-4000-8000-000000000001' and name='Local Test Participant'");
    if (seed.rowCount) {
      await pool.query("select public.admin_change_voting('reset')");
      await pool.query("delete from public.nominations where id=$1", [uuid(10)]);
      await pool.query("delete from public.participants where id=any($1::uuid[])", [[uuid(1), uuid(2), uuid(50)]]);
    }
  } finally { await pool.end(); }
});

suite("independent PostgreSQL connections serialize conflicting election operations", async () => {
  if (!pool) return;
  const key = (await pool.query<{ id: string }>("select id from public.access_keys where participant_id=$1", [uuid(1)])).rows[0].id;
  const ballot = JSON.stringify([{ nominationId: uuid(10), candidateId: uuid(2) }]);
  const concurrently = (queries: Array<() => Promise<unknown>>) => Promise.allSettled(queries.map(query => query()));
  const submit = () => pool!.query("select public.submit_ballot($1,$2,$3::jsonb)", [uuid(1), key, ballot]);

  const duplicateVotes = await concurrently([submit, submit]);
  expect(duplicateVotes.filter(x => x.status === "fulfilled")).toHaveLength(1);
  expect(Number((await pool.query("select count(*) from public.ballots where participant_id=$1", [uuid(1)])).rows[0].count)).toBe(1);
  expect(Number((await pool.query("select count(*) from public.votes v join public.ballots b on b.id=v.ballot_id where b.participant_id=$1", [uuid(1)])).rows[0].count)).toBe(1);

  await pool.query("select public.admin_change_voting('reset')");
  await pool.query("select public.admin_change_voting('open')");
  const closeRace = await concurrently([
    () => pool!.query("select public.admin_change_voting('close')"),
    submit,
  ]);
  expect(closeRace.some(x => x.status === "fulfilled")).toBe(true);
  const state = await pool.query<{ voting_status: string; ballots: string }>("select s.voting_status,(select count(*) from public.ballots)::text ballots from public.settings s where id");
  expect(state.rows[0].voting_status).toBe("closed");
  expect(Number(state.rows[0].ballots)).toBeLessThanOrEqual(1);

  // Revoking a key and submitting with it must have one serial outcome.
  await pool.query("select public.admin_change_voting('reset')");
  await pool.query("select public.admin_change_voting('open')");
  const keyRace = await concurrently([
    submit,
    () => pool!.query("select public.change_key($1,'revoke')", [key]),
  ]);
  const keyStatus = (await pool.query("select status from public.access_keys where id=$1", [key])).rows[0].status;
  const ballotCount = Number((await pool.query("select count(*) from public.ballots where participant_id=$1", [uuid(1)])).rows[0].count);
  expect(keyRace.some(x => x.status === "fulfilled")).toBe(true);
  expect(keyStatus).toBe("revoked");
  expect(ballotCount).toBeLessThanOrEqual(1);

  // Candidate deactivation races submission. A committed vote may only target the candidate;
  // if deactivation wins, the RPC rejects and no ballot is left behind.
  await pool.query("select public.admin_change_voting('reset')");
  await pool.query("select public.admin_change_voting('open')");
  await pool.query("update public.access_keys set status='active',revoked_at=null where id=$1", [key]);
  const candidateRace = await concurrently([
    submit,
    () => pool!.query("update public.participants set active=false where id=$1", [uuid(2)]),
  ]);
  expect(candidateRace.some(x => x.status === "fulfilled")).toBe(true);
  const candidateState = await pool.query<{ active: boolean; votes: string; ballots: string }>(
    "select p.active,(select count(*) from public.votes v join public.ballots b on b.id=v.ballot_id where b.participant_id=$1 and v.candidate_id=p.id)::text votes,(select count(*) from public.ballots b where b.participant_id=$1)::text ballots from public.participants p where p.id=$2",
    [uuid(1), uuid(2)],
  );
  expect(candidateState.rows[0].active).toBe(false);
  expect(Number(candidateState.rows[0].votes)).toBe(Number(candidateState.rows[0].ballots));

  // Two reissues of the same key row cannot leave two active keys.
  const reissueRace = await concurrently([
    () => pool!.query("select public.change_key($1,'reissue',$2,'••••')", [key, "reissue-hash-a"]),
    () => pool!.query("select public.change_key($1,'reissue',$2,'••••')", [key, "reissue-hash-b"]),
  ]);
  expect(reissueRace.filter(x => x.status === "fulfilled")).toHaveLength(1);
  expect(Number((await pool.query("select count(*) from public.access_keys where participant_id=$1 and status='active'", [uuid(1)])).rows[0].count)).toBe(1);

  // Candidate replacement and opening voting are serialized by the election lock.
  await pool.query("select public.admin_change_voting('reset')");
  await pool.query("update public.participants set active=true where id=$1", [uuid(2)]);
  const rosterRace = await concurrently([
    () => pool!.query("select public.replace_nomination_candidates($1,$2::uuid[])", [uuid(10), [uuid(1)]]),
    () => pool!.query("select public.admin_change_voting('open')"),
  ]);
  expect(rosterRace.some(x => x.status === "fulfilled")).toBe(true);
  const roster = await pool.query<{ voting_status: string; candidate_ids: string[] }>(
    "select s.voting_status,array(select participant_id::text from public.nomination_candidates where nomination_id=$1 order by participant_id) candidate_ids from public.settings s where id",
    [uuid(10)],
  );
  expect(roster.rows[0].voting_status).toBe("open");
  expect(roster.rows[0].candidate_ids).toHaveLength(1);
  expect([uuid(1), uuid(2)]).toContain(roster.rows[0].candidate_ids[0]);
});

suite("storage cleanup claims and pending upload registration remain exclusive", async () => {
  if (!pool) return;
  const path = `race/${Date.now()}.png`;
  const leaseA = "30000000-0000-4000-8000-000000000001";
  const leaseB = "30000000-0000-4000-8000-000000000002";
  await pool.query("delete from public.storage_cleanup where bucket='avatars' and path=$1", [path]);
  await pool.query("insert into public.storage_cleanup(bucket,path,not_before,upload_pending) values('avatars',$1,clock_timestamp()+interval '1 minute',true)", [path]);

  const claiming = await Promise.all([
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseA]),
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseB]),
  ]);
  expect(claiming.flatMap(result => result.rows)).toHaveLength(0);

  // Pending uploads are registered only while their cleanup row remains unleased.
  await pool.query("insert into public.participants(id,name,avatar_path) values($1,'Upload race',$2)", [uuid(50), path]);
  await pool.query("update public.storage_cleanup set not_before=clock_timestamp()-interval '1 second' where bucket='avatars' and path=$1", [path]);
  const claims = await Promise.all([
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseA]),
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseB]),
  ]);
  expect(claims.flatMap(result => result.rows)).toHaveLength(0);
  expect(Number((await pool.query("select count(*) from public.participants where id=$1 and avatar_path=$2", [uuid(50), path])).rows[0].count)).toBe(1);

  await pool.query("delete from public.participants where id=$1", [uuid(50)]);
  await pool.query("update public.storage_cleanup set upload_pending=false,not_before=clock_timestamp()-interval '1 second' where bucket='avatars' and path=$1", [path]);
  const released = await Promise.all([
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseA]),
    pool.query("select * from public.claim_storage_cleanup($1)", [leaseB]),
  ]);
  expect(released.flatMap(result => result.rows)).toHaveLength(1);
  expect((await pool.query("select lease from public.storage_cleanup where bucket='avatars' and path=$1", [path])).rows[0].lease).toBeTruthy();
  await pool.query("delete from public.storage_cleanup where bucket='avatars' and path=$1", [path]);
});
