import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const migration = readFileSync(path.resolve(__dirname, "../supabase/migrations/202612090001_initial.sql"), "utf8");

describe("database security contract", () => {
  it("enforces one ballot per participant and one vote per nomination", () => {
    expect(migration).toMatch(/participant_id uuid not null unique references public\.participants/);
    expect(migration).toMatch(/unique \(ballot_id, nomination_id\)/);
  });

  it("submits a ballot atomically and updates key usage only after votes", () => {
    expect(migration).toMatch(/create or replace function public\.submit_ballot[\s\S]*?insert into public\.ballots/);
    expect(migration).toMatch(/create or replace function public\.submit_ballot[\s\S]*?for v_vote in select value from jsonb_array_elements/);
    expect(migration).toMatch(/create or replace function public\.submit_ballot[\s\S]*?update public\.access_keys set last_used_at/);
    expect(migration).toMatch(/when unique_violation then\s*raise exception 'ALREADY_VOTED'/);
  });

  it("forbids self-votes and validates nomination candidates", () => {
    expect(migration).toContain("if v_candidate_id = p_participant_id then raise exception 'SELF_VOTE_FORBIDDEN'; end if;");
    expect(migration).toMatch(/foreign key \(nomination_id, candidate_id\)[\s\S]*references public\.nomination_candidates/);
  });

  it("protects tables with RLS and gates result publication", () => {
    for (const table of ["settings", "participants", "admins", "access_keys", "nominations", "nomination_candidates", "clips", "ballots", "votes", "login_attempts"]) {
      expect(migration).toContain(`alter table public.${table} enable row level security;`);
    }
    expect(migration).toMatch(/when 'publish' then[\s\S]*if v_current <> 'closed' then raise exception 'VOTING_NOT_CLOSED'/);
    expect(migration).toMatch(/v_next := 'published'; update public\.settings set voting_status = v_next, results_published_at = now\(\)/);
  });

  it("serializes voting transitions with submissions and rate-limits logins persistently", () => {
    expect(migration).toMatch(/create or replace function public\.submit_ballot[\s\S]*?pg_advisory_xact_lock\(2026, 1\)/);
    expect(migration).toMatch(/create or replace function public\.admin_change_voting[\s\S]*?pg_advisory_xact_lock\(2026, 1\)/);
    expect(migration).toMatch(/create or replace function public\.consume_login_attempt/);
    expect(migration).toMatch(/revoke all on function public\.consume_login_attempt\(text, integer\) from public, anon, authenticated/);
    expect(migration).toMatch(/grant execute on function public\.consume_login_attempt\(text, integer\) to service_role/);
  });

  it("keeps media private and seeds all eight exact nominations", () => {
    expect(migration).toMatch(/values \('avatars', 'avatars', false,[\s\S]*?\('clips', 'clips', false/);
    for (const title of ["SLAY KING", "SLAU QUEEN", "ЗАВОЗ ГОДА", "ХАРИЗМА ГОДА", "ЗАВОЗЯТОР ГОДА", "ГЕЙМЕР ГОДА", "ЛОУСКИЛЛ ГОДА", "ПЕРЕОБУВ ГОДА"]) {
      expect(migration).toContain(title);
    }
  });

  it("allows stable manual ordering without unique-position collisions", () => {
    expect(migration).toContain("create index nominations_sort_order_idx on public.nominations(sort_order)");
    expect(migration).not.toContain("nominations_sort_order_unique");
  });
});
