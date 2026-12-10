begin;

create or replace function public.guard_candidates() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists(select 1 from public.settings where voting_status <> 'preparation')
     or exists(select 1 from public.ballots)
     or tg_op = 'UPDATE' then
    raise exception 'CANDIDATES_FROZEN';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create table public.published_election (
  id boolean primary key default true check(id),
  results jsonb not null
);
alter table public.published_election enable row level security;
alter function public.election_snapshot(boolean) rename to election_live_snapshot;
revoke all on function public.election_live_snapshot(boolean) from service_role;

create function public.election_snapshot(p_public boolean default true) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when saved.results is null then live.payload
              else jsonb_set(live.payload, '{results}', saved.results) end
  from (select public.election_live_snapshot(p_public) payload) live
  left join public.published_election saved
    on live.payload->'settings'->>'voting_status' = 'published';
$$;
revoke all on function public.election_snapshot(boolean) from public,anon,authenticated;
grant execute on function public.election_snapshot(boolean) to service_role;

-- Seed the frozen view for installations that have already published an election.
insert into public.published_election(results)
select public.election_live_snapshot(false)->'results'
from public.settings where id and voting_status='published';

create function public.freeze_election() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.voting_status = 'published' and old.voting_status <> 'published' then
    insert into public.published_election(results) values(public.election_live_snapshot(false)->'results');
  elsif new.voting_status = 'preparation' and old.voting_status = 'published' then
    delete from public.published_election where id;
  end if;
  return new;
end;
$$;
create trigger freeze_election after update of voting_status on public.settings
for each row execute function public.freeze_election();
revoke all on function public.freeze_election() from public,anon,authenticated;

alter table public.storage_cleanup
  add column upload_pending boolean not null default false,
  add column lease uuid,
  add column leased_until timestamptz;
update public.storage_cleanup set upload_pending=true where bucket='clips' and not_before>now();
grant select,insert,update,delete on public.storage_cleanup to service_role;

create or replace function public.consume_clip_upload() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.storage_path is not null then
    delete from public.storage_cleanup where bucket='clips' and path=new.storage_path
      and upload_pending and lease is null and not_before>clock_timestamp();
    if not found then raise exception 'CLIP_UPLOAD_EXPIRED'; end if;
  end if;
  return new;
end;
$$;

create function public.track_avatar_files() returns trigger
language plpgsql security definer set search_path=public as $$
declare retired text; uploaded text;
begin
  if tg_op <> 'INSERT' then retired := old.avatar_path; end if;
  if tg_op <> 'DELETE' then uploaded := new.avatar_path; end if;
  if retired is not distinct from uploaded then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if uploaded is not null then
    delete from public.storage_cleanup where bucket='avatars' and path=uploaded
      and upload_pending and lease is null and not_before>clock_timestamp();
    if not found then raise exception 'AVATAR_UPLOAD_EXPIRED'; end if;
  end if;
  if retired is not null then
    insert into public.storage_cleanup(bucket,path) values('avatars',retired)
      on conflict(bucket,path) do update set upload_pending=false;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger track_avatar_files before insert or update of avatar_path or delete on public.participants
for each row execute function public.track_avatar_files();
revoke all on function public.track_avatar_files() from public,anon,authenticated;

create function public.claim_storage_cleanup(p_lease uuid) returns table(bucket text,path text)
language sql security definer set search_path=public as $$
  with eligible as (
    select q.bucket,q.path from public.storage_cleanup q
    where q.not_before<=clock_timestamp() and (q.leased_until is null or q.leased_until<=clock_timestamp())
      and (
        (q.bucket='clips' and not exists(select 1 from public.clips c where c.storage_path=q.path))
        or (q.bucket='avatars'
          and not exists(select 1 from public.participants p where p.avatar_path=q.path)
          and not exists(select 1 from public.published_election e
            cross join lateral jsonb_array_elements(e.results) n
            cross join lateral jsonb_array_elements(n->'candidates') c
            where c->>'avatar_path'=q.path))
      )
    order by q.not_before,q.bucket,q.path limit 20 for update of q skip locked
  )
  update public.storage_cleanup q
    set lease=p_lease, leased_until=clock_timestamp()+interval '5 minutes', upload_pending=false
  from eligible e where q.bucket=e.bucket and q.path=e.path
  returning q.bucket,q.path;
$$;
revoke all on function public.claim_storage_cleanup(uuid) from public,anon,authenticated;
grant execute on function public.claim_storage_cleanup(uuid) to service_role;

update storage.buckets set file_size_limit=4194304 where id='avatars';
create or replace function public.admin_change_voting(p_action text, p_ends_at timestamptz default null)
returns public.voting_status language plpgsql security definer set search_path = public as $$
declare v_current public.voting_status; v_next public.voting_status;
begin
  perform pg_advisory_xact_lock(2026, 1);
  select voting_status into v_current from public.settings where id = true for update;
  case p_action
    when 'open' then
      if v_current = 'published' then raise exception 'RESULTS_ALREADY_PUBLISHED'; end if;
      if v_current = 'closed' then raise exception 'VOTING_ALREADY_CLOSED'; end if;
      v_next := 'open';
      update public.settings set voting_status = v_next, voting_ends_at = coalesce(p_ends_at,voting_ends_at), results_published_at = null where id = true;
    when 'close' then
      if v_current <> 'open' then raise exception 'VOTING_NOT_OPEN'; end if;
      v_next := 'closed'; update public.settings set voting_status = v_next where id = true;
    when 'publish' then
      if v_current <> 'closed' then raise exception 'VOTING_NOT_CLOSED'; end if;
      v_next := 'published'; update public.settings set voting_status = v_next, results_published_at = now() where id = true;
    when 'set_deadline' then
      if v_current = 'published' then raise exception 'RESULTS_ALREADY_PUBLISHED'; end if;
      v_next := v_current; update public.settings set voting_ends_at = p_ends_at where id = true;
    when 'reset' then
      delete from public.ballots where id is not null;
      v_next := 'preparation'; update public.settings set voting_status = v_next, results_published_at = null, voting_ends_at = null where id = true;
    else raise exception 'INVALID_ACTION';
  end case;
  return v_next;
end;
$$;

commit;
