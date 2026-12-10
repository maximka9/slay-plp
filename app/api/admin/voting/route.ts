import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson, privateHeaders } from "@/lib/http";

import { electionSnapshot, formatResults, completion } from "@/lib/election";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await requireAdmin();
    const snapshot = await electionSnapshot(false);
    const { settings, voters, submittedBallots, totalParticipants } = snapshot;
    return NextResponse.json({
      settings, voters, submittedBallots, totalBallots: submittedBallots,
      status: settings.voting_status, endsAt: settings.voting_ends_at, resultsPublishedAt: settings.results_published_at,
      completionPercent: completion(submittedBallots, totalParticipants), results: formatResults(snapshot.results),
    }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
export async function PATCH(request: Request) {
  try { assertSameOrigin(request); await requireAdmin(); const input = z.object({ action: z.enum(["open", "close", "publish", "reset", "set_deadline"]), confirmation: z.string().optional(), endsAt: z.string().datetime().nullable().optional() }).parse(await readJson<unknown>(request)); if (input.action === "reset" && input.confirmation !== "СБРОС") throw new HttpError(400, "Введите СБРОС для подтверждения"); const { data, error } = await createAdminClient().rpc("admin_change_voting", { p_action: input.action, p_ends_at: input.endsAt ?? null }); if (error) { const known = ["VOTING_NOT_OPEN", "VOTING_NOT_CLOSED", "VOTING_ALREADY_CLOSED", "RESULTS_ALREADY_PUBLISHED"].find(x => error.message.includes(x)); const message: Record<string,string> = { VOTING_NOT_OPEN: "Голосование не открыто", VOTING_NOT_CLOSED: "Сначала закройте голосование", VOTING_ALREADY_CLOSED: "Для нового голосования выполните сброс", RESULTS_ALREADY_PUBLISHED: "Результаты уже опубликованы" }; if (!known) { console.error("Voting action failed", /^[A-Z0-9]{5}$/.test(error.code) ? error.code : "UNKNOWN"); throw error; } throw new HttpError(409, message[known]); } return NextResponse.json({ ok: true, status: data }); }
  catch (error) { return jsonError(error); }
}
