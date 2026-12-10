import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { retryClipCleanup } from "@/lib/clip-storage";
import { reserveUpload } from "@/lib/storage-cleanup";
import { maxClipBytes } from "@/lib/env";
import { assertSameOrigin, HttpError, jsonError, readJson, privateHeaders } from "@/lib/http";

const schema = z.object({
  nominationId: z.string().uuid(),
  mimeType: z.enum(["video/mp4", "video/webm"]),
  size: z.number().int().positive(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin();
    const input = schema.parse(await readJson<unknown>(request));
    const limit = Math.min(maxClipBytes(), 50 * 1024 ** 2);
    if (input.size > limit) throw new HttpError(413, `Файл превышает настроенный лимит ${Math.floor(limit / 1024 / 1024)} МБ`);
    const extension = input.mimeType === "video/webm" ? "webm" : "mp4";
    const path = `${input.nominationId}/${randomUUID()}.${extension}`;
    await retryClipCleanup();
    const db = createAdminClient();
    const nomination = await db.from("nominations").select("id").eq("id", input.nominationId).maybeSingle();
    if (nomination.error) throw nomination.error;
    if (!nomination.data) throw new HttpError(404, "Номинация не найдена");
    await reserveUpload(db, "clips", path, 3 * 3600_000);
    const { data, error } = await db.storage.from("clips").createSignedUploadUrl(path);
    if (error) throw error;
    return NextResponse.json({ path, token: data.token, maxBytes: limit }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
