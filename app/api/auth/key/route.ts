import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, HttpError, jsonError, readJson, privateHeaders } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashAccessKey, setParticipantSession } from "@/lib/auth/participant";
import { isIP } from "node:net";
import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const candidate = process.env.TRUST_VERCEL_PROXY === "1" ? request.headers.get("x-vercel-forwarded-for")?.trim() : undefined;
    const ip = candidate && isIP(candidate) ? candidate : "shared";
    const ipHash = createHmac("sha256", serverEnv().ACCESS_KEY_PEPPER).update(ip).digest("hex");
    const { key } = z.object({ key: z.string().min(8).max(64) }).parse(await readJson<unknown>(request));
    const { data, error } = await createAdminClient().rpc("login_by_key", { p_ip_hash: ipHash, p_key_hash: hashAccessKey(key) });
    if (error) throw error;
    if (data?.status === "limited") throw new HttpError(429, "Слишком много попыток. Повторите через 15 минут.");
    if (data?.status !== "ok") throw new HttpError(401, "Ключ неверен, отозван или недействителен");
    await setParticipantSession({ participantId: data.participantId, keyId: data.keyId });
    return NextResponse.json({ participant: { id: data.participantId, name: data.name } }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Введите корректный ключ" }, { status: 400 });
    return jsonError(error);
  }
}
