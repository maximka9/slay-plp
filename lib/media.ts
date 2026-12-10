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
  return new Map((data ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
}

export function classifyClip(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname;
    const segments = url.pathname.split("/").filter(Boolean);
    const youtube = host === "youtu.be" ? segments[0] : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)
      ? (["shorts", "embed", "live"].includes(segments[0]) ? segments[1] : url.searchParams.get("v")) : null;
    if (youtube && /^[\w-]{6,20}$/.test(youtube)) return {
      kind: "embed" as const, url: `https://www.youtube-nocookie.com/embed/${youtube}`, preview: `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`,
    };
    const vimeo = ["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host) ? (segments[0] === "video" ? segments[1] : segments[0]) : null;
    if (vimeo && /^\d+$/.test(vimeo)) {
      const hash = url.searchParams.get("h") ?? (segments[0] === "video" ? segments[2] : segments[1]);
      return { kind: "embed" as const, url: `https://player.vimeo.com/video/${vimeo}${hash && /^[a-z0-9]+$/i.test(hash) ? `?h=${hash}` : ""}`, preview: null };
    }
    return { kind: /\.(mp4|webm)$/i.test(url.pathname) ? "video" as const : "link" as const, url: url.href, preview: null };
  } catch { return null; }
}

export function safeEmbedUrl(raw: string | null) {
  const clip = classifyClip(raw);
  return clip?.kind === "embed" ? clip.url : null;
}

export async function clipPresentation(raw: string | null) {
  const clip = classifyClip(raw);
  if (clip?.kind !== "embed" || !clip.url.startsWith("https://player.vimeo.com/")) return clip;
  try {
    const embed = new URL(clip.url);
    const hash = embed.searchParams.get("h");
    const page = `https://vimeo.com/${embed.pathname.split("/").pop()}${hash ? `/${hash}` : ""}`;
    const endpoint = new URL("https://vimeo.com/api/oembed.json");
    endpoint.searchParams.set("url", page);
    const response = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(1800), cache: "no-store" });
    if (!response.ok) return clip;
    const { thumbnail_url } = await response.json();
    const thumbnail = new URL(thumbnail_url);
    if (thumbnail.protocol === "https:" && thumbnail.hostname === "i.vimeocdn.com") return { ...clip, preview: thumbnail.href };
  } catch { /* Vimeo may restrict thumbnail access. */ }
  return clip;
}
