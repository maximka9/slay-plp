'use client';
/* Signed private images should not pass through a shared optimization cache. */
/* eslint-disable @next/next/no-img-element, @next/next/no-location-assign-relative-destination */
import Link from 'next/link';
import { ArrowLeft, Beer, LockKeyhole, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';

type ResultCandidate = { id: string; name: string; avatarUrl?: string | null; votes?: number; voteCount?: number; percentage?: number; percent?: number };
type Result = { id: string; title: string; winner?: ResultCandidate | null; winners?: ResultCandidate[]; tie?: boolean; totalVotes?: number; candidates?: ResultCandidate[]; winnerId?: string | null };
function initials(name: string) { return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(); }
function normalize(value: unknown): Result[] {
  if (Array.isArray(value)) return value as Result[];
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  return (record.results ?? record.nominations ?? []) as Result[];
}
function winnerFor(item: Result): { winner: ResultCandidate | null; tie: boolean; total: number } {
  if (item.winner) return { winner: item.winner, tie: false, total: (item.candidates ?? []).reduce((sum, candidate) => sum + (candidate.votes ?? candidate.voteCount ?? 0), 0) };
  if (item.winners) return { winner: item.winners.length === 1 ? item.winners[0] : null, tie: item.tie ?? item.winners.length > 1, total: item.totalVotes ?? (item.candidates ?? []).reduce((sum, candidate) => sum + (candidate.votes ?? candidate.voteCount ?? 0), 0) };
  const candidates = item.candidates ?? [];
  if (!candidates.length) return { winner: null, tie: false, total: 0 };
  const sorted = [...candidates].sort((a, b) => (b.votes ?? b.voteCount ?? 0) - (a.votes ?? a.voteCount ?? 0));
  const top = sorted[0].votes ?? sorted[0].voteCount ?? 0;
  const tie = sorted.filter((candidate) => (candidate.votes ?? candidate.voteCount ?? 0) === top).length > 1;
  return { winner: tie ? null : sorted[0], tie, total: candidates.reduce((sum, candidate) => sum + (candidate.votes ?? candidate.voteCount ?? 0), 0) };
}
export default function ResultsPage() {
  const [results, setResults] = useState<Result[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { fetch('/api/results', { credentials: 'include' }).then(async (response) => { if (response.status === 401) { window.location.assign('/login?next=/results'); return null; } if (response.status === 403) { setLocked(true); return null; } const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Результаты временно недоступны.'); return normalize(payload); }).then((payload) => { if (payload) setResults(payload); }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Результаты временно недоступны.')); }, []);
  if (locked) return <main className="page-pad"><div className="shell"><div className="surface results-locked"><LockKeyhole className="lock" size={34} aria-hidden="true" /><h1 className="display">Занавес ещё закрыт</h1><p>Результаты станут доступны после официального завершения голосования. А пока — держим бокал за всех номинантов.</p><Link className="btn btn-ghost" href="/"><ArrowLeft size={14} /> На главную</Link></div></div></main>;
  if (error) return <main className="page-pad"><div className="shell"><div className="surface results-locked"><p className="error" role="alert">{error}</p><Link className="btn btn-ghost" href="/"><ArrowLeft size={14} /> На главную</Link></div></div></main>;
  if (!results) return <main className="page-pad"><div className="loading">Готовим церемонию</div></main>;
  return <main className="ceremony"><div className="confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} />)}</div><section className="results-hero shell"><div className="eyebrow">SLAY PLP / ceremony</div><h1 className="display">И вот они —<br />победители</h1><p>Спасибо каждому, кто сделал этот год частью общей истории. Поднимем бокалы за нашу команду.</p></section><section className="shell results-grid" aria-label="Результаты по номинациям">{results.map((item, index) => { const { winner, tie, total } = winnerFor(item); const resolvedWinner = winner ?? (item.winnerId ? item.candidates?.find((candidate) => candidate.id === item.winnerId) ?? null : null); const percentage = resolvedWinner ? Math.round(resolvedWinner.percentage ?? resolvedWinner.percent ?? ((resolvedWinner.votes ?? resolvedWinner.voteCount ?? 0) / Math.max(1, total)) * 100) : null; return <article className="surface award-card" key={item.id} style={{ animationDelay: `${index * 180}ms` }}><div className="award-number">AWARD · {String(index + 1).padStart(2, '0')}</div><h2 className="award-title">{item.title}</h2>{tie ? <div className="winner-row"><div className="avatar avatar-fallback" aria-hidden="true">—</div><div><div className="winner-name">Ничья</div><span className="winner-meta">победитель не определён</span></div></div> : resolvedWinner ? <div className="winner-row">{resolvedWinner.avatarUrl ? <img className="avatar" src={resolvedWinner.avatarUrl} alt="" /> : <div className="avatar avatar-fallback" aria-hidden="true">{initials(resolvedWinner.name)}</div>}<div><div className="winner-name">{resolvedWinner.name}</div><span className="winner-meta">победитель номинации</span></div></div> : <div className="winner-row"><div className="avatar avatar-fallback" aria-hidden="true">?</div><div><div className="winner-name">Результат не определён</div><span className="winner-meta">нет действительных голосов</span></div></div>}{resolvedWinner && <div className="award-score"><span><strong>{resolvedWinner.votes ?? resolvedWinner.voteCount ?? '—'}</strong> голосов</span><span><strong>{percentage ?? '—'}%</strong> результата</span></div>}<div className="result-breakdown">{item.candidates?.map(candidate => <div key={candidate.id}><span>{candidate.name}</span><b>{candidate.votes ?? candidate.voteCount ?? 0} · {candidate.percentage ?? candidate.percent ?? 0}%</b></div>)}</div></article>; })}</section><footer className="shell" style={{ paddingBottom: 60, textAlign: 'center', color: 'var(--muted)', fontSize: 11 }}><Sparkles size={15} color="var(--amber)" style={{ verticalAlign: 'middle', marginRight: 7 }} /> ONE COMMUNITY. ONE YEAR. ONE BEER. <Beer size={15} color="var(--amber)" style={{ verticalAlign: 'middle', marginLeft: 7 }} /></footer></main>;
}
