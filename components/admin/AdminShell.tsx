"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import {
  ChevronRight, CircleGauge, Film, KeyRound, LayoutDashboard, LogOut, Play, Plus, RefreshCw, ShieldCheck, Sparkles,
  Trophy, Users, Vote, X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  AccessKey, Clip, Nomination, Participant, ResultRow, VotingState, api, arrayFrom, asClip, asKey,
  asNomination, asParticipant, asVoting, formatDate, jsonBody, unwrap,
} from "./types";
import { Avatar, Button, Card, CopyButton, EmptyState, ErrorBanner, Input, Select, SectionHeading, Textarea, Toast } from "./ui";
import { createBrowserStorageClient } from "@/lib/supabase/browser";

type Tab = "dashboard" | "participants" | "nominations" | "keys" | "clips" | "voting";
type Notice = { message: string; kind: "success" | "error" };

const navigation: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Обзор", icon: LayoutDashboard },
  { id: "participants", label: "Участники", icon: Users },
  { id: "nominations", label: "Номинации", icon: Trophy },
  { id: "keys", label: "Ключи доступа", icon: KeyRound },
  { id: "clips", label: "Клипы", icon: Film },
  { id: "voting", label: "Голосование", icon: Vote },
];

const tabTitles: Record<Tab, [string, string]> = {
  dashboard: ["Центр управления", "Состояние премии и быстрый доступ к рабочим разделам."],
  participants: ["Участники", "Общий список команды. Состав кандидатов настраивается отдельно для каждой номинации."],
  nominations: ["Номинации", "Соберите категории премии и вручную назначьте кандидатов."],
  keys: ["Ключи доступа", "Персональные ключи для участников. Полный ключ виден только в момент выдачи."],
  clips: ["Клипы", "Видео-материалы, привязанные к номинациям и участникам."],
  voting: ["Голосование", "Откройте приём голосов, следите за прогрессом и опубликуйте результаты."],
};

function getTabFromLocation(): Tab {
  if (typeof window === "undefined") return "dashboard";
  const value = new URLSearchParams(window.location.search).get("tab") as Tab | null;
  return value && navigation.some((item) => item.id === value) ? value : "dashboard";
}

function statusLabel(status?: string) {
  return ({ preparation: "Подготовка", draft: "Подготовка", open: "Открыто", closed: "Закрыто", published: "Опубликовано", active: "Активен", used: "Использован", revoked: "Отозван" } as Record<string, string>)[status || ""] || status || "Неизвестно";
}

function statusClass(status?: string) { return `admin-status admin-status-${status || "preparation"}`; }

export default function AdminShell() {
  const router = useRouter();
  const [active, setActive] = useState<Tab>("dashboard");
  const [dashboard, setDashboard] = useState<any>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    setActive(getTabFromLocation());
    api("/api/admin/dashboard")
      .then((payload) => setDashboard(unwrap(payload)))
      .catch((caught: any) => {
        if (caught?.status === 401 || caught?.status === 403) router.replace("/admin/login");
        else setError(caught instanceof Error ? caught.message : "Не удалось загрузить панель");
      })
      .finally(() => setChecking(false));
  }, [router]);

  const chooseTab = useCallback((tab: Tab) => {
    setActive(tab); setMobileMenu(false); setError(null);
    const url = new URL(window.location.href); url.searchParams.set("tab", tab); window.history.replaceState({}, "", url);
  }, []);

  async function logout() {
    try { await api("/api/admin/auth/logout", { method: "POST" }); } catch { /* redirect still clears the client session */ }
    router.replace("/admin/login");
  }

  async function reloadDashboard() {
    const payload = await api("/api/admin/dashboard"); setDashboard(unwrap(payload));
  }

  if (checking) return <div className="admin-login-wrap"><Loader text="Открываем защищённую панель…" /></div>;
  if (error && !dashboard) return <div className="admin-login-wrap"><section className="admin-card admin-login-card"><ErrorBanner message={error} /><Button onClick={() => window.location.reload()}>Повторить</Button></section></div>;

  const [title, subtitle] = tabTitles[active];
  return (
    <div className="admin-shell">
      <aside className={`admin-sidebar ${mobileMenu ? "is-open" : ""}`}>
        <div className="admin-brand"><div className="admin-brand-mark">The private ceremony</div><div className="admin-brand-name">SLAY PLP</div><div className="admin-brand-sub">Awards 2026</div></div>
        <nav className="admin-nav" aria-label="Разделы панели">
          {navigation.map(({ id, label, icon: Icon }) => <button key={id} className={`admin-nav-button ${active === id ? "active" : ""}`} onClick={() => chooseTab(id)}><Icon size={17} /><span className="admin-nav-label">{label}</span>{active === id && <ChevronRight className="admin-nav-chevron" size={14} />}</button>)}
        </nav>
        <div className="admin-sidebar-foot"><div style={{ color: "var(--admin-cream)", marginBottom: 5 }}><ShieldCheck size={14} style={{ verticalAlign: "-3px", marginRight: 5 }} />Защищённая зона</div>Все изменения сохраняются сразу после подтверждения.</div>
      </aside>
      <main className="admin-content">
        <div className="admin-content-inner">
          <header className="admin-topbar"><div><div className="admin-kicker">SLAY PLP AWARDS · ADMIN</div><h1 className="admin-title">{title}</h1><p className="admin-subtitle">{subtitle}</p></div><div className="admin-topbar-actions"><div className="admin-user-chip"><ShieldCheck size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Организатор</div><Button variant="ghost" onClick={logout} title="Выйти"><LogOut size={16} /><span className="admin-nav-label">Выйти</span></Button></div></header>
          {active === "dashboard" && <DashboardView dashboard={dashboard} onRefresh={reloadDashboard} onNotice={setNotice} />}
          {active === "participants" && <ParticipantsView onNotice={setNotice} />}
          {active === "nominations" && <NominationsView onNotice={setNotice} />}
          {active === "keys" && <KeysView onNotice={setNotice} />}
          {active === "clips" && <ClipsView onNotice={setNotice} />}
          {active === "voting" && <VotingView onNotice={setNotice} />}
        </div>
      </main>
      {notice && <Toast message={notice.message} kind={notice.kind} onDismiss={() => setNotice(null)} />}
    </div>
  );
}

function Loader({ text = "Загрузка…" }: { text?: string }) { return <div style={{ color: "var(--admin-muted)", display: "flex", alignItems: "center", gap: 9 }}><RefreshCw size={17} className="admin-spin" />{text}</div>; }

function useRemote<T>(loader: () => Promise<T>, initial: T) {
  const [data, setData] = useState(initial); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => { setLoading(true); setError(null); try { setData(await loader()); } catch (caught) { setError(caught instanceof Error ? caught.message : "Не удалось загрузить данные"); } finally { setLoading(false); } }, [loader]);
  useEffect(() => { refresh(); }, [refresh]);
  return { data, setData, loading, error, refresh };
}

function DashboardView({ dashboard, onRefresh, onNotice }: { dashboard: any; onRefresh: () => Promise<void>; onNotice: (notice: Notice) => void }) {
  const [voting, setVoting] = useState<VotingState | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(null);
  const stats = dashboard?.stats ?? dashboard ?? {};
  const stat = (keys: string[], fallback = 0) => { for (const key of keys) if (stats?.[key] !== undefined) return stats[key]; return fallback; };
  const load = useCallback(async () => { const payload = await api("/api/admin/voting"); setVoting(asVoting(payload)); }, []);
  useEffect(() => { load().catch(() => undefined); }, [load]);
  async function act(action: "open" | "close" | "publish" | "reset") { if (action === "reset" && window.prompt("Чтобы удалить все бюллетени и голоса, введите СБРОС.") !== "СБРОС") return; setLoading(true); setError(null); try { const payload = await api("/api/admin/voting", { ...jsonBody({ action, confirmation: action === "reset" ? "СБРОС" : undefined }), method: "PATCH" }); setVoting(asVoting(payload)); await onRefresh(); onNotice({ kind: "success", message: action === "open" ? "Голосование открыто" : action === "close" ? "Голосование закрыто" : action === "publish" ? "Результаты опубликованы" : "Голосование сброшено" }); } catch (caught) { setError(caught instanceof Error ? caught.message : "Операция не выполнена"); } finally { setLoading(false); } }
  const currentStatus = voting?.status ?? dashboard?.voting?.status ?? stats?.votingStatus ?? stats?.status ?? "preparation";
  return <>
    {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
    <div className="admin-grid admin-grid-stats">
      <StatCard label="Участники" value={stat(["participants", "participantCount", "participantsCount"])} note="в общем списке" icon={<Users size={17} />} />
      <StatCard label="Ключи созданы" value={stat(["keys", "keysCreated", "keyCount", "keysCount"])} note={`${stat(["activeKeys", "keysIssued", "issuedKeys"])} активных`} icon={<KeyRound size={17} />} />
      <StatCard label="Проголосовали" value={stat(["ballots", "voters", "votedCount", "submittedBallots", "voted"])} note="уникальных бюллетеней" icon={<Vote size={17} />} />
      <StatCard label="Завершение" value={`${stat(["completionPercent", "completion", "progress"], 0)}%`} note="участников отдали голос" icon={<CircleGauge size={17} />} />
    </div>
    <div className="admin-section-heading"><div><h2>Состояние голосования</h2><p>Контролируйте этап премии в один клик.</p></div><div className={statusClass(currentStatus)}><span className="admin-status-dot" />{statusLabel(currentStatus)}</div></div>
    <Card><div className="admin-status-row"><div style={{ color: "var(--admin-muted)", fontSize: 13 }}>{voting?.endsAt ? `Завершение: ${formatDate(voting.endsAt)}` : "Дата завершения не задана"}</div><div style={{ marginLeft: "auto", display: "flex", gap: 7, flexWrap: "wrap" }}>{currentStatus === "preparation" && <Button loading={loading} onClick={() => act("open")}><Play size={14} />Открыть</Button>}{currentStatus === "open" && <Button variant="secondary" loading={loading} onClick={() => act("close")}><X size={14} />Закрыть</Button>}{currentStatus === "closed" && <Button loading={loading} onClick={() => act("publish")}><Sparkles size={14} />Опубликовать</Button>}{currentStatus !== "preparation" && <Button variant="danger" loading={loading} onClick={() => act("reset")}><RefreshCw size={14} />Сбросить</Button>}</div></div></Card>
    <div className="admin-section-heading"><div><h2>Быстрый обзор</h2><p>Рабочие разделы панели организатора.</p></div></div>
    <div className="admin-grid admin-grid-2"><QuickCard icon={<Users />} title="Участники" text="Добавляйте людей и управляйте аватарами." tab="participants" /><QuickCard icon={<Trophy />} title="Номинации" text="Формируйте независимые списки кандидатов." tab="nominations" /><QuickCard icon={<KeyRound />} title="Ключи доступа" text="Выдавайте, перевыпускайте и отзывайте ключи." tab="keys" /><QuickCard icon={<Film />} title="Клипы" text="Привязывайте видео к категориям премии." tab="clips" /></div>
  </>;
}

function StatCard({ label, value, note, icon }: { label: string; value: string | number; note: string; icon: React.ReactNode }) { return <Card className="admin-stat"><div style={{ color: "var(--admin-amber)", float: "right" }}>{icon}</div><div className="admin-stat-label">{label}</div><div className="admin-stat-value">{value}</div><div className="admin-stat-note">{note}</div></Card>; }
function QuickCard({ icon, title, text, tab }: { icon: React.ReactNode; title: string; text: string; tab: string }) { return <a className="admin-quick-card" href={`/admin?tab=${tab}`}><span className="admin-quick-icon">{icon}</span><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={16} /></a>; }

function ParticipantsView({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const maxAvatarBytes = 4 * 1024 * 1024;
  const loader = useCallback(async () => arrayFrom<Participant>(await api("/api/admin/participants"), ["participants"]).map(asParticipant), []);
  const { data: participants, setData: setParticipants, loading, error, refresh } = useRemote(loader, [] as Participant[]);
  const [formOpen, setFormOpen] = useState(false); const [name, setName] = useState(""); const [avatar, setAvatar] = useState<File | null>(null); const [saving, setSaving] = useState(false); const [editing, setEditing] = useState<string | null>(null); const [editName, setEditName] = useState(""); const [editActive, setEditActive] = useState(true); const [editAvatar, setEditAvatar] = useState<File | null>(null);
  function chooseAvatar(file: File | undefined, edit = false) { if (file && file.size > maxAvatarBytes) { onNotice({ kind: "error", message: "Аватар должен быть до 4 МБ" }); if (edit) setEditAvatar(null); else setAvatar(null); return; } if (edit) setEditAvatar(file ?? null); else setAvatar(file ?? null); }
  async function create(event: FormEvent) { event.preventDefault(); setSaving(true); try { const body = new FormData(); body.set("name", name); if (avatar) body.set("avatar", avatar); const payload = await api("/api/admin/participants", { method: "POST", body }); const created = arrayFrom<Participant>(payload, ["participant", "participants"])[0] ?? (unwrap<any>(payload)?.id ? unwrap<any>(payload) : null); if (created) setParticipants((current) => [...current, asParticipant(created)]); else await refresh(); setName(""); setAvatar(null); setFormOpen(false); onNotice({ kind: "success", message: "Участник добавлен" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось добавить участника" }); } finally { setSaving(false); } }
  function startEdit(participant: Participant) { setEditing(participant.id); setEditName(participant.name); setEditActive(participant.active !== false); setEditAvatar(null); }
  async function saveEdit(id: string) { setSaving(true); try { let init: RequestInit; if (editAvatar) { const body = new FormData(); body.set("name", editName); body.set("active", String(editActive)); body.set("avatar", editAvatar); init = { method: "PATCH", body }; } else init = { ...jsonBody({ name: editName, active: editActive }), method: "PATCH" }; const response = await api(`/api/admin/participants/${id}`, init); setParticipants((current) => current.map((item) => item.id === id ? asParticipant(response.participant) : item)); setEditing(null); onNotice({ kind: "success", message: "Изменения сохранены" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось сохранить участника" }); } finally { setSaving(false); } }
  async function remove(participant: Participant) { if (!window.confirm(`Удалить участника «${participant.name}»?`)) return; try { await api(`/api/admin/participants/${participant.id}`, { method: "DELETE" }); setParticipants((current) => current.filter((item) => item.id !== participant.id)); onNotice({ kind: "success", message: "Участник удалён" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось удалить участника" }); } }
  return <>
    {error && <ErrorBanner message={error} onDismiss={() => undefined} />}
    <SectionHeading title="Команда премии" description={`${participants.length} участников в списке`} action={<Button onClick={() => setFormOpen((value) => !value)}><Plus size={15} />Добавить участника</Button>} />
    {formOpen && <Card className="admin-form-card"><form onSubmit={create}><div className="admin-form-grid"><Input className="full" label="Имя участника" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} placeholder="Например, Алексей Петров" /><Input className="full" type="file" label="Аватар" accept="image/jpeg,image/png,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} /></div><div className="admin-form-actions"><Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>Отмена</Button><Button type="submit" loading={saving}>Сохранить участника</Button></div></form></Card>}
    <Card>{loading ? <Loader text="Загружаем участников…" /> : participants.length === 0 ? <EmptyState title="Пока нет участников" description="Добавьте первого участника, чтобы формировать номинации." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Участник</th><th>Ключи</th><th>Добавлен</th><th /></tr></thead><tbody>{participants.map((participant) => <tr key={participant.id}>{editing === participant.id ? <td colSpan={4}><div className="admin-inline-edit"><Input value={editName} onChange={(event) => setEditName(event.target.value)} autoFocus /><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0], true)} /><label className="admin-check"><input type="checkbox" checked={editActive} onChange={(event) => setEditActive(event.target.checked)} /> Активен</label><div className="admin-table-actions"><Button loading={saving} onClick={() => saveEdit(participant.id)}>Сохранить</Button><Button variant="ghost" onClick={() => setEditing(null)}>Отмена</Button></div></div></td> : <><td><div className="admin-person"><Avatar src={participant.avatarUrl ?? participant.avatarPath} name={participant.name} /><div><div className="admin-person-name">{participant.name}</div><div className="admin-person-meta">{participant.active === false ? "Неактивен" : participant.hasVoted ? "Проголосовал" : "Участник премии"}</div></div></div></td><td>{participant.accessKeyCount ?? participant.keyCount ?? 0}</td><td className="admin-person-meta">{formatDate(participant.createdAt)}</td><td><div className="admin-table-actions"><Button variant="secondary" onClick={() => startEdit(participant)}>Изменить</Button><Button variant="danger" onClick={() => remove(participant)}>Удалить</Button></div></td></>}</tr>)}</tbody></table></div>}</Card>
  </>;
}

function NominationsView({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const nominationsLoader = useCallback(async () => arrayFrom<Nomination>(await api("/api/admin/nominations"), ["nominations"]).map(asNomination), []);
  const participantsLoader = useCallback(async () => arrayFrom<Participant>(await api("/api/admin/participants"), ["participants"]).map(asParticipant), []);
  const nominationsRemote = useRemote(nominationsLoader, [] as Nomination[]); const participantsRemote = useRemote(participantsLoader, [] as Participant[]);
  const [formOpen, setFormOpen] = useState(false); const [editing, setEditing] = useState<string | null>(null); const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [icon, setIcon] = useState("trophy"); const [sortOrder, setSortOrder] = useState("0"); const [saving, setSaving] = useState(false); const [selected, setSelected] = useState<Record<string, string[]>>({});
  useEffect(() => { const next: Record<string, string[]> = {}; nominationsRemote.data.forEach((nomination) => { next[nomination.id] = nomination.candidateIds ?? nomination.candidates?.map((candidate) => candidate.id) ?? []; }); setSelected(next); }, [nominationsRemote.data]);
  function resetForm() { setFormOpen(false); setEditing(null); setTitle(""); setDescription(""); setIcon("trophy"); setSortOrder("0"); }
  function startEdit(item: Nomination) { setEditing(item.id); setTitle(item.title); setDescription(item.description ?? ""); setIcon(item.icon ?? "trophy"); setSortOrder(String(item.sortOrder ?? 0)); setFormOpen(true); }
  async function saveNomination(event: FormEvent) { event.preventDefault(); setSaving(true); try { const body = { title, description, icon, sortOrder: Number(sortOrder) || 0 }; if (editing) { await api(`/api/admin/nominations/${editing}`, { ...jsonBody(body), method: "PATCH" }); } else { await api("/api/admin/nominations", jsonBody(body)); } await nominationsRemote.refresh(); resetForm(); onNotice({ kind: "success", message: editing ? "Номинация обновлена" : "Номинация создана" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось сохранить номинацию" }); } finally { setSaving(false); } }
  async function remove(item: Nomination) { if (!window.confirm(`Удалить номинацию «${item.title}»?`)) return; try { await api(`/api/admin/nominations/${item.id}`, { method: "DELETE" }); nominationsRemote.setData((current) => current.filter((value) => value.id !== item.id)); onNotice({ kind: "success", message: "Номинация удалена" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось удалить номинацию" }); } }
  function toggleCandidate(nominationId: string, participantId: string) { setSelected((current) => ({ ...current, [nominationId]: (current[nominationId] ?? []).includes(participantId) ? (current[nominationId] ?? []).filter((id) => id !== participantId) : [...(current[nominationId] ?? []), participantId] })); }
  async function saveCandidates(nominationId: string) { setSaving(true); try { await api(`/api/admin/nominations/${nominationId}/candidates`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantIds: selected[nominationId] ?? [] }) }); onNotice({ kind: "success", message: "Список кандидатов сохранён" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось сохранить кандидатов" }); } finally { setSaving(false); } }
  return <>
    <SectionHeading title="Категории премии" description={`${nominationsRemote.data.length} номинаций · кандидаты назначаются независимо`} action={<Button onClick={() => { resetForm(); setFormOpen(true); }}><Plus size={15} />Новая номинация</Button>} />
    {nominationsRemote.error && <ErrorBanner message={nominationsRemote.error} />}
    {formOpen && <Card><form onSubmit={saveNomination}><div className="admin-form-grid"><Input className="full" label="Название" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={100} placeholder="SLAY KING" /><Textarea className="full" label="Описание" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} placeholder="О чём эта номинация" /><Input label="Иконка" value={icon} onChange={(event) => setIcon(event.target.value)} placeholder="trophy" /><Input label="Порядок" type="number" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} /></div><div className="admin-form-actions"><Button type="button" variant="ghost" onClick={resetForm}>Отмена</Button><Button type="submit" loading={saving}>{editing ? "Сохранить" : "Создать номинацию"}</Button></div></form></Card>}
    {nominationsRemote.loading || participantsRemote.loading ? <Loader text="Загружаем номинации…" /> : nominationsRemote.data.length === 0 ? <Card><EmptyState title="Номинаций пока нет" description="Создайте категорию премии и добавьте в неё кандидатов." /></Card> : <div className="admin-grid admin-grid-2">{nominationsRemote.data.map((nomination) => <Card className="admin-nomination-card" key={nomination.id}><div className="admin-nomination-head"><div style={{ display: "flex", gap: 12, alignItems: "center" }}><div className="admin-nomination-icon">{nomination.icon === "crown" ? "♛" : nomination.icon === "beer" ? "♜" : "✦"}</div><div><h3 className="admin-nomination-title">{nomination.title}</h3><div className="admin-person-meta">Порядок {nomination.sortOrder ?? 0}</div></div></div><div className="admin-nomination-actions"><Button variant="secondary" onClick={() => startEdit(nomination)}>Изменить</Button><Button variant="danger" onClick={() => remove(nomination)}>Удалить</Button></div></div><p className="admin-nomination-description">{nomination.description || "Описание не задано"}</p><div style={{ color: "var(--admin-muted)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".08em" }}>Кандидаты · {(selected[nomination.id] ?? []).length}</div><div className="admin-check-grid">{participantsRemote.data.map((participant) => <label className="admin-check" key={participant.id}><input type="checkbox" checked={(selected[nomination.id] ?? []).includes(participant.id)} onChange={() => toggleCandidate(nomination.id, participant.id)} /><Avatar src={participant.avatarUrl ?? participant.avatarPath} name={participant.name} size="sm" /><span>{participant.name}</span></label>)}</div><div className="admin-form-actions"><Button loading={saving} onClick={() => saveCandidates(nomination.id)}>Сохранить кандидатов</Button></div></Card>)}</div>}
  </>;
}

function KeysView({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const keysLoader = useCallback(async () => arrayFrom<AccessKey>(await api("/api/admin/keys"), ["keys"]).map(asKey), []);
  const participantsLoader = useCallback(async () => arrayFrom<Participant>(await api("/api/admin/participants"), ["participants"]).map(asParticipant), []);
  const keysRemote = useRemote(keysLoader, [] as AccessKey[]); const participantsRemote = useRemote(participantsLoader, [] as Participant[]);
  const [formOpen, setFormOpen] = useState(false); const [participantIds, setParticipantIds] = useState<string[]>([]); const [customKey, setCustomKey] = useState(""); const [saving, setSaving] = useState(false); const [revealed, setRevealed] = useState<AccessKey[]>([]);
  function toggleParticipant(id: string) { setParticipantIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]); }
  async function create(event: FormEvent) { event.preventDefault(); if (!participantIds.length) { onNotice({ kind: "error", message: "Выберите хотя бы одного участника" }); return; } setSaving(true); try { const payload = await api("/api/admin/keys", jsonBody({ participantIds, ...(customKey.trim() ? { customKey: customKey.trim() } : {}) })); const generated = arrayFrom<AccessKey>(payload, ["keys"]).map(asKey); if (generated.length) setRevealed(generated); await keysRemote.refresh(); setParticipantIds([]); setCustomKey(""); setFormOpen(false); onNotice({ kind: "success", message: `${generated.length || participantIds.length} ключей создано` }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось создать ключи" }); } finally { setSaving(false); } }
  async function action(key: AccessKey, actionName: "revoke" | "reissue") { setSaving(true); try { const payload = await api(`/api/admin/keys/${key.id}`, { ...jsonBody({ action: actionName }), method: "PATCH" }); if (actionName === "reissue") { const value = unwrap<any>(payload); const next = arrayFrom<AccessKey>(payload, ["keys"]).map(asKey); const one = value?.key ? [asKey(value.key)] : value?.rawKey ? [asKey(value)] : []; setRevealed(next.length ? next : one); } await keysRemote.refresh(); onNotice({ kind: "success", message: actionName === "revoke" ? "Ключ отозван" : "Ключ перевыпущен" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Операция с ключом не выполнена" }); } finally { setSaving(false); } }
  async function remove(key: AccessKey) { if (!window.confirm("Удалить запись ключа?")) return; try { await api(`/api/admin/keys/${key.id}`, { method: "DELETE" }); keysRemote.setData((current) => current.filter((item) => item.id !== key.id)); onNotice({ kind: "success", message: "Ключ удалён" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось удалить ключ" }); } }
  function revealedText(separator = "\t") { return revealed.filter(key => key.rawKey).map(key => `${key.participantName ?? key.participant?.name ?? "Участник"}${separator}${key.rawKey}`).join("\n"); }
  async function copyAll() { await navigator.clipboard.writeText(revealedText()); onNotice({ kind: "success", message: "Все созданные ключи скопированы" }); }
  function downloadAll() { const csv = `Участник;Ключ\n${revealedText(";")}`; const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "plp-access-keys.csv"; link.click(); URL.revokeObjectURL(url); }
  return <>
    <SectionHeading title="Выдача ключей" description={`${keysRemote.data.filter((key) => key.status === "active").length} активных из ${keysRemote.data.length}`} action={<Button onClick={() => setFormOpen((value) => !value)}><Plus size={15} />Создать ключи</Button>} />
    {formOpen && <Card><form onSubmit={create}><div className="admin-label">Участники для выдачи</div><div className="admin-check-grid">{participantsRemote.data.map((participant) => <label className="admin-check" key={participant.id}><input type="checkbox" checked={participantIds.includes(participant.id)} onChange={() => toggleParticipant(participant.id)} /><Avatar src={participant.avatarUrl ?? participant.avatarPath} name={participant.name} size="sm" /><span>{participant.name}</span></label>)}</div><div className="admin-form-grid" style={{ marginTop: 16 }}><Input className="full" label="Свой ключ (необязательно)" value={customKey} onChange={(event) => setCustomKey(event.target.value)} placeholder="Оставьте пустым для безопасной генерации" minLength={12} /></div><div className="admin-form-actions"><Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>Отмена</Button><Button type="submit" loading={saving}>Выдать выбранным</Button></div></form></Card>}
    {revealed.length > 0 && <Card><SectionHeading title="Ключи готовы к передаче" description="Полные ключи доступны только сейчас. Позже будут видны маски; для восстановления используйте перевыпуск." action={<div className="admin-form-actions"><Button variant="secondary" onClick={copyAll}>Копировать все</Button><Button variant="secondary" onClick={downloadAll}>Скачать CSV</Button><Button variant="ghost" onClick={() => setRevealed([])}>Закрыть</Button></div>} />{revealed.map((key) => <div className="admin-key-display" key={key.id}><div className="admin-key-value"><small>{key.participantName ?? key.participant?.name ?? "Участник"}</small>{key.rawKey || "Ключ создан, но API не вернул rawKey"}</div>{key.rawKey && <CopyButton value={key.rawKey} />}</div>)}</Card>}
    {keysRemote.error && <ErrorBanner message={keysRemote.error} />}
    <Card>{keysRemote.loading ? <Loader text="Загружаем ключи…" /> : keysRemote.data.length === 0 ? <EmptyState title="Ключей пока нет" description="Выдайте персональные ключи участникам для входа в голосование." /> : <div className="admin-key-list">{keysRemote.data.map((key) => { const displayStatus = key.status === "revoked" ? "revoked" : key.used ? "used" : "active"; return <div className="admin-key-row" key={key.id}><div><div className="admin-key-hint">{key.displayHint || "••••••••"}</div><div className="admin-key-state">{key.participantName ?? key.participant?.name ?? "Участник не указан"} · <span className={statusClass(displayStatus)}><span className="admin-status-dot" />{statusLabel(displayStatus)}</span>{key.lastUsedAt && ` · вход ${formatDate(key.lastUsedAt)}`}{key.votedAt && ` · голос ${formatDate(key.votedAt)}`}</div></div><div className="admin-key-actions">{key.status === "active" && <Button variant="secondary" loading={saving} onClick={() => action(key, "reissue")}>Перевыпустить</Button>}{key.status === "active" && <Button variant="danger" loading={saving} onClick={() => action(key, "revoke")}>Отозвать</Button>}<Button variant="ghost" onClick={() => remove(key)}>Удалить</Button></div></div>; })}</div>}</Card>
  </>;
}

function ClipsView({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const clipsLoader = useCallback(async () => arrayFrom<Clip>(await api("/api/admin/clips"), ["clips"]).map(asClip), []);
  const nominationsLoader = useCallback(async () => arrayFrom<Nomination>(await api("/api/admin/nominations"), ["nominations"]).map(asNomination), []);
  const participantsLoader = useCallback(async () => arrayFrom<Participant>(await api("/api/admin/participants"), ["participants"]).map(asParticipant), []);
  const [cleaning, setCleaning] = useState(false);
  async function cleanup() {
    setCleaning(true);
    try {
      const result = await api<{ removed: number; failed: number }>("/api/admin/storage/cleanup", { method: "POST" });
      onNotice({ kind: result.failed ? "error" : "success", message: `Обработано файлов: ${result.removed}. Повторная попытка: ${result.failed}.` });
    } catch (error) {
      onNotice({ kind: "error", message: error instanceof Error ? error.message : "Очистка не выполнена" });
    } finally { setCleaning(false); }
  }
  const clipsRemote = useRemote(clipsLoader, [] as Clip[]); const nominationsRemote = useRemote(nominationsLoader, [] as Nomination[]); const participantsRemote = useRemote(participantsLoader, [] as Participant[]);
  const [formOpen, setFormOpen] = useState(false); const [editing, setEditing] = useState<string | null>(null); const [nominationId, setNominationId] = useState(""); const [participantId, setParticipantId] = useState(""); const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [externalUrl, setExternalUrl] = useState(""); const [file, setFile] = useState<File | null>(null); const [sortOrder, setSortOrder] = useState("0"); const [saving, setSaving] = useState(false);
  function resetForm() { setFormOpen(false); setEditing(null); setNominationId(""); setParticipantId(""); setTitle(""); setDescription(""); setExternalUrl(""); setFile(null); setSortOrder("0"); }
  function startEdit(clip: Clip) { setEditing(clip.id); setFormOpen(true); setNominationId(clip.nominationId); setParticipantId(clip.participantId ?? ""); setTitle(clip.title); setDescription(clip.description ?? ""); setExternalUrl(clip.externalUrl ?? ""); setSortOrder(String(clip.sortOrder ?? 0)); setFile(null); }
  async function save(event: FormEvent) { event.preventDefault(); if (!nominationId || !title.trim()) { onNotice({ kind: "error", message: "Укажите номинацию и название клипа" }); return; } if (!editing && externalUrl.trim() && file) { onNotice({ kind: "error", message: "Выберите только один источник: ссылку или файл" }); return; } setSaving(true); try { if (editing) { await api(`/api/admin/clips/${editing}`, { ...jsonBody({ title, description, participantId: participantId || null, externalUrl: externalUrl || null, sortOrder: Number(sortOrder) || 0 }), method: "PATCH" }); } else { const body = new FormData(); body.set("nominationId", nominationId); body.set("title", title); body.set("description", description); body.set("sortOrder", sortOrder); if (participantId) body.set("participantId", participantId); if (externalUrl.trim()) body.set("externalUrl", externalUrl.trim()); else if (file) { const upload = unwrap<{ path: string; token: string }>(await api("/api/admin/storage/clip-upload", jsonBody({ nominationId, mimeType: file.type, size: file.size }))); const result = await createBrowserStorageClient().storage.from("clips").uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type }); if (result.error) throw new Error(`Не удалось загрузить видео: ${result.error.message}`); body.set("storagePath", upload.path); } else throw new Error("Добавьте ссылку или файл клипа"); await api("/api/admin/clips", { method: "POST", body }); } await clipsRemote.refresh(); resetForm(); onNotice({ kind: "success", message: editing ? "Клип обновлён" : "Клип добавлен" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось сохранить клип" }); } finally { setSaving(false); } }
  async function remove(clip: Clip) { if (!window.confirm(`Удалить клип «${clip.title}»?`)) return; try { await api(`/api/admin/clips/${clip.id}`, { method: "DELETE" }); clipsRemote.setData((current) => current.filter((value) => value.id !== clip.id)); onNotice({ kind: "success", message: "Клип удалён" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось удалить клип" }); } }
  const nominationName = (id: string) => nominationsRemote.data.find((item) => item.id === id)?.title ?? "Номинация";
  const participantName = (id?: string | null) => participantsRemote.data.find((item) => item.id === id)?.name;
  return <>
    <Button variant="secondary" loading={cleaning} onClick={cleanup}>Очистить хранилище</Button>
    <SectionHeading title="Видео-архив" description={`${clipsRemote.data.length} клипов прикреплено к номинациям`} action={<Button onClick={() => { resetForm(); setFormOpen(true); }}><Plus size={15} />Добавить клип</Button>} />
    {clipsRemote.error && <ErrorBanner message={clipsRemote.error} />}
    {formOpen && <Card><form onSubmit={save}><div className="admin-form-grid"><Select className="full" label="Номинация" value={nominationId} onChange={(event) => setNominationId(event.target.value)} required><option value="">Выберите номинацию</option>{nominationsRemote.data.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</Select><Input label="Название" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} placeholder="Клип с церемонии" /><Select label="Участник (необязательно)" value={participantId} onChange={(event) => setParticipantId(event.target.value)}><option value="">Не указан</option>{participantsRemote.data.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</Select><Textarea className="full" label="Описание" value={description} onChange={(event) => setDescription(event.target.value)} /><Input label="Внешняя ссылка" type="url" value={externalUrl} onChange={(event) => setExternalUrl(event.target.value)} placeholder="https://…" hint="Или выберите файл ниже" /><Input label="Файл видео" type="file" accept="video/mp4,video/webm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} hint="Загружается напрямую в приватный Supabase Storage. По умолчанию лимит 50 МБ; изменяйте его только вместе с настройкой Storage." /><Input label="Порядок" type="number" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} /></div><div className="admin-form-actions"><Button type="button" variant="ghost" onClick={resetForm}>Отмена</Button><Button type="submit" loading={saving}>{editing ? "Сохранить" : "Загрузить клип"}</Button></div></form></Card>}
    <Card>{clipsRemote.loading ? <Loader text="Загружаем клипы…" /> : clipsRemote.data.length === 0 ? <EmptyState title="Клипов пока нет" description="Добавьте ссылку на видео или загрузите файл." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Название</th><th>Номинация</th><th>Источник</th><th>Порядок</th><th /></tr></thead><tbody>{clipsRemote.data.map((clip) => <tr key={clip.id}><td><div className="admin-person-name">{clip.title}</div><div className="admin-person-meta">{participantName(clip.participantId) ?? "Без участника"}</div></td><td>{nominationName(clip.nominationId)}</td><td>{clip.externalUrl ? <a href={clip.externalUrl} target="_blank" rel="noreferrer" className="admin-link">Внешняя ссылка ↗</a> : <span className="admin-person-meta">Загруженный файл</span>}</td><td>{clip.sortOrder ?? 0}</td><td><div className="admin-table-actions"><Button variant="secondary" onClick={() => startEdit(clip)}>Изменить</Button><Button variant="danger" onClick={() => remove(clip)}>Удалить</Button></div></td></tr>)}</tbody></table></div>}</Card>
  </>;
}

function VotingView({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const loader = useCallback(async () => asVoting(await api("/api/admin/voting")), []);
  const remote = useRemote(loader, { status: "preparation" } as VotingState); const [saving, setSaving] = useState(false); const [endsAt, setEndsAt] = useState("");
  useEffect(() => { if (remote.data.endsAt) setEndsAt(toLocalDateTime(remote.data.endsAt)); }, [remote.data.endsAt]);
  async function act(action: "open" | "close" | "publish" | "reset" | "set_deadline") { if (action === "reset" && window.prompt("Чтобы удалить все бюллетени и голоса, введите СБРОС.") !== "СБРОС") return; setSaving(true); try { const payload = await api("/api/admin/voting", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, confirmation: action === "reset" ? "СБРОС" : undefined, ...((action === "open" || action === "set_deadline") ? { endsAt: endsAt ? new Date(endsAt).toISOString() : null } : {}) }) }); remote.setData(asVoting(payload)); await remote.refresh(); onNotice({ kind: "success", message: action === "open" ? "Голосование открыто" : action === "close" ? "Голосование закрыто" : action === "publish" ? "Результаты опубликованы" : action === "set_deadline" ? "Дата завершения сохранена" : "Голосование сброшено" }); } catch (caught) { onNotice({ kind: "error", message: caught instanceof Error ? caught.message : "Не удалось изменить состояние голосования" }); } finally { setSaving(false); } }
  const status = remote.data.status ?? "preparation";
  return <>
    {remote.error && <ErrorBanner message={remote.error} />}
    <SectionHeading title="Пульт голосования" description="Последовательность статусов: подготовка → открыто → закрыто → опубликовано." action={<div className={statusClass(status)}><span className="admin-status-dot" />{statusLabel(status)}</div>} />
    <div className="admin-grid admin-grid-2"><Card><div className="admin-kicker">Текущий этап</div><div style={{ color: "var(--admin-cream)", fontFamily: "Georgia,serif", fontSize: 28, margin: "10px 0" }}>{statusLabel(status)}</div><p className="admin-subtitle">{status === "open" ? "Участники могут отправлять бюллетени." : status === "published" ? "Результаты видны на публичной странице." : status === "closed" ? "Приём голосов завершён. Можно публиковать результаты." : "Голосование ещё не открыто."}</p><div className="admin-form-actions" style={{ justifyContent: "flex-start" }}>{status === "preparation" && <Button loading={saving} onClick={() => act("open")}><Play size={14} />Открыть</Button>}{status === "open" && <Button variant="secondary" loading={saving} onClick={() => act("close")}><X size={14} />Закрыть</Button>}{status === "closed" && <Button loading={saving} onClick={() => act("publish")}><Sparkles size={14} />Опубликовать результаты</Button>}{status !== "preparation" && <Button variant="danger" loading={saving} onClick={() => act("reset")}><RefreshCw size={14} />Сбросить</Button>}</div></Card><Card><div className="admin-kicker">Параметры</div><a className="admin-link" href="/api/admin/export" download>Скачать отчёт JSON</a><div style={{ marginTop: 16 }}><Input label="Дата завершения" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} hint="По истечении срока приём бюллетеней прекращается. Для публикации закройте голосование вручную." /></div><div className="admin-form-actions" style={{ justifyContent: "flex-start" }}><Button variant="secondary" loading={saving} onClick={() => act("set_deadline")}>Сохранить дату</Button></div><div className="admin-grid admin-grid-2" style={{ marginTop: 18 }}><div><div className="admin-stat-label">Бюллетени</div><div className="admin-stat-value" style={{ fontSize: 28, marginTop: 7 }}>{remote.data.submittedBallots ?? remote.data.totalBallots ?? 0}</div></div><div><div className="admin-stat-label">Завершение</div><div className="admin-stat-value" style={{ fontSize: 28, marginTop: 7 }}>{remote.data.completionPercent ?? 0}%</div></div></div></Card></div>
    <SectionHeading title="Результаты" description={status === "published" || status === "closed" ? "Актуальные итоги по номинациям." : "Результаты скрыты до закрытия голосования."} />
    {status !== "published" && status !== "closed" ? <Card><EmptyState title="Результаты пока скрыты" description="Закройте голосование, чтобы проверить итоги перед публикацией." /></Card> : <ResultsCard results={remote.data.results ?? []} />}
  </>;
}

function ResultsCard({ results }: { results: ResultRow[] }) {
  if (!results.length) return <Card><EmptyState title="Данных пока нет" description="После первых бюллетеней здесь появятся итоги по номинациям." /></Card>;
  return <Card><div className="admin-results-list">{results.map((result, index) => <div className="admin-result-row" key={result.nominationId ?? index}><div className="admin-result-number">{String(index + 1).padStart(2, "0")}</div><div className="admin-result-main"><div className="admin-result-title">{result.nominationTitle ?? result.title ?? "Номинация"}</div><div className="admin-result-winner">{result.winner?.name ?? (result.winners?.length ? `Ничья: ${result.winners.map(w => w.name).join(", ")}` : "Нет действительных голосов")}</div><div className="admin-person-meta">{result.winnerVotes ?? 0} голосов из {result.totalVotes ?? 0}</div></div>{result.winner && <Avatar src={result.winner.avatarUrl ?? result.winner.avatarPath} name={result.winner.name} size="md" />}</div>)}</div></Card>;
}

function toLocalDateTime(value: string) { const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; const pad = (number: number) => String(number).padStart(2, "0"); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
