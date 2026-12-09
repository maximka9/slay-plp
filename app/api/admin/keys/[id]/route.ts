import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";
import { generateAccessKey, hashAccessKey } from "@/lib/auth/participant";
type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const { action } = z.object({ action: z.enum(["revoke", "reissue"]) }).parse(await readJson<unknown>(request)); const db = createAdminClient(); const { data: current, error } = await db.from("access_keys").select("participant_id,status").eq("id", id).single(); if (error || !current) throw new HttpError(404, "Ключ не найден"); await db.from("access_keys").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", id); if (action === "revoke") return NextResponse.json({ ok: true }); let raw = generateAccessKey(); for (let i = 0; i < 4; i++) { const display = `${raw.slice(0, 9)}••••${raw.slice(-4)}`; const result = await db.from("access_keys").insert({ participant_id: current.participant_id, key_hash: hashAccessKey(raw), display_hint: display }).select("id").single(); if (!result.error) return NextResponse.json({ key: { id: result.data.id, participantId: current.participant_id, key: raw, rawKey: raw, displayHint: display } }); raw = generateAccessKey(); } throw new HttpError(500, "Не удалось перевыпустить ключ"); }
  catch (error) { return jsonError(error); }
}
export async function DELETE(request: Request, context: Context) {
  try { assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const db = createAdminClient(); const { data: ballot } = await db.from("ballots").select("id").eq("access_key_id", id).maybeSingle(); if (ballot) throw new HttpError(409, "Ключ связан с бюллетенем и может быть только отозван"); const { error } = await db.from("access_keys").delete().eq("id", id); if (error) throw error; return NextResponse.json({ ok: true }); }
  catch (error) { return jsonError(error); }
}
