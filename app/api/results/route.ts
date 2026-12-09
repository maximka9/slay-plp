import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError, jsonError } from "@/lib/http";
import { signedStorageUrls } from "@/lib/media";
import { requireParticipant } from "@/lib/auth/participant";

type Nomination = { id: string; title: string; description: string; icon: string; nomination_candidates: Array<{ participants: { id: string; name: string; avatar_path: string | null } }> };
type Vote = { nomination_id: string; candidate_id: string };

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await requireParticipant();
    const db = createAdminClient();
    const [{ data: settings }, { data: nominations, error }, { data: votes }] = await Promise.all([
      db.from("settings").select("voting_status,results_published_at").eq("id", true).single(),
      db.from("nominations").select("id,title,description,icon,sort_order,nomination_candidates(participants!inner(id,name,avatar_path))").eq("active", true).order("sort_order"),
      db.from("votes").select("nomination_id,candidate_id"),
    ]);
    if (settings?.voting_status !== "published") throw new HttpError(403, "Результаты ещё не опубликованы");
    if (error) throw error;
    const rows = (nominations ?? []) as unknown as Nomination[];
    const voteRows = (votes ?? []) as Vote[];
    const avatarUrls = await signedStorageUrls("avatars", rows.flatMap(n => n.nomination_candidates.map(c => c.participants.avatar_path)), 900);
    const results = rows.map(n => {
      const own = voteRows.filter(v => v.nomination_id === n.id);
      const total = own.length;
      const candidates = n.nomination_candidates.map(({ participants: p }) => {
        const count = own.filter(v => v.candidate_id === p.id).length;
        return { id: p.id, name: p.name, avatarUrl: p.avatar_path ? avatarUrls.get(p.avatar_path) ?? null : null, votes: count, percentage: total ? Math.round(count / total * 1000) / 10 : 0 };
      }).sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name, "ru"));
      const max = candidates[0]?.votes ?? 0;
      const winners = max > 0 ? candidates.filter(c => c.votes === max) : [];
      return { id: n.id, title: n.title, description: n.description, icon: n.icon, totalVotes: total, winners, tie: winners.length > 1, candidates };
    });
    return NextResponse.json({ publishedAt: settings.results_published_at, results }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) { const response = jsonError(error); response.headers.set("Cache-Control", "private, no-store, max-age=0"); return response; }
}
