import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";
type Context = { params: Promise<{ id: string }> };
const schema = z.object({ title: z.string().trim().min(1).max(120).optional(), description: z.string().trim().max(2000).optional(), participantId: z.string().uuid().nullable().optional(), sortOrder: z.number().int().optional(), externalUrl: z.string().url().max(2000).nullable().optional() });
function isHttpUrl(value: string) { try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; } }
export async function PATCH(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const input = schema.parse(await readJson<unknown>(request)); const db = createAdminClient(); if (input.externalUrl) { if (!isHttpUrl(input.externalUrl)) throw new HttpError(400, "Разрешены только HTTP/HTTPS-ссылки"); const { data: current } = await db.from("clips").select("source_type").eq("id", id).single(); if (current?.source_type !== "external") throw new HttpError(400, "Ссылку нельзя назначить загруженному файлу"); } const { participantId, sortOrder, externalUrl, ...rest } = input; const patch = { ...rest, ...(participantId !== undefined ? { participant_id: participantId } : {}), ...(sortOrder !== undefined ? { sort_order: sortOrder } : {}), ...(typeof externalUrl === "string" ? { external_url: externalUrl } : {}) }; const { data, error } = await db.from("clips").update(patch).eq("id", id).select().single(); if (error) throw error; return NextResponse.json({ clip: data }); }
  catch (error) { return jsonError(error); }
}
export async function DELETE(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const db = createAdminClient(); const { data } = await db.from("clips").select("storage_path").eq("id", id).single(); const { error } = await db.from("clips").delete().eq("id", id); if (error) throw error; if (data?.storage_path) await db.storage.from("clips").remove([data.storage_path]); return NextResponse.json({ ok: true }); }
  catch (error) { return jsonError(error); }
}
