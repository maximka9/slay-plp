-- Run with psql -X -qAt -f scripts/export-legacy.sql against a read-only legacy connection.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object(
 'participants',(SELECT coalesce(json_agg(to_jsonb(p)),'[]') FROM public.participants p),
 'nominations',(SELECT coalesce(json_agg(to_jsonb(n)),'[]') FROM public.nominations n),
 'candidates',(SELECT coalesce(json_agg(to_jsonb(c)),'[]') FROM public.nomination_candidates c),
 'clips',(SELECT coalesce(json_agg(to_jsonb(c)),'[]') FROM public.clips c),
 'ballots',(SELECT coalesce(json_agg(json_build_object('id',id,'participant_id',participant_id,'submitted_at',submitted_at)),'[]') FROM public.ballots),
 'votes',(SELECT coalesce(json_agg(to_jsonb(v)),'[]') FROM public.votes v),
 'settings',(SELECT to_jsonb(s) FROM public.settings s WHERE id),
 'published',(SELECT results FROM public.published_election WHERE id)
);
COMMIT;
