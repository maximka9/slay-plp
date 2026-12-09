import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashAccessKey, normalizeAccessKey, setParticipantSession } from "@/lib/auth/participant";
import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
    const ipHash = createHmac("sha256", serverEnv().ACCESS_KEY_PEPPER).update(ip).digest("hex");
    const { key } = z.object({ key: z.string().min(8).max(64) }).parse(await readJson<unknown>(request));
    const db = createAdminClient();
    const { data: allowed, error: limitError } = await db.rpc("consume_login_attempt", { p_ip_hash: ipHash, p_limit: 10 });
    if (limitError) throw limitError;
    if (!allowed) throw new HttpError(429, "Слишком много попыток. Повторите через 15 минут.");
    const { data, error } = await db.from("access_keys")
      .select("id,participant_id,status,participants!inner(name,active)")
      .eq("key_hash", hashAccessKey(normalizeAccessKey(key))).maybeSingle();
    const person = data?.participants as unknown as { name: string; active: boolean } | undefined;
    if (error || !data || data.status !== "active" || !person?.active) {
      throw new HttpError(401, "Ключ неверен, отозван или недействителен");
    }
    await db.from("login_attempts").delete().eq("ip_hash", ipHash);
    await setParticipantSession({ participantId: data.participant_id, keyId: data.id });
    await db.from("access_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
    return NextResponse.json({ participant: { id: data.participant_id, name: person.name } });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Введите корректный ключ" }, { status: 400 });
    return jsonError(error);
  }
}
