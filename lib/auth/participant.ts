import { createHmac, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/http";

const COOKIE = "plp_participant";
const MAX_AGE = 60 * 60 * 24 * 30;

export type ParticipantSession = { participantId: string; keyId: string };

export function normalizeAccessKey(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function hashAccessKey(value: string) {
  return createHmac("sha256", serverEnv().ACCESS_KEY_PEPPER).update(normalizeAccessKey(value)).digest("hex");
}

export function generateAccessKey() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(12);
  const part = (start: number) => Array.from(bytes.subarray(start, start + 4), b => alphabet[b % alphabet.length]).join("");
  return `PLP-2026-${part(0)}-${part(4)}-${part(8)}`;
}

function secret() { return new TextEncoder().encode(serverEnv().PARTICIPANT_SESSION_SECRET); }

export async function setParticipantSession(session: ParticipantSession) {
  const token = await new SignJWT({ kid: session.keyId }).setProtectedHeader({ alg: "HS256" })
    .setSubject(session.participantId).setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: MAX_AGE });
}

export async function clearParticipantSession() {
  (await cookies()).set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
}

export async function requireParticipant(): Promise<ParticipantSession & { name: string; avatarPath: string | null }> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) throw new HttpError(401, "Требуется вход по ключу");
  const signingSecret = secret();
  const verified = await jwtVerify(token, signingSecret, { algorithms: ["HS256"] }).catch(() => null);
  const payload = verified?.payload;
  if (!payload?.sub || typeof payload.kid !== "string") throw new HttpError(401, "Сессия недействительна");
  const { data, error } = await createAdminClient().from("access_keys").select("id,participants!inner(name,avatar_path,active)")
    .eq("id", payload.kid).eq("participant_id", payload.sub).eq("status", "active").maybeSingle();
  if (error) throw error;
  const participant = data?.participants as unknown as { name: string; avatar_path: string | null; active: boolean } | undefined;
  if (!participant?.active) throw new HttpError(401, "Сессия недействительна или ключ отозван");
  return { participantId: payload.sub, keyId: payload.kid, name: participant.name, avatarPath: participant.avatar_path };
}
