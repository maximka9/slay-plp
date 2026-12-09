import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  ACCESS_KEY_PEPPER: z.string().min(32),
  PARTICIPANT_SESSION_SECRET: z.string().min(32),
  MAX_CLIP_SIZE_MB: z.string().regex(/^\d+$/).optional(),
});

export function serverEnv() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) throw new Error("Server environment is not configured. See .env.example.");
  return parsed.data;
}

export function maxClipBytes() {
  const parsed = Number(process.env.MAX_CLIP_SIZE_MB ?? "50");
  return Math.min(Math.max(Number.isFinite(parsed) ? parsed : 50, 1), 200) * 1024 * 1024;
}

export function publicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase public environment is not configured.");
  return { url, key };
}
