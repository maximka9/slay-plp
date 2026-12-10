import { requireParticipant } from "@/lib/auth/session";
import { avatarUrl,batch,participantView,sql,type Participant } from "@/lib/db";
import { effectiveStatus,type Settings } from "@/lib/election";
import { jsonError,privateHeaders } from "@/lib/http";
import { clipPresentation } from "@/lib/media";
export async function GET(request:Request) {
  try {
    const p=await requireParticipant(request);
    const [state,nominations,candidates,clips]=await batch([
      sql("SELECT settings.*,EXISTS(SELECT 1 FROM ballots WHERE participant_id=?) voted FROM settings",p.id),
      sql("SELECT id,title,description,icon FROM nominations WHERE active=1 ORDER BY sort_order,id"),
      sql("SELECT nc.nomination_id,p.* FROM nomination_candidates nc JOIN participants p ON p.id=nc.participant_id WHERE p.active=1 AND p.id<>? ORDER BY p.display_name",p.id),
      sql("SELECT * FROM clips ORDER BY sort_order,id"),
    ]);
    const s=state.results[0] as unknown as Settings & {voted:number};
    const ballot=await Promise.all(nominations.results.map(async n=>({
      ...n,candidates:(candidates.results as unknown as (Participant & {nomination_id:string})[]).filter(c=>c.nomination_id===n.id)
        .map(c=>({id:c.id,name:c.display_name,avatarUrl:avatarUrl(c)})),
      clips:await Promise.all(clips.results.filter(c=>c.nomination_id===n.id).map(async c=>{
        const media=c.object_key?{kind:"upload",url:`/api/clips/${c.id}`,preview:null}:await clipPresentation(c.external_url as string|null);
        const preview=c.thumbnail_object_key?`/api/media?object=${encodeURIComponent(String(c.thumbnail_object_key))}`:media?.preview;
        return {id:c.id,title:c.title,description:c.description,media:media?{...media,preview}:null};
      })),
    })));
    return Response.json({participant:participantView(p),hasVoted:!!s.voted,votingStatus:effectiveStatus(s),nominations:ballot},{headers:privateHeaders});
  } catch(error) { return jsonError(error); }
}
