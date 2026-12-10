'use client';
/* Signed private images should not pass through a shared optimization cache. */
/* eslint-disable @next/next/no-img-element, @next/next/no-location-assign-relative-destination */
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Beer, Check, Clapperboard, Crown, Flame, Gamepad2, LogOut, Repeat2, Send, SkipForward, Skull, Sparkles, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ClipPlayer, type Clip } from '@/components/public/clip-player';
import { Progress } from '@/components/ui/progress';

type Candidate = { id: string; name: string; avatarUrl?: string | null };
type Nomination = { id: string; title: string; description?: string | null; icon?: string | null; candidates: Candidate[]; clips?: Clip[] };
type Ballot = { participant?: { id?: string; avatarUrl?: string | null; name?: string; displayName?: string } | null; hasVoted?: boolean; votingStatus?: string; nominations: Nomination[] };

const icons = { crown: Crown, sparkles: Sparkles, clapperboard: Clapperboard, flame: Flame, beer: Beer, "gamepad-2": Gamepad2, skull: Skull, "repeat-2": Repeat2, trophy: Trophy };
const DRAFT = "plp-ballot-draft";
function clearDraft() { try { localStorage.removeItem(DRAFT); } catch { /* Storage is optional. */ } }

function initials(name: string) { return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(); }

export default function VotePage() {
  const [ballot, setBallot] = useState<Ballot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(0);
  const [review, setReview] = useState(false);
  const [visited, setVisited] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selections, setSelections] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch('/api/ballot', { credentials: 'include' }).then(async (response) => {
      if (response.status === 401) { clearDraft(); window.location.assign('/login'); return null; }
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Не удалось загрузить бюллетень.');
      return payload as unknown as Ballot;
    }).then((payload) => {
      if (!payload) return;
      try {
        const draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null');
        if (payload.hasVoted || (draft && draft.participant !== payload.participant?.id)) clearDraft();
        else if (draft && payload.votingStatus === 'open') {
          setSelections(Object.fromEntries(payload.nominations.flatMap(n => n.candidates.some(c => c.id === draft.selections?.[n.id]) ? [[n.id, draft.selections[n.id]]] : [])));
          setVisited(payload.nominations.filter(n => Array.isArray(draft.visited) && draft.visited.includes(n.id)).map(n => n.id));
          const index = payload.nominations.findIndex(n => n.id === draft.nomination);
          if (index >= 0) setCurrent(index);
        }
      } catch { clearDraft(); }
      setBallot(payload);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Не удалось загрузить бюллетень.')).finally(() => setLoading(false));
  }, []);

  const nominations = useMemo(() => ballot?.nominations ?? [], [ballot?.nominations]);
  const nomination = nominations[current];
  const Icon = icons[nomination?.icon as keyof typeof icons] ?? Trophy;
  const reviewed = new Set([...visited, ...(nomination ? [nomination.id] : [])]);
  useEffect(() => {
    if (!ballot?.participant?.id || ballot.hasVoted || submitted || ballot.votingStatus !== 'open') return;
    try {
      localStorage.setItem(DRAFT, JSON.stringify({ participant: ballot.participant.id, nomination: nomination?.id, selections, visited }));
    } catch { /* Storage is optional. */ }
  }, [ballot, nomination?.id, selections, submitted, visited]);
  const participantName = ballot?.participant?.displayName ?? ballot?.participant?.name ?? 'участник';
  const selectedSummary = useMemo(() => nominations.map((item) => ({ nomination: item, candidate: item.candidates.find((candidate) => candidate.id === selections[item.id]) })), [nominations, selections]);

  function choose(candidateId: string) { if (nomination) setSelections((previous) => ({ ...previous, [nomination.id]: candidateId })); }
  function markVisited() { if (nomination) setVisited(previous => previous.includes(nomination.id) ? previous : [...previous, nomination.id]); }
  function skip() { markVisited(); if (nomination) { setSelections((previous) => { const updated = { ...previous }; delete updated[nomination.id]; return updated; }); if (current < nominations.length - 1) setCurrent((value) => value + 1); else setReview(true); } }
  function next() { markVisited(); if (current < nominations.length - 1) setCurrent((value) => value + 1); else setReview(true); }
  function back() { markVisited(); if (review) { setReview(false); setCurrent(Math.max(0, nominations.length - 1)); } else setCurrent((value) => Math.max(0, value - 1)); }
  async function submit() {
    setSubmitting(true); setError('');
    try {
      const votes = Object.entries(selections).map(([nominationId, candidateId]) => ({ nominationId, candidateId }));
      const response = await fetch('/api/ballot/submit', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ votes }) });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Голос не принят. Проверьте ответы и попробуйте ещё раз.');
      clearDraft();
      setSubmitted(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось отправить голос.'); }
    finally { setSubmitting(false); }
  }
  async function logout() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      if (!response.ok) throw new Error();
      clearDraft(); window.location.assign('/');
    } catch { setError('Не удалось выйти. Попробуйте ещё раз.'); }
  }

  if (loading) return <main className="page-pad"><div className="loading">Загружаем бюллетень</div></main>;
  if (error && !ballot) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><div className="voted-mark">!</div><h1 className="display">Не удалось открыть бюллетень</h1><p role="alert">{error}</p><Link className="btn btn-ghost" href="/login">Вернуться ко входу</Link></div></div></main>;
  if (ballot?.hasVoted || submitted) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><div className="voted-mark"><Check size={30} /></div><h1 className="display">Ваш голос принят</h1><p>Спасибо, {participantName}. Результаты появятся после завершения голосования.</p><div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}><Link className="btn btn-ghost" href="/results">Результаты</Link><button className="btn btn-quiet" type="button" onClick={logout}><LogOut size={14} /> Выйти</button></div></div></div></main>;
  if (ballot?.votingStatus !== 'open') return <main className="page-pad"><div className="shell"><div className="surface voted-card"><h1 className="display">Голосование закрыто</h1><p>Бюллетени сейчас не принимаются. Результаты появятся после официальной публикации.</p><div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}><Link className="btn btn-ghost" href="/results">Результаты</Link><button className="btn btn-quiet" type="button" onClick={logout}><LogOut size={14} /> Выйти</button></div></div></div></main>;
  if (!nominations.length) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><h1 className="display">Бюллетень пуст</h1><p>Сейчас нет доступных номинаций для голосования.</p></div></div></main>;

  return <main className="page-pad"><div className="shell">
    <div className="vote-header"><div><div className="eyebrow">SLAY PLP / ballot</div><h1 className="display">Ваш голос, {participantName}</h1></div><div className="participant-chip">{ballot?.participant?.avatarUrl && <img className="avatar" style={{width:28,height:28,margin:0}} src={ballot.participant.avatarUrl} alt="" />}<span className="status-dot" /> приватная сессия <button type="button" onClick={logout} className="btn btn-quiet" aria-label="Выйти" style={{ minHeight: 20, padding: 0, marginLeft: 4 }}><LogOut size={13} /></button></div></div>
    <div className="stepper" aria-label="Этап голосования"><div className={`step ${!review ? 'active' : 'done'}`}><span className="step-number">1</span><span>Выбор</span></div><div className="step-connector" /><div className={`step ${review ? 'active' : ''}`}><span className="step-number">2</span><span>Проверка</span></div><div className="step-connector" /><div className="step"><span className="step-number">3</span><span>Готово</span></div></div>
    {!review && nomination && <div className="nomination-layout"><section className="surface nomination-card" aria-labelledby="nomination-title">
      <div className="nomination-top"><div className="nomination-icon" aria-hidden="true"><Icon size={25} /></div><div><div className="eyebrow">Номинация {current + 1} из {nominations.length}</div><h2 id="nomination-title" className="display">{nomination.title}</h2>{nomination.description && <p>{nomination.description}</p>}</div></div>
      {!nomination.candidates.length && <p className="muted">В этой номинации нет доступных кандидатов. Её можно пропустить.</p>}
      <div className="choices" role="radiogroup" aria-label={`Кандидаты в номинации ${nomination.title}`}>{nomination.candidates.map((candidate) => { const selected = selections[nomination.id] === candidate.id; return <button key={candidate.id} className={`choice ${selected ? 'selected' : ''}`} type="button" role="radio" aria-checked={selected} onClick={() => choose(candidate.id)}><span className="choice-check" aria-hidden="true">{selected ? <Check size={12} /> : ''}</span>{candidate.avatarUrl ? <img className="avatar" src={candidate.avatarUrl} alt="" /> : <span className="avatar avatar-fallback" aria-hidden="true">{initials(candidate.name)}</span>}<span className="choice-name">{candidate.name}</span></button>; })}</div>
      {nomination.clips?.length ? <section className="clip-section"><h3>Легендарные моменты</h3><div className="clip-row">{nomination.clips.map((clip) => <ClipPlayer key={clip.id} clip={clip} />)}</div></section> : null}
      {error && <p className="error" role="alert" style={{ marginBottom: 0 }}>{error}</p>}
      <div className="vote-footer"><button className="btn btn-quiet" type="button" onClick={skip}><SkipForward size={14} /> Пропустить</button><div style={{ display: 'flex', gap: 8 }}><button className="btn btn-ghost" type="button" onClick={back} disabled={current === 0}><ArrowLeft size={14} /> Назад</button><button className="btn btn-primary" type="button" onClick={next}>{current === nominations.length - 1 ? 'Проверить голос' : 'Следующая'} <ArrowRight size={14} /></button></div></div>
    </section><aside className="surface side-card"><Progress value={(reviewed.size / nominations.length) * 100} label="Просмотрено" /><div className="answered-list" aria-label="Список номинаций">{nominations.map((item, index) => <div key={item.id} className={`answered-item ${index === current ? 'is-current' : ''} ${selections[item.id] ? 'is-done' : ''}`}><i /> <span>{index + 1}. {item.title} · {selections[item.id] ? "Заполнена" : visited.includes(item.id) ? "Пропущена" : index === current ? "Текущая" : "Не просмотрена"}</span></div>)}</div></aside></div>}
    {review && <section className="surface nomination-card" aria-labelledby="review-title"><div className="nomination-top"><div className="nomination-icon"><Send size={23} /></div><div><div className="eyebrow">Финальный шаг</div><h2 id="review-title" className="display">Проверьте голос</h2><p>Можно вернуться и изменить любой ответ. Номинации без выбора останутся без голоса.</p></div></div><div className="review-grid">{selectedSummary.map(({ nomination: item, candidate }) => <div className="review-item" key={item.id}><div><strong>{item.title}</strong><span>{candidate?.name ?? (visited.includes(item.id) ? 'Пропущено' : 'Не просмотрено')}</span></div><button className="review-edit" type="button" onClick={() => { setCurrent(nominations.findIndex((entry) => entry.id === item.id)); setReview(false); }}>Изменить</button></div>)}</div>{error && <p className="error" role="alert">{error}</p>}<div className="vote-footer"><button className="btn btn-ghost" type="button" onClick={back}><ArrowLeft size={14} /> Вернуться</button><button className="btn btn-primary" type="button" onClick={submit} disabled={submitting}>{submitting ? 'Отправляем…' : <>Подтвердить голос <Check size={15} /></>}</button></div></section>}
  </div></main>;
}
