import { env } from "cloudflare:workers";

export interface Bindings {
  DB: D1Database;
  MEDIA: R2Bucket;
  APP_ORIGIN?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_REDIRECT_URI?: string;
  ADMIN_DISCORD_IDS?: string;
  DISCORD_GUILD_ID?: string;
  DISCORD_REQUIRED_ROLE_ID?: string;
  MAX_CLIP_SIZE_MB?: string;
}

export const platform = () => env as unknown as Bindings;
export const snowflake = /^\d{17,20}$/;
export function isAdminDiscord(id: string) {
  return (platform().ADMIN_DISCORD_IDS ?? "").split(/[\s,]+/).includes(id);
}
export function maxClipBytes() {
  const size = Number(platform().MAX_CLIP_SIZE_MB ?? 50);
  return Math.min(95, Math.max(1, Number.isFinite(size) ? size : 50)) * 1024 ** 2;
}
export function appOrigin(request: Request) {
  const configured = platform().APP_ORIGIN;
  const url = new URL(configured ?? request.url);
  if (!configured && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Missing APP_ORIGIN");
  return url.origin;
}
