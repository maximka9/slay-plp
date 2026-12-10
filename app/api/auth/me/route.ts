import { identity } from "@/lib/auth/session";
import { first, participantView, type Participant } from "@/lib/db";
import { jsonError, privateHeaders } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const user = await identity(request);
    if (!user) return Response.json({ user: null }, { headers: privateHeaders });
    const row = !user.votingVerified ? null : await first<Participant>("SELECT p.*, EXISTS(SELECT 1 FROM ballots b WHERE b.participant_id=p.id) AS has_voted FROM participants p WHERE discord_id=? AND active=1 AND can_vote=1",user.discordId);
    return Response.json({ user:{ discordId:user.discordId,isAdmin:user.isAdmin },participant:row?participantView(row):null },{headers:privateHeaders});
  } catch(error) { return jsonError(error); }
}
