import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError } from "@/lib/http";
import { signedStorageUrl, signedStorageUrls } from "@/lib/media";
import { randomUUID } from "node:crypto";
import { reserveUpload } from "@/lib/storage-cleanup";

const allowedImages = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;

function relationRows<T>(value: T[] | T | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}

export async function GET() {
  try {
    await requireAdmin(); const db = createAdminClient();
    const { data, error } = await db.from("participants").select("id,name,avatar_path,active,created_at,access_keys(id,display_hint,status,created_at),ballots(id,submitted_at)").order("name");
    if (error) throw error;
    const avatarUrls = await signedStorageUrls("avatars", (data ?? []).map(p => p.avatar_path));
    return NextResponse.json({ participants: (data ?? []).map(p => {
      const ballots = relationRows(p.ballots);
      const accessKeys = relationRows(p.access_keys);
      return { ...p, avatarUrl: p.avatar_path ? avatarUrls.get(p.avatar_path) ?? null : null, hasVoted: ballots.length > 0, accessKeyCount: accessKeys.length };
    }) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin();
    const form = await request.formData(); const name = String(form.get("name") ?? "").trim();
    if (!name || name.length > 80) throw new HttpError(400, "Укажите имя до 80 символов");
    const file = form.get("avatar"); const db = createAdminClient(); let avatarPath: string | null = null;
    if (file instanceof File && file.size) {
      if (!allowedImages.has(file.type) || file.size > MAX_AVATAR_BYTES) throw new HttpError(400, "Разрешены JPG, PNG или WebP до 4 МБ");
      avatarPath = `${randomUUID()}.${file.type.split("/")[1]}`;
      await reserveUpload(db, "avatars", avatarPath, 15 * 60_000);
      const upload = await db.storage.from("avatars").upload(avatarPath, file, { contentType: file.type });
      if (upload.error) throw upload.error;
    }
    const { data, error } = await db.from("participants").insert({ name, avatar_path: avatarPath }).select("id,name,avatar_path,active,created_at").single();
    if (error) throw error;
    return NextResponse.json({ participant: { ...data, avatarUrl: await signedStorageUrl("avatars", avatarPath) } }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
