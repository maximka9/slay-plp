import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson, privateHeaders, databaseError } from "@/lib/http";
import { generateAccessKey, hashAccessKey, normalizeAccessKey } from "@/lib/auth/participant";

const schema = z.object({ participantIds: z.array(z.string().uuid()).min(1).max(100), customKey: z.string().max(256).optional() });

export async function GET() {
  try {
    await requireAdmin();
    const { data, error } = await createAdminClient().from("access_keys")
      .select("id,participant_id,display_hint,status,last_used_at,revoked_at,created_at,participants!inner(id,name,ballots(submitted_at))")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const keys = data.map(({ participants, ...key }) => {
      const p = participants as unknown as { id: string; name: string; ballots: { submitted_at: string } | { submitted_at: string }[] | null };
      const ballot = Array.isArray(p.ballots) ? p.ballots[0] : p.ballots;
      return { ...key, participant: { id: p.id, name: p.name }, participantName: p.name, used: Boolean(ballot), votedAt: ballot?.submitted_at ?? null };
    });
    return NextResponse.json({ keys }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const input = schema.parse(await readJson<unknown>(request));
    const custom = input.customKey === undefined ? undefined : normalizeAccessKey(input.customKey);
    if (custom !== undefined && (!/^[A-Z0-9-]{12,64}$/.test(custom) || custom.replace(/-/g, "").length < 12 || input.participantIds.length !== 1)) {
      throw new HttpError(400, "Ручной ключ: 12–64 символа, минимум 12 латинских букв или цифр, допускаются дефисы. Выберите одного участника.");
    }
    const keys = [...new Set(input.participantIds)].map(participantId => {
      const rawKey = custom ?? generateAccessKey();
      return { participantId, rawKey, displayHint: `••••${rawKey.slice(-4)}` };
    });
    const { data, error } = await createAdminClient().rpc("issue_keys", { p_keys: keys.map(k => ({
      participantId: k.participantId, hash: hashAccessKey(k.rawKey), hint: k.displayHint,
    })) });
    if (error) throw databaseError(error);
    const ids = new Map((data as { participantId: string; id: string }[]).map(k => [k.participantId, k.id]));
    return NextResponse.json({ keys: keys.map(k => ({ ...k, key: k.rawKey, id: ids.get(k.participantId) })) }, { status: 201, headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
