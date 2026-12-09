import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";
import { generateAccessKey, hashAccessKey, normalizeAccessKey } from "@/lib/auth/participant";

const schema = z.object({ participantIds: z.array(z.string().uuid()).min(1).max(100), customKey: z.string().min(12).max(64).optional() });
export async function GET() {
  try { await requireAdmin(); const { data, error } = await createAdminClient().from("access_keys").select("id,participant_id,display_hint,status,last_used_at,revoked_at,created_at,participants!inner(id,name),ballots(id,submitted_at)").order("created_at", { ascending: false }); if (error) throw error; return NextResponse.json({ keys: (data ?? []).map(k => { const participant = (Array.isArray(k.participants) ? k.participants[0] : k.participants) as { id: string; name: string }; return { ...k, participant, participantName: participant.name, used: k.ballots.length > 0, votedAt: k.ballots[0]?.submitted_at ?? null }; }) }); }
  catch (error) { return jsonError(error); }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin(); const input = schema.parse(await readJson<unknown>(request));
    if (input.customKey && input.participantIds.length !== 1) throw new HttpError(400, "Ручной ключ можно создать только для одного участника");
    const db = createAdminClient(); const created: Array<{ id: string; participantId: string; key: string; rawKey: string; displayHint: string }> = [];
    for (const participantId of [...new Set(input.participantIds)]) {
      let raw = input.customKey ? normalizeAccessKey(input.customKey) : generateAccessKey(); let inserted = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const display = `${raw.slice(0, 9)}••••${raw.slice(-4)}`;
        const result = await db.from("access_keys").insert({ participant_id: participantId, key_hash: hashAccessKey(raw), display_hint: display }).select("id").single();
        if (!result.error) { inserted = { id: result.data.id, participantId, key: raw, rawKey: raw, displayHint: display }; break; }
        if (result.error.code === "23505" && !input.customKey && result.error.message.includes("key_hash")) { raw = generateAccessKey(); continue; }
        if (result.error.code === "23505") throw new HttpError(409, "У участника уже есть активный ключ или такой ключ уже существует");
        throw result.error;
      }
      if (!inserted) throw new HttpError(500, "Не удалось создать уникальный ключ"); created.push(inserted);
    }
    return NextResponse.json({ keys: created }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
