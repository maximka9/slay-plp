'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, KeyRound } from 'lucide-react';
import { FormEvent, useState } from 'react';

function safeNextPath() {
  const value = new URLSearchParams(window.location.search).get('next');
  return value === "/results" ? "/results" : "/vote";
}

export default function LoginPage() {
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = key.trim();
    if (!clean) {
      setError('Введите ключ доступа.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/auth/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ key: clean }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : 'Ключ не найден или отозван.');
      try {
        const name = 'plp-ballot-draft';
        const draft = JSON.parse(localStorage.getItem(name) ?? 'null');
        if (draft && draft.participant !== payload?.participant?.id) localStorage.removeItem(name);
      } catch { /* Storage is optional. */ }
      window.location.assign(safeNextPath());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось войти. Попробуйте ещё раз.');
      setLoading(false);
    }
  }

  return <main className="auth-wrap"><div className="shell" style={{ display: 'flex', justifyContent: 'center' }}><div className="surface auth-card">
    <Link className="header-link" href="/"><ArrowLeft size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />На главную</Link>
    <div style={{ marginTop: 32, color: 'var(--amber)' }}><KeyRound size={25} aria-hidden="true" /></div>
    <h1 className="display">Ваш пропуск<br />на церемонию</h1>
    <p>Введите персональный ключ, который вы получили от организатора премии.</p>
    <form onSubmit={submit} noValidate>
      <label className="field-label" htmlFor="access-key">Ключ доступа</label>
      <input id="access-key" className="text-input mono" value={key} onChange={(event) => setKey(event.target.value)} placeholder="Например, PLP-2026-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" disabled={loading} />
      {error && <p className="error" role="alert" style={{ margin: '10px 0 0' }}>{error}</p>}
      <div className="auth-actions"><span className="muted" style={{ fontSize: 11 }}>Один ключ — один голос</span><button className="btn btn-primary" type="submit" disabled={loading}>{loading ? 'Проверяем…' : <>Продолжить <ArrowRight size={15} /></>}</button></div>
    </form>
    <p className="auth-footer">Нет ключа? Обратитесь к администратору SLAY PLP AWARDS.</p>
  </div></div></main>;
}
