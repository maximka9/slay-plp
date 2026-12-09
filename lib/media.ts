import { createAdminClient } from "@/lib/supabase/admin";

export async function signedStorageUrl(bucket: "avatars" | "clips", path: string | null, expiresIn = 3600) {
  if (!path) return null;
  const { data, error } = await createAdminClient().storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) return null;
  return data.signedUrl;
}

export async function signedStorageUrls(bucket: "avatars" | "clips", paths: Array<string | null>, expiresIn = 3600) {
  const unique = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (!unique.length) return new Map<string, string>();
  const { data, error } = await createAdminClient().storage.from(bucket).createSignedUrls(unique, expiresIn);
  if (error) return new Map<string, string>();
  return new Map((data ?? []).filter(item => item.signedUrl).map(item => [item.path, item.signedUrl]));
}

export function safeEmbedUrl(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hostname === "youtu.be") return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(url.pathname.slice(1))}`;
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      const id = url.searchParams.get("v");
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
    }
    if (url.hostname === "vimeo.com") return `https://player.vimeo.com/video/${encodeURIComponent(url.pathname.slice(1))}`;
    return null;
  } catch { return null; }
}
