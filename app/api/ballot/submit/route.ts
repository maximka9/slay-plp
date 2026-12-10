import { z } from "zod";
import { requireParticipant } from "@/lib/auth/session";
import { batch,sql } from "@/lib/db";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";

const payload=z.object({votes:z.array(z.object({nominationId:z.string().min(1).max(64),candidateId:z.string().uuid()})).max(100)});
export async function POST(request:Request) {
  try {
    assertSameOrigin(request);
    const user=await requireParticipant(request);
    const {votes}=payload.parse(await readJson(request));
    if(new Set(votes.map(v=>v.nominationId)).size!==votes.length)throw new HttpError(400,"Номинация указана несколько раз");
    const id=crypto.randomUUID();
    const [result]=await batch([
      sql(`INSERT INTO ballots(id,participant_id) SELECT ?,p.id FROM participants p JOIN sessions s ON s.discord_id=p.discord_id
        WHERE p.id=? AND s.token_hash=? AND s.voting_verified=1 AND s.revoked_at IS NULL AND s.expires_at>unixepoch()`,id,user.id,user.tokenHash),
      sql(`INSERT INTO votes(id,ballot_id,nomination_id,candidate_id)
        SELECT lower(hex(randomblob(16))),?,json_extract(value,'$.nominationId'),json_extract(value,'$.candidateId')
        FROM json_each(?) WHERE EXISTS(SELECT 1 FROM ballots WHERE id=?)`,id,JSON.stringify(votes),id),
    ]);
    if(!result.meta.changes)throw new HttpError(403,"Сессия больше не действует");
    return Response.json({ok:true,ballotId:id},{status:201,headers:privateHeaders});
  } catch(error) { return jsonError(error); }
}
