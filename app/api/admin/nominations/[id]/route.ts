import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, databaseError, jsonError, readJson } from "@/lib/http";
import { retryClipCleanup } from "@/lib/clip-storage";
type Context = { params: Promise<{ id: string }> };
const schema = z.object({ title: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(1000).optional(), icon: z.string().trim().min(1).max(40).optional(), sortOrder: z.number().int().optional(), active: z.boolean().optional() });
export async function PATCH(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const input = schema.parse(await readJson<unknown>(request)); const { sortOrder, ...rest } = input; const { data, error } = await createAdminClient().from("nominations").update({ ...rest, ...(sortOrder === undefined ? {} : { sort_order: sortOrder }) }).eq("id", id).select().single(); if (error) throw databaseError(error); return NextResponse.json({ nomination: data }); }
  catch (error) { return jsonError(error); }
}
export async function DELETE(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const db = createAdminClient(); const { error } = await db.from("nominations").delete().eq("id", id); if (error) throw error; await retryClipCleanup(); return NextResponse.json({ ok: true }); }
  catch (error) { return jsonError(error); }
}
