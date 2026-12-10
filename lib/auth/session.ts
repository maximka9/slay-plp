import { first, run, type Participant } from "@/lib/db";
import { appOrigin, isAdminDiscord } from "@/lib/env";
import { HttpError } from "@/lib/http";

export const SESSION = "plp_session";
export const OAUTH_BROWSER = "plp_oauth";
export const randomToken = () => encode(crypto.getRandomValues(new Uint8Array(32)));
function encode(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }
export const digest = async (value: string) => encode(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function cookie(request: Request, name: string) {
  return request.headers.get("cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith(name+"="))?.slice(name.length+1) ?? "";
}

export function headerCookie(request: Request, name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${appOrigin(request).startsWith("https:") ? "; Secure" : ""}`;
}

export async function identity(request: Request) {
  const token = cookie(request, SESSION);
  if (!tokenPattern.test(token)) return null;
  const tokenHash = await digest(token);
  const row = await first<{ discord_id: string; voting_verified: number }>("SELECT discord_id,voting_verified FROM sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>unixepoch()",tokenHash);
  return row ? { discordId: row.discord_id, isAdmin: isAdminDiscord(row.discord_id), tokenHash, votingVerified: Boolean(row.voting_verified) } : null;
}

export async function requireAdmin(request: Request) {
  const user = await identity(request);
  if (!user) throw new HttpError(401,"Войдите через Discord");
  if (!user.isAdmin) throw new HttpError(403,"У аккаунта нет прав администратора");
  return user;
}

export async function requireParticipant(request: Request) {
  const user = await identity(request);
  if (!user) throw new HttpError(401,"Войдите через Discord");
  if (!user.votingVerified) throw new HttpError(403,"Войдите как участник для проверки допуска");
  const p = await first<Participant>("SELECT * FROM participants WHERE discord_id=? AND active=1 AND can_vote=1",user.discordId);
  if (!p) throw new HttpError(403,"У вас пока нет доступа к голосованию. Обратитесь к организатору премии.");
  return { ...p,...user };
}

export async function revoke(request: Request) {
  const token = cookie(request, SESSION);
  if (tokenPattern.test(token)) await run("DELETE FROM sessions WHERE token_hash=?",await digest(token));
}
