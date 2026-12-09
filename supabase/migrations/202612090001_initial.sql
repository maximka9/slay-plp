create extension if not exists pgcrypto;

create type public.voting_status as enum ('preparation', 'open', 'closed', 'published');
create type public.key_status as enum ('active', 'revoked');
create type public.clip_source as enum ('upload', 'external');

create table public.settings (
  id boolean primary key default true check (id),
  voting_status public.voting_status not null default 'preparation',
  voting_ends_at timestamptz,
  results_published_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (true);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  avatar_path text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.access_keys (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  key_hash text not null unique,
  display_hint text not null,
  status public.key_status not null default 'active',
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index access_keys_one_active_per_participant
  on public.access_keys(participant_id) where status = 'active';

create table public.login_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  attempted_at timestamptz not null default now()
);
create index login_attempts_ip_time_idx on public.login_attempts(ip_hash, attempted_at desc);

create table public.nominations (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 100),
  description text not null default '',
  icon text not null default 'trophy',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index nominations_sort_order_idx on public.nominations(sort_order);

create table public.nomination_candidates (
  nomination_id uuid not null references public.nominations(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (nomination_id, participant_id)
);

create table public.clips (
  id uuid primary key default gen_random_uuid(),
  nomination_id uuid not null references public.nominations(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 120),
  description text not null default '',
  source_type public.clip_source not null,
  storage_path text,
  external_url text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check (
    (source_type = 'upload' and storage_path is not null and external_url is null) or
    (source_type = 'external' and external_url is not null and storage_path is null)
  )
);
create index clips_nomination_order_idx on public.clips(nomination_id, sort_order);

create table public.ballots (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique references public.participants(id) on delete restrict,
  access_key_id uuid not null references public.access_keys(id) on delete restrict,
  submitted_at timestamptz not null default now()
);

create table public.votes (
  id uuid primary key default gen_random_uuid(),
  ballot_id uuid not null references public.ballots(id) on delete cascade,
  nomination_id uuid not null references public.nominations(id) on delete restrict,
  candidate_id uuid not null references public.participants(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (ballot_id, nomination_id),
  foreign key (nomination_id, candidate_id)
    references public.nomination_candidates(nomination_id, participant_id) on delete restrict
);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger participants_touch before update on public.participants
for each row execute function public.touch_updated_at();
create trigger nominations_touch before update on public.nominations
for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings
for each row execute function public.touch_updated_at();

create or replace function public.submit_ballot(
  p_participant_id uuid,
  p_access_key_id uuid,
  p_votes jsonb
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_ballot_id uuid;
  v_vote jsonb;
  v_nomination_id uuid;
  v_candidate_id uuid;
begin
  perform pg_advisory_xact_lock(2026, 1);
  if not exists (
    select 1 from public.settings
    where id = true and voting_status = 'open'
      and (voting_ends_at is null or voting_ends_at > now())
  ) then
    raise exception 'VOTING_NOT_OPEN';
  end if;

  if not exists (
    select 1 from public.access_keys k join public.participants p on p.id = k.participant_id
    where k.id = p_access_key_id and k.participant_id = p_participant_id
      and k.status = 'active' and p.active
  ) then raise exception 'ACCESS_DENIED'; end if;

  if jsonb_typeof(p_votes) <> 'array' then raise exception 'INVALID_BALLOT'; end if;

  insert into public.ballots(participant_id, access_key_id)
  values (p_participant_id, p_access_key_id)
  returning id into v_ballot_id;

  for v_vote in select value from jsonb_array_elements(p_votes)
  loop
    v_nomination_id := (v_vote->>'nominationId')::uuid;
    v_candidate_id := (v_vote->>'candidateId')::uuid;
    if v_candidate_id = p_participant_id then raise exception 'SELF_VOTE_FORBIDDEN'; end if;
    if not exists (
      select 1 from public.nominations n
      join public.nomination_candidates nc on nc.nomination_id = n.id
      where n.id = v_nomination_id and nc.participant_id = v_candidate_id and n.active
    ) then raise exception 'INVALID_CANDIDATE'; end if;
    insert into public.votes(ballot_id, nomination_id, candidate_id)
    values (v_ballot_id, v_nomination_id, v_candidate_id);
  end loop;

  update public.access_keys set last_used_at = now() where id = p_access_key_id;
  return v_ballot_id;
exception
  when unique_violation then
    raise exception 'ALREADY_VOTED';
end;
$$;

revoke all on function public.submit_ballot(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_ballot(uuid, uuid, jsonb) to service_role;

create or replace function public.replace_nomination_candidates(p_nomination_id uuid, p_participant_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.nominations where id = p_nomination_id) then raise exception 'NOT_FOUND'; end if;
  if exists (
    select 1 from unnest(p_participant_ids) as u(participant_id)
    left join public.participants p on p.id = u.participant_id
    where p.id is null or not p.active
  ) then raise exception 'INVALID_PARTICIPANT'; end if;
  if exists (
    select 1 from public.votes v
    where v.nomination_id = p_nomination_id
      and not (v.candidate_id = any(p_participant_ids))
  ) then raise exception 'CANDIDATE_HAS_VOTES'; end if;
  delete from public.nomination_candidates where nomination_id = p_nomination_id;
  insert into public.nomination_candidates(nomination_id, participant_id)
  select p_nomination_id, participant_id
  from (select distinct unnest(p_participant_ids) as participant_id) x;
end;
$$;
revoke all on function public.replace_nomination_candidates(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.replace_nomination_candidates(uuid, uuid[]) to service_role;

create or replace function public.consume_login_attempt(p_ip_hash text, p_limit integer default 10)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_ip_hash));
  delete from public.login_attempts where attempted_at < now() - interval '1 day';
  select count(*) into v_count from public.login_attempts
  where ip_hash = p_ip_hash and attempted_at >= now() - interval '15 minutes';
  if v_count >= p_limit then return false; end if;
  insert into public.login_attempts(ip_hash) values (p_ip_hash);
  return true;
end;
$$;
revoke all on function public.consume_login_attempt(text, integer) from public, anon, authenticated;
grant execute on function public.consume_login_attempt(text, integer) to service_role;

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
      update public.settings set voting_status = v_next, voting_ends_at = p_ends_at, results_published_at = null where id = true;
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
revoke all on function public.admin_change_voting(text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_change_voting(text, timestamptz) to service_role;

alter table public.settings enable row level security;
alter table public.participants enable row level security;
alter table public.admins enable row level security;
alter table public.access_keys enable row level security;
alter table public.login_attempts enable row level security;
alter table public.nominations enable row level security;
alter table public.nomination_candidates enable row level security;
alter table public.clips enable row level security;
alter table public.ballots enable row level security;
alter table public.votes enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 5242880, array['image/jpeg','image/png','image/webp']),
       ('clips', 'clips', false, 209715200, array['video/mp4','video/webm'])
on conflict (id) do nothing;

insert into public.nominations(title, description, icon, sort_order) values
('SLAY KING', 'Главный красавчик и король компании.', 'crown', 10),
('SLAU QUEEN', 'Главная красотка и королева компании.', 'sparkles', 20),
('ЗАВОЗ ГОДА', 'Самый смешной клип года.', 'clapperboard', 30),
('ХАРИЗМА ГОДА', 'Самый харизматичный участник.', 'flame', 40),
('ЗАВОЗЯТОР ГОДА', 'Человек, который умеет превратить обычный вечер в событие.', 'beer', 50),
('ГЕЙМЕР ГОДА', 'Лучший игрок компании.', 'gamepad-2', 60),
('ЛОУСКИЛЛ ГОДА', 'Главный мастер игровых неудач.', 'skull', 70),
('ПЕРЕОБУВ ГОДА', 'Человек, который чаще всего менял своё мнение или позицию.', 'repeat-2', 80);

comment on table public.admins is 'Create the first Supabase Auth user, then insert its auth.users id here.';
