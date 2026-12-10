import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/http";
import { maxClipBytes } from "@/lib/env";

export async function inspectClip(path: string) {
  const storage = createAdminClient().storage.from("clips");
  const { data: info, error } = await storage.info(path);
  if (error || !info) throw new HttpError(400, "Загруженное видео не найдено");
  if (typeof info.size !== "number" || info.size < 12 || info.size > Math.min(maxClipBytes(), 50 * 1024 ** 2)) throw new HttpError(413, "Недопустимый размер видео");
  const mp4 = path.endsWith(".mp4");
  if (info.contentType !== (mp4 ? "video/mp4" : "video/webm")) throw new HttpError(400, "Тип видео не соответствует файлу");
  const signed = await storage.createSignedUrl(path, 60);
  if (signed.error) throw signed.error;
  const response = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-63" }, redirect: "error", cache: "no-store" });
  if (!response.ok || !response.body) throw new HttpError(400, "Не удалось проверить видео");
  const reader = response.body.getReader();
  const header = new Uint8Array(64);
  let length = 0;
  try {
    while (length < header.length) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = value.subarray(0, header.length - length);
      header.set(bytes, length);
      length += bytes.length;
    }
  } finally { await reader.cancel(); }
  const format = new TextDecoder().decode(header);
  if (mp4 ? format.slice(4, 8) !== "ftyp" : !(header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3 && format.includes("webm"))) {
    throw new HttpError(400, "Файл не распознан как MP4 или WebM");
  }
}

export async function cleanupClips() {
  const db = createAdminClient();
  const pending = await db.from("storage_cleanup").select("path").eq("bucket", "clips").lte("not_before", new Date().toISOString()).limit(50);
  if (pending.error) throw pending.error;
  for (const { path } of pending.data) {
    const used = await db.from("clips").select("id").eq("storage_path", path).limit(1);
    if (used.error) throw used.error;
    if (!used.data.length) {
      const removed = await db.storage.from("clips").remove([path]);
      if (removed.error) throw removed.error;
    }
    const cleared = await db.from("storage_cleanup").delete().eq("bucket", "clips").eq("path", path);
    if (cleared.error) throw cleared.error;
  }
}

export async function retryClipCleanup() {
  try { await cleanupClips(); } catch { console.error("Clip cleanup will be retried"); }
}
