import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";
type Context = { params: Promise<{ id: string }> };
export async function PUT(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const { participantIds } = z.object({ participantIds: z.array(z.string().uuid()).max(500) }).parse(await readJson<unknown>(request)); const { error } = await createAdminClient().rpc("replace_nomination_candidates", { p_nomination_id: id, p_participant_ids: participantIds }); if (error?.message.includes("CANDIDATE_HAS_VOTES")) throw new HttpError(409, "Нельзя удалить кандидата, за которого уже отданы голоса"); if (error) throw error; return NextResponse.json({ ok: true, participantIds: [...new Set(participantIds)] }); }
  catch (error) { return jsonError(error); }
}
