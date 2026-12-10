import { platform } from "@/lib/env";

export type Value = string | number | null;
export const sql = (statement: string, ...args: Value[]) => platform().DB.prepare(statement).bind(...args);
export async function all<T>(statement: string, ...args: Value[]) {
  return (await sql(statement, ...args).all<T>()).results;
}
export const first = <T>(statement: string, ...args: Value[]) => sql(statement, ...args).first<T>();
export const run = (statement: string, ...args: Value[]) => sql(statement, ...args).run();
export const batch = (statements: D1PreparedStatement[]) => platform().DB.batch<Record<string, unknown>>(statements);

export type Participant = {
  id: string; discord_id: string | null; display_name: string; discord_username: string | null; discord_avatar: string | null;
  avatar_object_key: string | null; active: number; can_vote: number; created_at: string; updated_at: string; has_voted?: number;
};

export const avatarUrl = (p: { avatar_object_key?: string | null; discord_avatar?: string | null }) =>
  p.avatar_object_key ? `/api/media?object=${encodeURIComponent(p.avatar_object_key)}` : p.discord_avatar?.startsWith('avatars/') ? `/api/media?object=${encodeURIComponent(p.discord_avatar)}` : p.discord_avatar ?? null;

export const participantView = (p: Participant) => ({
  ...p, name: p.display_name, active: Boolean(p.active), canVote: Boolean(p.can_vote), discordId: p.discord_id,
  discordUsername: p.discord_username, hasVoted: Boolean(p.has_voted), avatarUrl: avatarUrl(p),
});
