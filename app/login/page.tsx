'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowLeft, MessageCircle } from 'lucide-react';

function LoginPage() {
  const params = useSearchParams();
  const error = params.get('error');
  const denied = error === 'denied' || error === 'membership';
  const destination = params.get('next') === '/results' ? '/results' : '/vote';
  const discordId = params.get('discordId');
  return <main className="auth-wrap"><div className="shell" style={{ display: 'flex', justifyContent: 'center' }}><div className="surface auth-card">
    <Link className="header-link" href="/"><ArrowLeft size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />На главную</Link>
    <div style={{ marginTop: 32, color: 'var(--amber)' }}><MessageCircle size={25} aria-hidden="true" /></div>
    <h1 className="display">Вход через Discord</h1>
    {denied ? <><p role="alert">У вас пока нет доступа к голосованию. Обратитесь к организатору премии.</p>{discordId && /^\d{17,20}$/.test(discordId) && <p className="muted">Discord ID: <span className="mono">{discordId}</span> <button className="btn btn-quiet" type="button" onClick={() => void navigator.clipboard.writeText(discordId)}>Копировать</button></p>}</> : <p>Подключите Discord аккаунт, чтобы открыть бюллетень или результаты.</p>}
    {error && !denied && <p role="alert">{error === "cancelled" ? "Вход отменён." : error === "rate" ? "Слишком много попыток. Попробуйте позже." : "Не удалось войти через Discord. Попробуйте ещё раз."}</p>}
    <a className="btn btn-primary" href={`/api/auth/discord?next=${destination}`} style={{ marginTop: 18 }}>Продолжить через Discord</a>
    <p className="auth-footer">Доступ выдается участникам премии.</p>
  </div></div></main>;
}
export default function Page() { return <Suspense><LoginPage/></Suspense>; }
