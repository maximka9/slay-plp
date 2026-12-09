'use client';
/* Signed private images should not pass through a shared optimization cache. */
/* eslint-disable @next/next/no-img-element, @next/next/no-location-assign-relative-destination */
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, LogOut, Send, SkipForward } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ClipPlayer, type Clip } from '@/components/public/clip-player';
import { Progress } from '@/components/ui/progress';

type Candidate = { id: string; name: string; avatarUrl?: string | null };
type Nomination = { id: string; title: string; description?: string | null; icon?: string | null; candidates: Candidate[]; clips?: Clip[] };
type Ballot = { participant?: { id?: string; name?: string; displayName?: string } | null; hasVoted?: boolean; votingStatus?: string; nominations: Nomination[] };

function initials(name: string) { return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(); }

export default function VotePage() {
  const [ballot, setBallot] = useState<Ballot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(0);
  const [review, setReview] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selections, setSelections] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch('/api/ballot', { credentials: 'include' }).then(async (response) => {
      if (response.status === 401) { window.location.assign('/login'); return null; }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Не удалось загрузить бюллетень.');
      return payload as Ballot;
    }).then((payload) => { if (payload) setBallot(payload); }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Не удалось загрузить бюллетень.')).finally(() => setLoading(false));
  }, []);

  const nominations = useMemo(() => ballot?.nominations ?? [], [ballot?.nominations]);
  const nomination = nominations[current];
  const answered = Object.keys(selections).length;
  const participantName = ballot?.participant?.displayName ?? ballot?.participant?.name ?? 'участник';
  const selectedSummary = useMemo(() => nominations.map((item) => ({ nomination: item, candidate: item.candidates.find((candidate) => candidate.id === selections[item.id]) })), [nominations, selections]);

  function choose(candidateId: string) { if (nomination) setSelections((previous) => ({ ...previous, [nomination.id]: candidateId })); }
  function skip() { if (nomination) { setSelections((previous) => { const updated = { ...previous }; delete updated[nomination.id]; return updated; }); if (current < nominations.length - 1) setCurrent((value) => value + 1); else setReview(true); } }
  function next() { if (current < nominations.length - 1) setCurrent((value) => value + 1); else setReview(true); }
  function back() { if (review) { setReview(false); setCurrent(Math.max(0, nominations.length - 1)); } else setCurrent((value) => Math.max(0, value - 1)); }
  async function submit() {
    setSubmitting(true); setError('');
    try {
      const votes = Object.entries(selections).map(([nominationId, candidateId]) => ({ nominationId, candidateId }));
      const response = await fetch('/api/ballot/submit', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ votes }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Голос не принят. Проверьте ответы и попробуйте ещё раз.');
      setSubmitted(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось отправить голос.'); }
    finally { setSubmitting(false); }
  }
  async function logout() { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined); window.location.assign('/'); }

  if (loading) return <main className="page-pad"><div className="loading">Загружаем бюллетень</div></main>;
  if (error && !ballot) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><div className="voted-mark">!</div><h1 className="display">Не удалось открыть бюллетень</h1><p role="alert">{error}</p><Link className="btn btn-ghost" href="/login">Вернуться ко входу</Link></div></div></main>;
  if (ballot?.hasVoted || submitted) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><div className="voted-mark"><Check size={30} /></div><h1 className="display">Ваш голос принят</h1><p>Спасибо, {participantName}. Результаты появятся после завершения голосования.</p><div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}><Link className="btn btn-ghost" href="/results">Результаты</Link><button className="btn btn-quiet" type="button" onClick={logout}><LogOut size={14} /> Выйти</button></div></div></div></main>;
  if (ballot?.votingStatus !== 'open') return <main className="page-pad"><div className="shell"><div className="surface voted-card"><h1 className="display">Голосование закрыто</h1><p>Бюллетени сейчас не принимаются. Результаты появятся после официальной публикации.</p><div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}><Link className="btn btn-ghost" href="/results">Результаты</Link><button className="btn btn-quiet" type="button" onClick={logout}><LogOut size={14} /> Выйти</button></div></div></div></main>;
  if (!nominations.length) return <main className="page-pad"><div className="shell"><div className="surface voted-card"><h1 className="display">Бюллетень пуст</h1><p>Сейчас нет доступных номинаций для голосования.</p></div></div></main>;

  return <main className="page-pad"><div className="shell">
    <div className="vote-header"><div><div className="eyebrow">SLAY PLP / ballot</div><h1 className="display">Ваш голос, {participantName}</h1></div><div className="participant-chip"><span className="status-dot" /> приватная сессия <button type="button" onClick={logout} className="btn btn-quiet" aria-label="Выйти" style={{ minHeight: 20, padding: 0, marginLeft: 4 }}><LogOut size={13} /></button></div></div>
    <div className="stepper" aria-label="Этап голосования"><div className={`step ${!review ? 'active' : 'done'}`}><span className="step-number">1</span><span>Выбор</span></div><div className="step-connector" /><div className={`step ${review ? 'active' : ''}`}><span className="step-number">2</span><span>Проверка</span></div><div className="step-connector" /><div className="step"><span className="step-number">3</span><span>Готово</span></div></div>
    {!review && nomination && <div className="nomination-layout"><section className="surface nomination-card" aria-labelledby="nomination-title">
      <div className="nomination-top"><div className="nomination-icon" aria-hidden="true">{nomination.icon || '✦'}</div><div><div className="eyebrow">Номинация {current + 1} из {nominations.length}</div><h2 id="nomination-title" className="display">{nomination.title}</h2>{nomination.description && <p>{nomination.description}</p>}</div></div>
      <div className="choices" role="radiogroup" aria-label={`Кандидаты в номинации ${nomination.title}`}>{nomination.candidates.map((candidate) => { const selected = selections[nomination.id] === candidate.id; return <button key={candidate.id} className={`choice ${selected ? 'selected' : ''}`} type="button" role="radio" aria-checked={selected} onClick={() => choose(candidate.id)}><span className="choice-check" aria-hidden="true">{selected ? <Check size={12} /> : ''}</span>{candidate.avatarUrl ? <img className="avatar" src={candidate.avatarUrl} alt="" /> : <span className="avatar avatar-fallback" aria-hidden="true">{initials(candidate.name)}</span>}<span className="choice-name">{candidate.name}</span></button>; })}</div>
      {nomination.clips?.length ? <div className="clip-row" aria-label="Клипы номинации">{nomination.clips.map((clip) => <ClipPlayer key={clip.id} clip={clip} />)}</div> : null}
      {error && <p className="error" role="alert" style={{ marginBottom: 0 }}>{error}</p>}
      <div className="vote-footer"><button className="btn btn-quiet" type="button" onClick={skip}><SkipForward size={14} /> Пропустить</button><div style={{ display: 'flex', gap: 8 }}><button className="btn btn-ghost" type="button" onClick={() => setCurrent((value) => Math.max(0, value - 1))} disabled={current === 0}><ArrowLeft size={14} /> Назад</button><button className="btn btn-primary" type="button" onClick={next}>{current === nominations.length - 1 ? 'Проверить голос' : 'Следующая'} <ArrowRight size={14} /></button></div></div>
    </section><aside className="surface side-card"><Progress value={(answered / nominations.length) * 100} label="Заполнено" /><div className="answered-list" aria-label="Список номинаций">{nominations.map((item, index) => <div key={item.id} className={`answered-item ${index === current ? 'is-current' : ''} ${selections[item.id] ? 'is-done' : ''}`}><i /> <span>{index + 1}. {item.title}</span></div>)}</div></aside></div>}
    {review && <section className="surface nomination-card" aria-labelledby="review-title"><div className="nomination-top"><div className="nomination-icon"><Send size={23} /></div><div><div className="eyebrow">Финальный шаг</div><h2 id="review-title" className="display">Проверьте голос</h2><p>Можно вернуться и изменить любой ответ. Пропущенные номинации останутся без голоса.</p></div></div><div className="review-grid">{selectedSummary.map(({ nomination: item, candidate }) => <div className="review-item" key={item.id}><div><strong>{item.title}</strong><span>{candidate?.name ?? 'Пропущено'}</span></div><button className="review-edit" type="button" onClick={() => { setCurrent(nominations.findIndex((entry) => entry.id === item.id)); setReview(false); }}>Изменить</button></div>)}</div>{error && <p className="error" role="alert">{error}</p>}<div className="vote-footer"><button className="btn btn-ghost" type="button" onClick={back}><ArrowLeft size={14} /> Вернуться</button><button className="btn btn-primary" type="button" onClick={submit} disabled={submitting}>{submitting ? 'Отправляем…' : <>Подтвердить голос <Check size={15} /></>}</button></div></section>}
  </div></main>;
}
