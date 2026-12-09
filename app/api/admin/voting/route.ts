import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await requireAdmin(); const db = createAdminClient();
    const [{ data: settings, error }, { data: voters }, { data: votes }, { data: nominations }, { count: participantCount }] = await Promise.all([
      db.from("settings").select("voting_status,voting_ends_at,results_published_at,updated_at").eq("id", true).single(),
      db.from("ballots").select("id,submitted_at,participants!inner(id,name)").order("submitted_at", { ascending: false }),
      db.from("votes").select("nomination_id,candidate_id"),
      db.from("nominations").select("id,title,nomination_candidates(participants!inner(id,name))").eq("active", true).order("sort_order"),
      db.from("participants").select("id", { count: "exact", head: true }).eq("active", true),
    ]); if (error) throw error;
    type Vote = { nomination_id: string; candidate_id: string }; type Nom = { id: string; title: string; nomination_candidates: Array<{ participants: { id: string; name: string } }> };
    const allVotes = (votes ?? []) as Vote[]; const results = ((nominations ?? []) as unknown as Nom[]).map(n => {
      const candidates = n.nomination_candidates.map(x => ({ id: x.participants.id, name: x.participants.name, votes: allVotes.filter(v => v.nomination_id === n.id && v.candidate_id === x.participants.id).length })).sort((a,b) => b.votes-a.votes || a.name.localeCompare(b.name, "ru"));
      const totalVotes = candidates.reduce((sum, candidate) => sum + candidate.votes, 0); const top = candidates[0]?.votes ?? 0; const leaders = top > 0 ? candidates.filter(candidate => candidate.votes === top) : [];
      return { id: n.id, nominationId: n.id, title: n.title, nominationTitle: n.title, candidates, totalVotes, winner: leaders.length === 1 ? leaders[0] : null, winnerVotes: leaders.length === 1 ? top : 0, tie: leaders.length > 1 };
    });
    const submittedBallots = voters?.length ?? 0; const totalParticipants = participantCount ?? 0;
    return NextResponse.json({ settings, status: settings?.voting_status ?? "preparation", endsAt: settings?.voting_ends_at ?? null, resultsPublishedAt: settings?.results_published_at ?? null, voters: voters ?? [], submittedBallots, totalBallots: submittedBallots, completionPercent: totalParticipants ? Math.round(submittedBallots / totalParticipants * 100) : 0, results });
  } catch (error) { return jsonError(error); }
}
export async function PATCH(request: Request) {
  try { assertSameOrigin(request); await requireAdmin(); const input = z.object({ action: z.enum(["open", "close", "publish", "reset", "set_deadline"]), endsAt: z.string().datetime().nullable().optional() }).parse(await readJson<unknown>(request)); const { data, error } = await createAdminClient().rpc("admin_change_voting", { p_action: input.action, p_ends_at: input.endsAt ?? null }); if (error) { const known = ["VOTING_NOT_OPEN", "VOTING_NOT_CLOSED", "RESULTS_ALREADY_PUBLISHED"].find(x => error.message.includes(x)); const message: Record<string,string> = { VOTING_NOT_OPEN: "Голосование не открыто", VOTING_NOT_CLOSED: "Сначала закройте голосование", RESULTS_ALREADY_PUBLISHED: "Результаты уже опубликованы" }; throw new HttpError(409, known ? message[known] : "Не удалось изменить статус"); } return NextResponse.json({ ok: true, status: data }); }
  catch (error) { return jsonError(error); }
}
