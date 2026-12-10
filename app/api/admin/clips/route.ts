import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError } from "@/lib/http";
import { inspectClip, retryClipCleanup } from "@/lib/clip-storage";
import { z } from "zod";
import { classifyClip, safeEmbedUrl, signedStorageUrls } from "@/lib/media";



export async function GET() {
  try { await requireAdmin(); await retryClipCleanup(); const { data, error } = await createAdminClient().from("clips").select("id,nomination_id,participant_id,title,description,source_type,storage_path,external_url,sort_order,created_at,nominations(title),participants(name)").order("nomination_id").order("sort_order"); if (error) throw error; const urls = await signedStorageUrls("clips", (data ?? []).map(c => c.storage_path)); return NextResponse.json({ clips: (data ?? []).map(c => ({ ...c, url: c.source_type === "upload" && c.storage_path ? urls.get(c.storage_path) ?? null : c.external_url, embedUrl: c.source_type === "external" ? safeEmbedUrl(c.external_url) : null })) }); }
  catch (error) { return jsonError(error); }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request); await requireAdmin(); const form = await request.formData();
    const nominationId = String(form.get("nominationId") ?? ""); const title = String(form.get("title") ?? "").trim(); const description = String(form.get("description") ?? "").trim(); const participantId = String(form.get("participantId") ?? "") || null; const sortOrder = Number(form.get("sortOrder") ?? 0); const externalUrl = String(form.get("externalUrl") ?? "").trim(); const storagePathInput = String(form.get("storagePath") ?? "").trim();
    if (!z.string().uuid().safeParse(nominationId).success || (participantId && !z.string().uuid().safeParse(participantId).success) || !title || title.length > 120 || description.length > 2000 || !Number.isInteger(sortOrder)) throw new HttpError(400, "Проверьте данные клипа");
    if (Boolean(storagePathInput) === Boolean(externalUrl)) throw new HttpError(400, "Выберите либо загруженный файл, либо внешнюю ссылку");
    const db = createAdminClient(); let storagePath: string | null = null; let sourceType: "upload" | "external";
    if (storagePathInput) { if (!new RegExp(`^${nominationId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/[0-9a-f-]+\\.(mp4|webm)$`, "i").test(storagePathInput)) throw new HttpError(400, "Недопустимый путь файла"); await inspectClip(storagePathInput); sourceType = "upload"; storagePath = storagePathInput; }
    else { if (!classifyClip(externalUrl) || externalUrl.length > 2000) throw new HttpError(400, "Укажите действительную HTTPS-ссылку"); sourceType = "external"; }
    const { data, error } = await db.from("clips").insert({ nomination_id: nominationId, participant_id: participantId, title, description, source_type: sourceType, storage_path: storagePath, external_url: sourceType === "external" ? externalUrl : null, sort_order: sortOrder }).select().single();
    if (error) throw error;
    return NextResponse.json({ clip: { ...data, url: externalUrl || null } }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
