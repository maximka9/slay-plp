import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError } from "@/lib/http";
import { signedStorageUrl, signedStorageUrls } from "@/lib/media";
import { randomUUID } from "node:crypto";

const allowedImages = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function GET() {
  try {
    await requireAdmin(); const db = createAdminClient();
    const { data, error } = await db.from("participants").select("id,name,avatar_path,active,created_at,access_keys(id,display_hint,status,created_at),ballots(id,submitted_at)").order("name");
    if (error) throw error;
    const avatarUrls = await signedStorageUrls("avatars", (data ?? []).map(p => p.avatar_path));
    return NextResponse.json({ participants: (data ?? []).map(p => ({ ...p, avatarUrl: p.avatar_path ? avatarUrls.get(p.avatar_path) ?? null : null, hasVoted: p.ballots.length > 0, accessKeyCount: p.access_keys.length })) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin();
    const form = await request.formData(); const name = String(form.get("name") ?? "").trim();
    if (!name || name.length > 80) throw new HttpError(400, "Укажите имя до 80 символов");
    const file = form.get("avatar"); const db = createAdminClient(); let avatarPath: string | null = null;
    if (file instanceof File && file.size) {
      if (!allowedImages.has(file.type) || file.size > 5 * 1024 * 1024) throw new HttpError(400, "Разрешены JPG, PNG или WebP до 5 МБ");
      avatarPath = `${randomUUID()}.${file.type.split("/")[1]}`;
      const upload = await db.storage.from("avatars").upload(avatarPath, file, { contentType: file.type });
      if (upload.error) throw upload.error;
    }
    const { data, error } = await db.from("participants").insert({ name, avatar_path: avatarPath }).select("id,name,avatar_path,active,created_at").single();
    if (error) { if (avatarPath) await db.storage.from("avatars").remove([avatarPath]); throw error; }
    return NextResponse.json({ participant: { ...data, avatarUrl: await signedStorageUrl("avatars", avatarPath) } }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
