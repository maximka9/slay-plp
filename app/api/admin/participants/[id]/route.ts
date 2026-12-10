import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, databaseError, HttpError, jsonError } from "@/lib/http";
import { signedStorageUrl } from "@/lib/media";

const allowedImages = new Set(["image/jpeg", "image/png", "image/webp"]);
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const db = createAdminClient();
    const type = request.headers.get("content-type") ?? ""; let name: string | undefined; let active: boolean | undefined; let avatar: File | null = null;
    if (type.includes("multipart/form-data")) { const form = await request.formData(); name = form.has("name") ? String(form.get("name")).trim() : undefined; active = form.has("active") ? String(form.get("active")) === "true" : undefined; const item = form.get("avatar"); avatar = item instanceof File && item.size ? item : null; }
    else { const body = await request.json() as { name?: string; active?: boolean }; name = body.name?.trim(); active = body.active; }
    if (name !== undefined && (!name || name.length > 80)) throw new HttpError(400, "Некорректное имя");
    const patch: { name?: string; active?: boolean; avatar_path?: string } = {};
    if (name !== undefined) patch.name = name; if (active !== undefined) patch.active = active;
    const { data: old, error: oldError } = await db.from("participants").select("avatar_path").eq("id", id).single();
    if (oldError) throw oldError;
    let uploaded: string | null = null;
    if (avatar) { if (!allowedImages.has(avatar.type) || avatar.size > 5 * 1024 * 1024) throw new HttpError(400, "Разрешены JPG, PNG или WebP до 5 МБ"); uploaded = `${id}/${randomUUID()}.${avatar.type.split("/")[1]}`; const result = await db.storage.from("avatars").upload(uploaded, avatar, { contentType: avatar.type }); if (result.error) throw result.error; patch.avatar_path = uploaded; }
    const { data, error } = await db.from("participants").update(patch).eq("id", id).select("id,name,avatar_path,active,created_at").single();
    if (error) { if (uploaded) await db.storage.from("avatars").remove([uploaded]); throw error; }
    if (uploaded && old?.avatar_path) await db.storage.from("avatars").remove([old.avatar_path]);
    return NextResponse.json({ participant: { ...data, avatarUrl: await signedStorageUrl("avatars", data.avatar_path) } });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    assertSameOrigin(request); await requireAdmin(); const { id } = await context.params; const db = createAdminClient();
    const [{ data: ballot, error: ballotError }, { count: receivedVotes, error: votesError }] = await Promise.all([
      db.from("ballots").select("id").eq("participant_id", id).maybeSingle(),
      db.from("votes").select("id", { count: "exact", head: true }).eq("candidate_id", id),
    ]);
    if (ballotError || votesError) throw ballotError ?? votesError;
    if (ballot || receivedVotes) throw new HttpError(409, "Нельзя удалить участника, связанного с голосами. Деактивируйте его.");
    const { data, error: lookupError } = await db.from("participants").select("avatar_path").eq("id", id).single();
    if (lookupError) throw lookupError;
    const result = await db.from("participants").delete().eq("id", id); if (result.error) throw databaseError(result.error);
    if (data?.avatar_path) await db.storage.from("avatars").remove([data.avatar_path]);
    return NextResponse.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
