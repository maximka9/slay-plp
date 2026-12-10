'use client';
import Link from "next/link";
import { ArrowLeft,LockKeyhole } from "lucide-react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

function Login() {
  const params=useSearchParams();
  const error=params.get("error");
  return <main className="admin-login-wrap"><section className="admin-card admin-login-card">
    <div className="admin-login-emblem"><LockKeyhole size={21}/></div>
    <div className="admin-kicker">SLAY PLP AWARDS · 2026</div>
    <h1>Панель организатора</h1>
    <p>Войдите через Discord, чтобы управлять премией.</p>
    {error && <p role="alert">{error==="admin"?"У этого Discord-аккаунта нет прав администратора.":"Не удалось войти через Discord. Попробуйте ещё раз."}</p>}
    <a className="admin-button admin-button-primary" href="/api/auth/discord?next=/admin">Войти через Discord</a>
    <Link className="admin-login-back" href="/"><ArrowLeft size={13}/>Вернуться на сайт</Link>
  </section></main>;
}
export default function AdminLoginPage() { return <Suspense><Login/></Suspense>; }
