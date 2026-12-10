-- Disposable local-only fixtures. Never use these records in production.
insert into public.participants (id, name) values
  ('00000000-0000-4000-8000-000000000001', 'Local Test Participant'),
  ('00000000-0000-4000-8000-000000000002', 'Local Test Candidate')
on conflict (id) do nothing;

insert into public.nominations (id, title, description, icon, sort_order) values
  ('00000000-0000-4000-8000-000000000010', 'Local Test Award', 'Disposable local fixture', 'trophy', 1)
on conflict (id) do nothing;

insert into public.nomination_candidates (nomination_id, participant_id) values
  ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000002')
on conflict do nothing;
