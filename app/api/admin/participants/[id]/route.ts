import { requireAdmin } from "@/lib/auth/session";
import { first,participantView,run,type Participant } from "@/lib/db";
import { formBool,participantInput,uuid } from "@/lib/admin-input";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";
import { avatar,multipart } from "@/lib/storage";
type Context={params:Promise<{id:string}>};
export async function PATCH(request:Request,context:Context) {
  try {
    assertSameOrigin(request);await requireAdmin(request);
    const id=uuid.parse((await context.params).id);
    const form=request.headers.get("content-type")?.startsWith("multipart/form-data")?await multipart(request):null;
    const input=participantInput.partial().parse(form?{
      name:form.get("name")??undefined,discordId:form.has("discordId")?form.get("discordId")||null:undefined,
      canVote:formBool(form.get("canVote")),active:formBool(form.get("active")),
    }:await readJson(request));
    const key=form?await avatar(form.get("avatar")):null;
    const p=await first<Participant>(`UPDATE participants SET display_name=coalesce(?,display_name),
      discord_username=CASE WHEN ?=1 AND ? IS NOT discord_id THEN NULL ELSE discord_username END,
      discord_display_name=CASE WHEN ?=1 AND ? IS NOT discord_id THEN NULL ELSE discord_display_name END,
      discord_avatar=CASE WHEN ?=1 AND ? IS NOT discord_id THEN NULL ELSE discord_avatar END,
      discord_id=CASE WHEN ?=1 THEN ? ELSE discord_id END,can_vote=coalesce(?,can_vote),active=coalesce(?,active),
      avatar_object_key=coalesce(?,avatar_object_key),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? RETURNING *`,
      input.name??null,...discordArgs(input.discordId),input.canVote===undefined?null:Number(input.canVote),input.active===undefined?null:Number(input.active),key,id);
    if(!p)throw new HttpError(404,"Участник не найден");
    p.has_voted=await first("SELECT 1 FROM ballots WHERE participant_id=?",id)?1:0;
    return Response.json({participant:participantView(p)},{headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
function discordArgs(id:string|null|undefined) {
  const present=Number(id!==undefined),value=id??null;
  return [present,value,present,value,present,value,present,value];
}
export async function DELETE(request:Request,context:Context) {
  try {
    assertSameOrigin(request);await requireAdmin(request);
    const result=await run("DELETE FROM participants WHERE id=?",uuid.parse((await context.params).id));
    if(!result.meta.changes)throw new HttpError(404,"Участник не найден");
    return Response.json({ok:true},{headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
