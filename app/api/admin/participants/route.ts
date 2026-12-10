import { requireAdmin } from "@/lib/auth/session";
import { all,first,participantView,type Participant } from "@/lib/db";
import { formBool,participantInput } from "@/lib/admin-input";
import { assertSameOrigin,jsonError,privateHeaders } from "@/lib/http";
import { avatar,multipart } from "@/lib/storage";
export async function GET(request:Request) {
  try {
    await requireAdmin(request);
    const rows=await all<Participant>("SELECT p.*, EXISTS(SELECT 1 FROM ballots b WHERE b.participant_id=p.id) has_voted FROM participants p ORDER BY display_name,id");
    return Response.json({participants:rows.map(participantView)},{headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
export async function POST(request:Request) {
  try {
    assertSameOrigin(request);await requireAdmin(request);
    const form=await multipart(request);
    const input=participantInput.parse({name:form.get("name"),discordId:form.get("discordId")||null,canVote:formBool(form.get("canVote")),active:formBool(form.get("active"))});
    const key=await avatar(form.get("avatar"));
    const p=(await first<Participant>("INSERT INTO participants(id,display_name,discord_id,avatar_object_key,can_vote,active) VALUES(?,?,?,?,?,?) RETURNING *",crypto.randomUUID(),input.name,input.discordId??null,key,Number(input.canVote??true),Number(input.active??true)))!;
    return Response.json({participant:participantView(p)},{status:201,headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
