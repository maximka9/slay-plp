-- Apply after 202612090001_initial.sql. No existing ballots are deleted.
begin;

-- Statement locks are taken before row locks, also for direct service-role writes.
create function public.lock_election() returns trigger language plpgsql set search_path = public as $$
begin perform pg_advisory_xact_lock(2026, 1); return null; end;
$$;
create trigger election_lock before insert or update or delete on public.participants for each statement execute function public.lock_election();
create trigger election_lock before insert or update or delete on public.access_keys for each statement execute function public.lock_election();
create trigger election_lock before insert or update or delete on public.nominations for each statement execute function public.lock_election();
create trigger election_lock before insert or update or delete on public.nomination_candidates for each statement execute function public.lock_election();

create function public.guard_nomination() returns trigger language plpgsql set search_path = public as $$
declare frozen boolean;
begin
  select voting_status <> 'preparation' or exists(select 1 from public.ballots) into frozen from public.settings where id;
  if frozen then
    if TG_OP <> 'UPDATE' then raise exception 'NOMINATIONS_FROZEN'; end if;
    if row(new.title,new.description,new.icon,new.active) is distinct from row(old.title,old.description,old.icon,old.active) then raise exception 'NOMINATIONS_FROZEN'; end if;
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_nomination before insert or update or delete on public.nominations for each row execute function public.guard_nomination();

create function public.guard_candidates() returns trigger language plpgsql set search_path = public as $$
begin
  if exists(select 1 from public.settings where voting_status in ('open','published')) then raise exception 'CANDIDATES_FROZEN'; end if;
  if TG_OP = 'UPDATE' then raise exception 'CANDIDATES_FROZEN'; end if;
  if TG_OP = 'DELETE' then
    if exists(select 1 from public.votes where nomination_id=old.nomination_id and candidate_id=old.participant_id) then raise exception 'CANDIDATE_HAS_VOTES'; end if;
    return old;
  end if;
  return new;
end;
$$;
create trigger guard_candidates before insert or update or delete on public.nomination_candidates for each row execute function public.guard_candidates();

create or replace function public.replace_nomination_candidates(p_nomination_id uuid, p_participant_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(2026,1);
  if p_participant_ids is null or array_position(p_participant_ids,null) is not null then raise exception 'INVALID_PARTICIPANT'; end if;
  if not exists(select 1 from public.nominations where id=p_nomination_id) then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from unnest(p_participant_ids) u(id) left join public.participants p on p.id=u.id where p.id is null or (not p.active and not exists(select 1 from public.nomination_candidates nc where nc.nomination_id=p_nomination_id and nc.participant_id=p.id))) then raise exception 'INVALID_PARTICIPANT'; end if;
  delete from public.nomination_candidates where nomination_id=p_nomination_id and not(participant_id=any(p_participant_ids));
  insert into public.nomination_candidates(nomination_id,participant_id)
  select p_nomination_id,u.id from (select distinct unnest(p_participant_ids) id) u
  where not exists(select 1 from public.nomination_candidates nc where nc.nomination_id=p_nomination_id and nc.participant_id=u.id);
end;
$$;

create or replace function public.submit_ballot(p_participant_id uuid,p_access_key_id uuid,p_votes jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare ballot uuid; v jsonb; nomination uuid; candidate uuid;
begin
  perform pg_advisory_xact_lock(2026,1);
  if not exists(select 1 from public.settings where id and voting_status='open' and (voting_ends_at is null or voting_ends_at>clock_timestamp())) then raise exception 'VOTING_NOT_OPEN'; end if;
  if not exists(select 1 from public.access_keys k join public.participants p on p.id=k.participant_id where k.id=p_access_key_id and p.id=p_participant_id and k.status='active' and p.active) then raise exception 'ACCESS_DENIED'; end if;
  if p_votes is null or jsonb_typeof(p_votes)<>'array' then raise exception 'INVALID_BALLOT'; end if;
  insert into public.ballots(participant_id,access_key_id) values(p_participant_id,p_access_key_id) returning id into ballot;
  for v in select value from jsonb_array_elements(p_votes) loop
    nomination := (v->>'nominationId')::uuid; candidate := (v->>'candidateId')::uuid;
    if candidate=p_participant_id then raise exception 'SELF_VOTE_FORBIDDEN'; end if;
    if not exists(select 1 from public.nomination_candidates nc join public.nominations n on n.id=nc.nomination_id join public.participants p on p.id=nc.participant_id where n.id=nomination and p.id=candidate and n.active and p.active) then raise exception 'INVALID_CANDIDATE'; end if;
    insert into public.votes(ballot_id,nomination_id,candidate_id) values(ballot,nomination,candidate);
  end loop;
  return ballot;
exception when unique_violation then raise exception 'ALREADY_VOTED';
end;
$$;
comment on column public.access_keys.last_used_at is 'Last successful login; ballot timestamp lives in ballots.submitted_at. Legacy values may include submission timestamps.';

create function public.issue_keys(p_keys jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare item jsonb; inserted public.access_keys; result jsonb := '[]';
begin
  perform pg_advisory_xact_lock(2026,1);
  if jsonb_typeof(p_keys) <> 'array' or jsonb_array_length(p_keys) not between 1 and 100 then raise exception 'INVALID_KEYS'; end if;
  for item in select value from jsonb_array_elements(p_keys) loop
    if not exists(select 1 from public.participants where id=(item->>'participantId')::uuid and active) then raise exception 'INVALID_PARTICIPANT'; end if;
    insert into public.access_keys(participant_id,key_hash,display_hint) values((item->>'participantId')::uuid,item->>'hash',item->>'hint') returning * into inserted;
    result := result || jsonb_build_array(jsonb_build_object('id',inserted.id,'participantId',inserted.participant_id));
  end loop;
  return result;
end;
$$;

create function public.change_key(p_id uuid,p_action text,p_hash text default null,p_hint text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare current_key public.access_keys; created public.access_keys;
begin
  perform pg_advisory_xact_lock(2026,1);
  select * into current_key from public.access_keys where id=p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_action='delete' then delete from public.access_keys where id=p_id; return '{}'::jsonb; end if;
  if p_action not in ('revoke','reissue') then raise exception 'INVALID_ACTION'; end if;
  -- A stale reissue request cannot revoke a replacement key.
  if p_action='reissue' and exists(select 1 from public.access_keys where participant_id=current_key.participant_id and status='active' and id<>p_id) then raise exception 'KEY_CONFLICT'; end if;
  update public.access_keys set status='revoked',revoked_at=coalesce(revoked_at,now()) where id=p_id;
  if p_action='revoke' then return '{}'::jsonb; end if;
  if not exists(select 1 from public.participants where id=current_key.participant_id and active) then raise exception 'INVALID_PARTICIPANT'; end if;
  insert into public.access_keys(participant_id,key_hash,display_hint) values(current_key.participant_id,p_hash,p_hint) returning * into created;
  return jsonb_build_object('id',created.id,'participantId',created.participant_id);
end;
$$;

-- One SQL snapshot; JSON aggregation is unaffected by PostgREST's row limit.
create function public.election_snapshot(p_public boolean default true) returns jsonb
language sql stable security definer set search_path=public as $$
with counts as (
  select nomination_id,candidate_id,count(*) votes, round(100.0 * count(*) / sum(count(*)) over (partition by nomination_id), 1) percentage from public.votes group by nomination_id,candidate_id
), totals as (
  select n.id,n.title,n.description,n.icon,n.sort_order,
    coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'avatar_path',p.avatar_path,'votes',coalesce(c.votes,0),'percentage',coalesce(c.percentage,0)) order by coalesce(c.votes,0) desc,p.name) filter(where p.id is not null),'[]') candidates,
    coalesce(sum(c.votes),0) total
  from public.nominations n left join public.nomination_candidates nc on nc.nomination_id=n.id
  left join public.participants p on p.id=nc.participant_id
  left join counts c on c.nomination_id=n.id and c.candidate_id=p.id
  where n.active or exists(select 1 from counts where nomination_id=n.id)
  group by n.id
), results as (
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'description',description,'icon',icon,'totalVotes',total,'candidates',candidates) order by sort_order,id),'[]') value from totals
)
select case when p_public and s.voting_status<>'published' then jsonb_build_object('locked',true) else
  jsonb_build_object('settings',to_jsonb(s),'results',r.value,'publishedAt',s.results_published_at) ||
  case when p_public then '{}'::jsonb else jsonb_build_object(
    'totalParticipants',(select count(*) from public.participants p where active or exists(select 1 from public.ballots b where b.participant_id=p.id)),
    'submittedBallots',(select count(*) from public.ballots),
    'nominations',(select count(*) from public.nominations where active),
    'keysCreated',(select count(*) from public.access_keys),
    'keysIssued',(select count(*) from public.access_keys where status='active'),
    'voters',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'submitted_at',b.submitted_at,'participants',jsonb_build_object('id',p.id,'name',p.name)) order by b.submitted_at desc),'[]') from public.ballots b join public.participants p on p.id=b.participant_id)
  ) end end
from public.settings s cross join results r where s.id;
$$;

create function public.export_election() returns jsonb language sql stable security definer set search_path=public as $$
select jsonb_build_object('exportedAt',now(),
 'participants',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active)),'[]') from public.participants),
 'nominations',(select coalesce(jsonb_agg(to_jsonb(n)),'[]') from public.nominations n),
 'candidates',(select coalesce(jsonb_agg(to_jsonb(nc)),'[]') from public.nomination_candidates nc),
 'election',public.election_snapshot(false));
$$;

revoke all on function public.issue_keys(jsonb),public.change_key(uuid,text,text,text),public.election_snapshot(boolean),public.export_election() from public,anon,authenticated;
grant execute on function public.issue_keys(jsonb),public.change_key(uuid,text,text,text),public.election_snapshot(boolean),public.export_election() to service_role;
revoke all on function public.lock_election(),public.guard_nomination(),public.guard_candidates() from public,anon,authenticated;

-- Transactional outbox: Storage deletion can be retried after a network failure.
create table public.storage_cleanup(bucket text not null,path text not null,not_before timestamptz not null default now(),primary key(bucket,path));
alter table public.storage_cleanup enable row level security;
create function public.queue_clip_cleanup() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if old.storage_path is not null then insert into public.storage_cleanup(bucket,path) values('clips',old.storage_path) on conflict(bucket,path) do update set not_before=now(); end if;
 return old;
end;
$$;
create trigger queue_clip_cleanup after delete on public.clips for each row execute function public.queue_clip_cleanup();
revoke all on function public.queue_clip_cleanup() from public,anon,authenticated;
-- Keep configured Free-compatible maximum enforced by Storage itself.
update storage.buckets set file_size_limit=52428800 where id='clips';
create function public.consume_clip_upload() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.storage_path is not null then
    delete from public.storage_cleanup where bucket='clips' and path=new.storage_path and not_before>clock_timestamp();
    if not found then raise exception 'CLIP_UPLOAD_EXPIRED'; end if;
  end if;
  return new;
end;
$$;
create trigger consume_clip_upload before insert on public.clips for each row execute function public.consume_clip_upload();
revoke all on function public.consume_clip_upload() from public,anon,authenticated;
create or replace function public.admin_change_voting(p_action text, p_ends_at timestamptz default null)
returns public.voting_status language plpgsql security definer set search_path = public as $$
declare v_current public.voting_status; v_next public.voting_status;
begin
  perform pg_advisory_xact_lock(2026, 1);
  select voting_status into v_current from public.settings where id = true for update;
  case p_action
    when 'open' then
      if v_current = 'published' then raise exception 'RESULTS_ALREADY_PUBLISHED'; end if;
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
      delete from public.ballots;
      v_next := 'preparation'; update public.settings set voting_status = v_next, results_published_at = null, voting_ends_at = null where id = true;
    else raise exception 'INVALID_ACTION';
  end case;
  return v_next;
end;
$$;
create function public.login_by_key(p_ip_hash text,p_key_hash text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare matched record;
begin
  perform pg_advisory_xact_lock(2026,1);
  perform pg_advisory_xact_lock(hashtext(p_ip_hash));
  delete from public.login_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.login_attempts where ip_hash=p_ip_hash and attempted_at>=now()-interval '15 minutes') >= 10 then
    return jsonb_build_object('status','limited');
  end if;
  select k.id,p.id participant_id,p.name into matched from public.access_keys k join public.participants p on p.id=k.participant_id
    where k.key_hash=p_key_hash and k.status='active' and p.active;
  if not found then
    insert into public.login_attempts(ip_hash) values(p_ip_hash);
    return jsonb_build_object('status','invalid');
  end if;
  update public.access_keys set last_used_at=now() where id=matched.id;
  return jsonb_build_object('status','ok','keyId',matched.id,'participantId',matched.participant_id,'name',matched.name);
end;
$$;
revoke all on function public.login_by_key(text,text) from public,anon,authenticated;
grant execute on function public.login_by_key(text,text) to service_role;
commit;
