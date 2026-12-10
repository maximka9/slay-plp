import { NextResponse } from "next/server";
import { z } from "zod";
import { requireParticipant } from "@/lib/auth/participant";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";

const schema = z.object({ votes: z.array(z.object({ nominationId: z.string().uuid(), candidateId: z.string().uuid() })).max(100) });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireParticipant();
    const input = schema.parse(await readJson<unknown>(request));
    if (new Set(input.votes.map(v => v.nominationId)).size !== input.votes.length) throw new HttpError(400, "Номинация указана несколько раз");
    const { data, error } = await createAdminClient().rpc("submit_ballot", {
      p_participant_id: session.participantId, p_access_key_id: session.keyId, p_votes: input.votes,
    });
    if (error) {
      const code = ["ALREADY_VOTED", "VOTING_NOT_OPEN", "SELF_VOTE_FORBIDDEN", "INVALID_CANDIDATE", "ACCESS_DENIED"].find(v => error.message.includes(v));
      const messages: Record<string, string> = { ALREADY_VOTED: "Вы уже отправили голоса", VOTING_NOT_OPEN: "Голосование сейчас закрыто", SELF_VOTE_FORBIDDEN: "Нельзя голосовать за себя", INVALID_CANDIDATE: "Выбран недопустимый кандидат", ACCESS_DENIED: "Ключ больше не действителен" };
      if (!code) throw error;
      throw new HttpError(code === "ACCESS_DENIED" ? 401 : code === "ALREADY_VOTED" || code === "VOTING_NOT_OPEN" ? 409 : 400, messages[code]);
    }
    return NextResponse.json({ ok: true, ballotId: data }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Некорректный бюллетень" }, { status: 400 });
    return jsonError(error);
  }
}
