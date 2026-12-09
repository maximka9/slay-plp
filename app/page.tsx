'use client';
import Link from 'next/link';
import { ArrowRight, Beer, CalendarDays, LockKeyhole, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';

type PublicState = { nominationCount?: number; nominationsCount?: number; status?: string; votingStatus?: string; endsAt?: string | null; closesAt?: string | null; resultsPublished?: boolean; resultsOpen?: boolean };

function displayDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(date);
}

export default function HomePage() {
  const [state, setState] = useState<PublicState | null>(null);
  useEffect(() => { fetch('/api/public/state').then((r) => r.ok ? r.json() : null).then((value) => setState(value)).catch(() => undefined); }, []);
  const count = state?.nominationCount ?? state?.nominationsCount;
  const status = (state?.status ?? state?.votingStatus ?? '').toLowerCase();
  const closed = status.includes('closed') || status.includes('заверш') || status.includes('закрыт');
  const date = displayDate(state?.endsAt ?? state?.closesAt);
  return <main>
    <section className="hero"><div className="shell hero-content">
      <div className="hero-kicker">Party of beer lovers</div>
      <h1 className="display">SLAY PLP<span>AWARDS 2026</span></h1>
      <p className="hero-slogan">ONE COMMUNITY. ONE YEAR. ONE BEER.</p>
      <div className="hero-actions"><Link className="btn btn-primary" href="/login">Поднять бокал и голосовать <ArrowRight size={16} aria-hidden="true" /></Link><Link className="btn btn-ghost" href="/results">Смотреть результаты <Trophy size={15} aria-hidden="true" /></Link></div>
      <p className="hero-note">Закрытая ежегодная премия Партии Любителей Пива. Выберите тех, кто сделал этот год особенным.</p>
      <div className="event-stats" aria-label="Статистика премии">
        <div className="event-stat"><strong>{count ?? '—'}</strong><span>номинаций</span></div>
        <div className="event-stat"><strong>{closed ? 'Завершено' : status ? 'Открыто' : '—'}</strong><span>голосование</span></div>
        <div className="event-stat"><strong>{date ?? '2026'}</strong><span>{date ? 'до закрытия' : 'год премии'}</span></div>
      </div>
    </div></section>
    <section className="shell" style={{ paddingBottom: 80 }}><div className="gold-line" /><div style={{ display: 'flex', justifyContent: 'center', gap: 24, flexWrap: 'wrap', paddingTop: 22, color: 'var(--muted)', fontSize: 11 }}><span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}><Beer size={14} color="var(--amber)" /> Своя номинация — свой выбор</span><span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}><LockKeyhole size={14} color="var(--amber)" /> Доступ по персональному ключу</span><span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}><CalendarDays size={14} color="var(--amber)" /> Итоги после закрытия</span></div></section>
  </main>;
}
