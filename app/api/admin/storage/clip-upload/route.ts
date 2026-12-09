import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { maxClipBytes } from "@/lib/env";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";

const schema = z.object({
  nominationId: z.string().uuid(),
  mimeType: z.enum(["video/mp4", "video/webm"]),
  size: z.number().int().positive(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin();
    const input = schema.parse(await readJson<unknown>(request));
    const limit = maxClipBytes();
    if (input.size > limit) throw new HttpError(413, `Файл превышает настроенный лимит ${Math.floor(limit / 1024 / 1024)} МБ`);
    const extension = input.mimeType === "video/webm" ? "webm" : "mp4";
    const path = `${input.nominationId}/${randomUUID()}.${extension}`;
    const { data, error } = await createAdminClient().storage.from("clips").createSignedUploadUrl(path);
    if (error) throw error;
    return NextResponse.json({ path, token: data.token, maxBytes: limit });
  } catch (error) { return jsonError(error); }
}
