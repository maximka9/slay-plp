"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { api } from "@/components/admin/types";
import { Button, ErrorBanner, Input } from "@/components/admin/ui";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/api/admin/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      router.replace("/admin");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось выполнить вход");
    } finally { setLoading(false); }
  }

  return (
    <main className="admin-login-wrap">
      <section className="admin-card admin-login-card">
        <div className="admin-login-emblem"><LockKeyhole size={21} /></div>
        <div className="admin-kicker">SLAY PLP AWARDS · 2026</div>
        <h1>Панель организатора</h1>
        <p>Войдите, чтобы управлять номинациями, участниками и голосованием.</p>
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
        <form className="admin-login-form" onSubmit={submit}>
          <Input label="Email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder="admin@company.ru" />
          <Input label="Пароль" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required placeholder="Введите пароль" />
          <Button type="submit" loading={loading}>{loading ? "Проверяем доступ" : "Войти в панель"}</Button>
        </form>
        <Link className="admin-login-back" href="/"><ArrowLeft size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Вернуться на сайт</Link>
      </section>
    </main>
  );
}
